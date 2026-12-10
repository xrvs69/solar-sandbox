// Streamed Earth surface: satellite imagery + terrain in Web Mercator tiles, refined around the camera
// (a quadtree, like map apps). Tiles are fetched through the app's own protocol (solar://app/tile/...),
// which the desktop shell proxies to the providers and caches on disk.
//
// Frame: the Earth-fixed frame of the Earth mesh (x -> lat 0 / lon 0, y -> north pole, lon 90E -> -z),
// in km. Every tile mesh sits at its own centre and stores vertices relative to it, so nothing large ever
// reaches the GPU as a float (the camera can stand 1.7 m above the ground without jitter).
import * as THREE from 'three';

export const R_EARTH = 6371.0;
const TERRAIN_MAX_Z = 15; // AWS Terrain Tiles (terrarium) go to z15 (~5 m at the equator)
export const PROVIDERS = {
  esri: { name: 'Esri World Imagery (najostrzejsze, do ~0,5 m)', maxZ: 19, attribution: 'Zdjęcia: Esri, Maxar, Earthstar Geographics i społeczność GIS' },
  eox: { name: 'Sentinel-2 cloudless (EOX, 10 m)', maxZ: 15, attribution: 'Sentinel-2 cloudless – s2maps.eu, EOX IT Services GmbH (dane Copernicus Sentinel 2020), CC BY-NC-SA 4.0' },
};
const N = 24; // grid segments per tile edge

export function dirOf(lat, lon, out = new THREE.Vector3()) {
  const cl = Math.cos(lat);
  return out.set(cl * Math.cos(lon), Math.sin(lat), -cl * Math.sin(lon));
}
const lonOf = (x, z) => x / 2 ** z * 2 * Math.PI - Math.PI;
const latOf = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z)));
export function tileXY(lat, lon, z) {
  const n = 2 ** z, la = Math.max(-1.4844, Math.min(1.4844, lat));
  const x = (lon + Math.PI) / (2 * Math.PI) * n, y = (1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2 * n;
  return [x, y];
}

// Esri answers zoom levels it has no imagery for with a flat grey "no data" tile: treat that as missing
const _pc = typeof document !== 'undefined' ? document.createElement('canvas') : null;
function isPlaceholder(im) {
  if (!_pc) return false;
  _pc.width = _pc.height = 24; const g = _pc.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0, 24, 24);
  const d = g.getImageData(0, 0, 24, 24).data; let flat = 0;
  for (let i = 0; i < d.length; i += 4) { const r = d[i], gg = d[i + 1], b = d[i + 2]; if (Math.abs(r - gg) < 4 && Math.abs(gg - b) < 4 && r > 190 && r < 222) flat++; }
  return flat > 0.85 * 576;
}

export class Ground {
  constructor({ renderer, maxAniso = 8, base = 'tile/' }) {
    this.renderer = renderer; this.aniso = maxAniso; this.base = base;
    this.group = new THREE.Group(); this.group.name = 'ground';
    this.provider = 'esri';
    this.tiles = new Map(); // key -> tile
    this.terrain = new Map(); // key -> { data: Float32Array(256*256) | null, state }
    this.queue = []; this.loading = 0; this.maxLoading = 10;
    this.frame = 0; this.visible = 0; this.exag = 1;
    this.uniforms = { uSunDir: { value: new THREE.Vector3(1, 0, 0) }, uHaze: { value: new THREE.Color(0.55, 0.7, 0.95) }, uHazeK: { value: 0 }, uNightTex: { value: null }, uNightOn: { value: 0 } };
    this.failed = 0; this.ok = 0;
  }
  setProvider(p) {
    if (!PROVIDERS[p] || p === this.provider) return;
    this.provider = p;
    for (const t of this.tiles.values()) this._dropTile(t);
    this.tiles.clear(); this.queue.length = 0;
  }
  key(z, x, y) { return z + '/' + x + '/' + y; }

  // ---------------------------------------------------------------- loading
  _img(url) {
    return new Promise((res, rej) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => res(im); im.onerror = () => rej(new Error(url)); im.src = url; });
  }
  _terrain(z, x, y) {
    const k = this.key(z, x, y);
    let t = this.terrain.get(k);
    if (t) return t;
    t = { state: 'wait', data: null, z, x, y, used: this.frame };
    this.terrain.set(k, t);
    t.promise = this._img(`${this.base}terrain/${z}/${x}/${y}`).then((im) => {
      const c = document.createElement('canvas'); c.width = c.height = 256;
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0, 256, 256);
      const px = g.getImageData(0, 0, 256, 256).data, d = new Float32Array(256 * 256);
      for (let i = 0; i < d.length; i++) d[i] = Math.max(0, px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768) / 1000; // km, sea floor flattened to sea level
      t.data = d; t.state = 'ok';
    }).catch(() => { t.state = 'fail'; });
    return t;
  }
  _request(t) {
    if (t.state !== 'new') return;
    t.state = 'queued'; this.queue.push(t);
  }
  _pump() {
    this.queue.sort((a, b) => a.z - b.z || a.d - b.d);
    while (this.loading < this.maxLoading && this.queue.length) {
      const t = this.queue.shift();
      if (t.dropped) continue;
      this.loading++; t.state = 'loading';
      const tz = Math.min(t.z, TERRAIN_MAX_Z), sh = t.z - tz;
      const ter = this._terrain(tz, t.x >> sh, t.y >> sh);
      Promise.all([this._img(`${this.base}${this.provider}/${t.z}/${t.x}/${t.y}`), ter.promise]).then(([im]) => {
        if (t.dropped) return;
        if (this.provider === 'esri' && t.z > 10 && isPlaceholder(im)) throw new Error('no imagery here'); // "Map data not yet available"
        const tex = new THREE.Texture(im); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = this.aniso; tex.needsUpdate = true;
        t.tex = tex; this._build(t, ter); t.state = 'ok'; this.ok++;
      }).catch(() => { t.state = 'fail'; this.failed++; }).finally(() => { this.loading--; });
    }
  }
  _material(tex) {
    const m = new THREE.MeshLambertMaterial({ map: tex });
    const U = this.uniforms;
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 uvg;\nvarying vec2 vUvg;\nvarying vec3 vWN;\nvarying float vDist;')
        .replace('#include <fog_vertex>', '#include <fog_vertex>\nvUvg = uvg; vWN = normalize(mat3(modelMatrix) * normal); vDist = length(mvPosition.xyz);');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uSunDir; uniform vec3 uHaze; uniform float uHazeK; uniform sampler2D uNightTex; uniform float uNightOn;\nvarying vec2 vUvg; varying vec3 vWN; varying float vDist;')
        .replace('#include <dithering_fragment>', `#include <dithering_fragment>
        float mu = dot(normalize(vWN), uSunDir);
        float day = smoothstep(-0.12, 0.25, mu);
        // city lights on the night side, from the globe's night map
        if (uNightOn > 0.5) gl_FragColor.rgb += texture2D(uNightTex, vUvg).rgb * (1.0 - smoothstep(-0.2, 0.05, mu)) * 1.1;
        // aerial perspective: distant ground fades into the sky colour (daylight only)
        float h = 1.0 - exp(-vDist * uHazeK);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uHaze * day, h * 0.85);`);
    };
    m.customProgramCacheKey = () => 'ground-v1';
    return m;
  }
  _build(t, ter) {
    const { z, x, y } = t;
    const tz = Math.min(z, TERRAIN_MAX_Z), sh = z - tz, data = ter.state === 'ok' ? ter.data : null;
    const tx0 = (x >> sh), ty0 = (y >> sh);
    const lat0 = latOf(y, z), lat1 = latOf(y + 1, z), lon0 = lonOf(x, z), lon1 = lonOf(x + 1, z);
    const c = dirOf((lat0 + lat1) / 2, (lon0 + lon1) / 2).multiplyScalar(R_EARTH);
    t.center = c.clone();
    const count = (N + 1) * (N + 1) + 4 * (N + 1);
    const pos = new Float32Array(count * 3), uv = new Float32Array(count * 2), uvg = new Float32Array(count * 2);
    const hs = new Float32Array((N + 1) * (N + 1));
    const v = new THREE.Vector3(), n = new THREE.Vector3();
    const sample = (gx, gy) => { // gx, gy in terrain-tile pixels
      if (!data) return 0;
      const fx = Math.max(0, Math.min(255, gx - 0.5)), fy = Math.max(0, Math.min(255, gy - 0.5));
      const ix = Math.min(254, Math.floor(fx)), iy = Math.min(254, Math.floor(fy)), ax = fx - ix, ay = fy - iy;
      const a = data[iy * 256 + ix], b = data[iy * 256 + ix + 1], cc = data[(iy + 1) * 256 + ix], d = data[(iy + 1) * 256 + ix + 1];
      return (a * (1 - ax) + b * ax) * (1 - ay) + (cc * (1 - ax) + d * ax) * ay;
    };
    const span = 1 / 2 ** sh;
    let k = 0;
    const put = (i, j, h) => {
      const u = i / N, w = j / N;
      const lat = latOf(y + w, z), lon = lonOf(x + u, z);
      dirOf(lat, lon, n); v.copy(n).multiplyScalar(R_EARTH + h * this.exag).sub(c);
      pos[k * 3] = v.x; pos[k * 3 + 1] = v.y; pos[k * 3 + 2] = v.z;
      uv[k * 2] = u; uv[k * 2 + 1] = 1 - w;
      uvg[k * 2] = (lon + Math.PI) / (2 * Math.PI); uvg[k * 2 + 1] = 0.5 + lat / Math.PI;
      k++;
    };
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      const gx = ((x - (tx0 << sh)) + i / N) * span * 256, gy = ((y - (ty0 << sh)) + j / N) * span * 256;
      const h = sample(gx, gy); hs[j * (N + 1) + i] = h; put(i, j, h);
    }
    // skirts hang down from the edges and hide the cracks between neighbours of different detail
    const drop = Math.max(0.02, (lon1 - lon0) * R_EARTH * 0.03);
    const edges = [[(q) => [q, 0]], [(q) => [N, q]], [(q) => [N - q, N]], [(q) => [0, N - q]]];
    const skirtStart = k;
    for (const [f] of edges) for (let q = 0; q <= N; q++) { const [i, j] = f(q); put(i, j, hs[j * (N + 1) + i] - drop); }
    const idx = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const a = j * (N + 1) + i, b = a + 1, c2 = a + N + 1, d = c2 + 1;
      idx.push(a, c2, b, b, c2, d);
    }
    const edgeTop = [];
    for (let e = 0; e < 4; e++) for (let q = 0; q <= N; q++) {
      const [i, j] = edges[e][0](q); edgeTop.push(j * (N + 1) + i);
    }
    for (let e = 0; e < 4; e++) for (let q = 0; q < N; q++) {
      const s0 = e * (N + 1) + q, a = edgeTop[s0], b = edgeTop[s0 + 1], sa = skirtStart + s0, sb = sa + 1;
      idx.push(a, b, sa, b, sb, sa, a, sa, b, b, sa, sb); // both windings: skirts are seen from either side
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('uvg', new THREE.BufferAttribute(uvg, 2));
    g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere();
    t.mesh = new THREE.Mesh(g, this._material(t.tex));
    t.mesh.position.copy(c); t.mesh.matrixAutoUpdate = true; t.mesh.frustumCulled = true;
    t.heights = hs; t.lat0 = lat0; t.lat1 = lat1; t.lon0 = lon0; t.lon1 = lon1;
  }
  _dropTile(t) {
    t.dropped = true;
    if (t.mesh) { this.group.remove(t.mesh); t.mesh.geometry.dispose(); t.mesh.material.dispose(); }
    if (t.tex) t.tex.dispose();
    t.mesh = null; t.tex = null;
  }
  _tile(z, x, y) {
    const k = this.key(z, x, y);
    let t = this.tiles.get(k);
    if (!t) { t = { z, x, y, state: 'new', used: 0, d: 0 }; this.tiles.set(k, t); }
    return t;
  }

  // ---------------------------------------------------------------- per frame
  // camLocal: camera position in the Earth-fixed frame (km). Returns the number of tiles shown.
  update(camLocal, maxZ = 19) {
    this.frame++;
    const zMax = Math.min(maxZ, PROVIDERS[this.provider].maxZ);
    const r = camLocal.length(), alt = Math.max(0.0005, r - R_EARTH);
    const lat = Math.asin(Math.max(-1, Math.min(1, camLocal.y / r))), lon = Math.atan2(-camLocal.z, camLocal.x);
    // horizon: everything within this angle of the point under the camera can be visible
    const horizon = Math.acos(R_EARTH / (R_EARTH + alt)) + 0.12;
    for (const t of this.tiles.values()) if (t.mesh) t.mesh.visible = false;
    const shown = [];
    const Z0 = 3;
    const n0 = 2 ** Z0;
    const tmp = new THREE.Vector3();
    const visit = (z, x, y) => {
      const t = this._tile(z, x, y);
      t.used = this.frame;
      const la0 = latOf(y, z), la1 = latOf(y + 1, z), lo0 = lonOf(x, z), lo1 = lonOf(x + 1, z);
      const cl = Math.max(la1, Math.min(la0, lat)), co = Math.max(lo0, Math.min(lo1, lon)); // nearest point of the tile
      // angular distance from the point under the camera to the tile
      const ang = Math.acos(Math.max(-1, Math.min(1, dirOf(cl, co, tmp).dot(dirOf(lat, lon, new THREE.Vector3())))));
      if (ang > horizon) return false;
      const ground = ang * R_EARTH, dist = Math.hypot(ground, alt);
      t.d = dist;
      const size = (lo1 - lo0) * R_EARTH * Math.cos((la0 + la1) / 2);
      const split = z < zMax && dist < size * 2.2;
      if (t.state === 'new') this._request(t);
      if (split) {
        const kids = [[2 * x, 2 * y], [2 * x + 1, 2 * y], [2 * x, 2 * y + 1], [2 * x + 1, 2 * y + 1]].map(([a, b]) => this._tile(z + 1, a, b));
        for (const c of kids) { c.used = this.frame; if (c.state === 'new') { c.d = dist; this._request(c); } }
        const ready = kids.every((c) => c.state === 'ok' || c.state === 'fail');
        if (ready && kids.some((c) => c.state === 'ok')) {
          for (const c of kids) {
            if (c.state === 'ok') visit(c.z, c.x, c.y);
            else if (t.state === 'ok') shown.push(t); // a missing child: the parent covers (overlap is harmless)
          }
          return true;
        }
      }
      if (t.state === 'ok') shown.push(t);
      return true;
    };
    for (let y = 0; y < n0; y++) for (let x = 0; x < n0; x++) visit(Z0, x, y);
    for (const t of new Set(shown)) { if (!t.mesh.parent) this.group.add(t.mesh); t.mesh.visible = true; }
    this.visible = shown.length;
    this._pump();
    // forget what has not been needed for a while
    if (this.tiles.size > 700) {
      const old = [...this.tiles.values()].filter((t) => this.frame - t.used > 120 && t.z > Z0).sort((a, b) => a.used - b.used);
      for (const t of old.slice(0, this.tiles.size - 600)) { this._dropTile(t); this.tiles.delete(this.key(t.z, t.x, t.y)); }
    }
    if (this.terrain.size > 500) {
      const old = [...this.terrain.values()].filter((t) => t.state !== 'wait').sort((a, b) => a.used - b.used);
      for (const t of old.slice(0, this.terrain.size - 400)) this.terrain.delete(this.key(t.z, t.x, t.y));
    }
    return this.visible;
  }
  // ground height (km) under a lat/lon from the finest tile that is loaded
  heightAt(lat, lon) {
    for (let z = PROVIDERS[this.provider].maxZ; z >= 3; z--) {
      const [fx, fy] = tileXY(lat, lon, z), x = Math.floor(fx), y = Math.floor(fy);
      const t = this.tiles.get(this.key(z, x, y));
      if (!t || t.state !== 'ok' || !t.heights) continue;
      const gx = (fx - x) * N, gy = (fy - y) * N, i = Math.min(N - 1, Math.floor(gx)), j = Math.min(N - 1, Math.floor(gy)), ax = gx - i, ay = gy - j;
      const H = t.heights, W = N + 1;
      return ((H[j * W + i] * (1 - ax) + H[j * W + i + 1] * ax) * (1 - ay) + (H[(j + 1) * W + i] * (1 - ax) + H[(j + 1) * W + i + 1] * ax) * ay) * this.exag;
    }
    return null;
  }
  clear() {
    for (const t of this.tiles.values()) this._dropTile(t);
    this.tiles.clear(); this.queue.length = 0;
  }
}
