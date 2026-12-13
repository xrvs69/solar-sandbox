// Meshes and materials for bodies
import * as THREE from 'three';
import { patchPlanetMaterial, patchCraftMaterial, atmosphereMaterial, sunMaterial, diskMaterial, brownDwarfMaterial } from './materials.js';
import { buildProbeModel } from '../probes.js';
import { SHAPES, randomShape, shapeGeometry } from './shapes.js';
import { renderSurface, recipeFromPalette, surfaceGPU } from './surface.js';
import { renderExo, exoKind, exoGPU, starSurface } from './exo.js';
const hashStr = (s) => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };

const loader = new THREE.TextureLoader();
const texCache = new Map();
export const HD = { available: new Set() };
let maxAniso = 8;
export function setMaxAniso(a) { maxAniso = a; }

export function texUrl(def, hdName) {
  if (hdName && HD.available.has(hdName)) return 'hd/' + hdName;
  return def;
}
export function loadTex(url, srgb = true) {
  const key = url + (srgb ? '|s' : '|l');
  if (texCache.has(key)) return texCache.get(key);
  const t = loader.load(url);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = maxAniso;
  texCache.set(key, t);
  return t;
}
export function clearTexCache() { for (const t of texCache.values()) t.dispose(); texCache.clear(); }

const SPHERE_HI = new THREE.SphereGeometry(1, 192, 96);
const SPHERE_LO = new THREE.SphereGeometry(1, 72, 36);
let SPHERE_ULTRA = null; // dense mesh for real terrain close-ups, built on first use
export function ultraSphere() { return SPHERE_ULTRA || (SPHERE_ULTRA = new THREE.SphereGeometry(1, 768, 384)); }
export { SPHERE_HI };
function heightTex(url) {
  const key = url + '|h';
  if (texCache.has(key)) return texCache.get(key);
  let t;
  if (/\.dem$/.test(url)) { // real altimetry (16-bit, decoded in a worker); texels hold the low byte in R, the high byte in G
    t = new THREE.DataTexture(new Uint8Array(2), 1, 1, THREE.RGFormat, THREE.UnsignedByteType);
    t.userData.le = true;
    const w = new Worker(new URL('./dem-worker.js', import.meta.url), { type: 'module' });
    w.onmessage = (e) => {
      w.terminate();
      const m = e.data;
      if (!m.ok) { console.error('elevation map', url, m.error); return; }
      t.image = { data: new Uint8Array(m.data.buffer), width: m.w, height: m.h };
      t.needsUpdate = true;
      t.userData.cpu = { w: m.w, h: m.h, data: m.data, lo: m.lo, step: m.step };
      for (const f of t.userData.onCpu || []) f(t);
    };
    w.postMessage({ url: new URL(url, location.href).href });
  } else {
    t = loader.load(url, (tex) => { // CPU copy for the camera's ground clearance
      const img = tex.image, w = img.width, h = img.height;
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, w, h).data, out = new Uint16Array(w * h);
      for (let k = 0; k < w * h; k++) out[k] = d[k * 4] * 256 + d[k * 4 + 1];
      tex.userData.cpu = { w, h, data: out };
    });
  }
  t.flipY = false; t.generateMipmaps = false; t.minFilter = t.magFilter = THREE.NearestFilter;
  texCache.set(key, t);
  return t;
}
export { heightTex };
const SPHERE_ATM = new THREE.SphereGeometry(1, 96, 48);

// --- seeded RNG / procedural texture ---------------------------------------
function rng(seed) {
  let s = 0;
  for (const c of seed) s = (s * 31 + c.charCodeAt(0)) | 0;
  return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Cached procedural textures: fragments share one small texture, other bodies keep theirs across undo/redo.
const procCache = new Map();
function procTex(seed, p, size) {
  const lite = size <= 512;
  const variant = lite ? 'frag' + (hashStr(seed) % 4) : seed; // fragments share four looks per palette
  const key = (lite ? variant : seed + '@' + size) + '|' + JSON.stringify(p);
  let e = procCache.get(key);
  if (!e) {
    if (exoGPU() && exoKind(p) >= 0) { // gas giants, ocean and lava worlds: 4K generated on the GPU
      const st = renderExo(exoKind(p), p, variant, size, size >= 1024); // big maps are filled over several frames
      e = { tex: st.map, refs: 0, key, timer: 0, dispose: st.dispose }; if (exoKind(p) !== 0) e.tex.userData.bump = st.bump; // no relief on clouds
    } else if (surfaceGPU() && !p.bands && !p.ocean && !p.lava && !p.clouds) { // solid surfaces: generated on the GPU from 3D noise
      const st = renderSurface(p.recipe || recipeFromPalette(p), variant, size);
      e = { tex: st.map, refs: 0, key, timer: 0, dispose: st.dispose }; e.tex.userData.bump = st.bump;
    } else e = { tex: proceduralTexture(variant, p, size), refs: 0, key, timer: 0 };
    e.tex.userData.procKey = key; procCache.set(key, e);
  }
  e.refs++; clearTimeout(e.timer);
  return e.tex;
}
function releaseProcTex(tex) {
  const e = procCache.get(tex.userData.procKey);
  if (!e) return false;
  if (--e.refs <= 0) e.timer = setTimeout(() => { if (e.refs <= 0) { if (e.dispose) e.dispose(); else e.tex.dispose(); procCache.delete(e.key); } }, 20000);
  return true;
}

export function proceduralTexture(seed, p, size = 2048) {
  const W = size, H = size / 2, kS = size / 2048;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const R = rng(seed);
  g.fillStyle = p.base; g.fillRect(0, 0, W, H);
  for (const [n0, size0, a] of [[80, 240, 0.10], [600, 80, 0.08], [5000, 18, 0.06], [12000, 5, 0.05]]) {
    const n = Math.round(n0 * Math.max(kS * kS, 0.06)), size = size0 * kS;
    for (let k = 0; k < n; k++) {
      g.globalAlpha = a * R();
      g.fillStyle = R() < 0.5 ? p.light : p.dark;
      const x = R() * W, y = R() * H, r = size * (0.3 + R());
      g.beginPath(); g.ellipse(x, y, r * 1.5, r, 0, 0, Math.PI * 2); g.fill();
    }
  }
  const nc = Math.round(1800 * (p.craters ?? 0.7) * Math.max(kS * kS, 0.08));
  for (let k = 0; k < nc; k++) {
    const r = (Math.pow(R(), 3) * 50 + 2) * kS, x = R() * W, y = H * 0.05 + R() * H * 0.9;
    g.globalAlpha = 0.35; g.fillStyle = p.dark; g.beginPath(); g.ellipse(x, y, r * 1.2, r, 0, 0, Math.PI * 2); g.fill();
    g.globalAlpha = 0.3; g.strokeStyle = p.light; g.lineWidth = Math.max(1, r * 0.25);
    g.beginPath(); g.ellipse(x + r * 0.1, y - r * 0.1, r * 1.2, r, 0, Math.PI * 0.9, Math.PI * 1.9); g.stroke();
  }
  if (p.bands) { // gas/ice giant cloud bands with turbulent edges
    g.globalAlpha = 1;
    let y = 0;
    while (y < H) {
      const h = 10 + R() * 70 * p.bands, col = R() < 0.5 ? p.light : p.dark;
      g.globalAlpha = 0.25 + R() * 0.45; g.fillStyle = col;
      g.beginPath(); g.moveTo(0, y);
      for (let x = 0; x <= W; x += 32) g.lineTo(x, y + Math.sin(x * 0.01 + R() * 2) * 4);
      for (let x = W; x >= 0; x -= 32) g.lineTo(x, y + h + Math.sin(x * 0.013 + R() * 2) * 5);
      g.fill(); y += h * (0.6 + R() * 0.8);
    }
    for (let k = 0; k < 8; k++) { // storms
      g.globalAlpha = 0.5; g.fillStyle = R() < 0.5 ? p.light : p.dark;
      const x = R() * W, yy = H * (0.2 + R() * 0.6), r = 10 + R() * 40; g.beginPath(); g.ellipse(x, yy, r * 1.8, r, 0, 0, Math.PI * 2); g.fill();
    }
  }
  if (p.ocean) { // continents + ice caps + clouds
    for (let k = 0; k < 26; k++) {
      const cx = R() * W, cy = H * (0.2 + R() * 0.6), n = 12 + R() * 30;
      g.fillStyle = R() < 0.6 ? p.light : '#b59a6a';
      for (let j = 0; j < n; j++) { g.globalAlpha = 0.9; const r = 15 + R() * 60; g.beginPath(); g.ellipse(cx + (R() - 0.5) * 220, cy + (R() - 0.5) * 120, r * 1.4, r, R() * 3, 0, Math.PI * 2); g.fill(); }
    }
    g.globalAlpha = 0.95; g.fillStyle = '#eef6ff'; g.fillRect(0, 0, W, H * 0.06); g.fillRect(0, H * 0.94, W, H * 0.06);
  }
  if (p.clouds) {
    g.fillStyle = '#ffffff';
    for (let k = 0; k < 1400; k++) { g.globalAlpha = 0.08 + R() * 0.12; const r = 6 + R() * 40; g.beginPath(); g.ellipse(R() * W, R() * H, r * 2.5, r * 0.6, 0, 0, Math.PI * 2); g.fill(); }
  }
  if (p.lava) { // glowing cracks
    g.strokeStyle = p.light; g.lineCap = 'round';
    for (let k = 0; k < 420; k++) {
      g.globalAlpha = 0.5 + R() * 0.5; g.lineWidth = 1 + R() * 4;
      let x = R() * W, y = R() * H; g.beginPath(); g.moveTo(x, y);
      for (let j = 0; j < 8; j++) { x += (R() - 0.5) * 70; y += (R() - 0.5) * 40; g.lineTo(x, y); }
      g.stroke();
    }
  }
  g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = maxAniso;
  return t;
}
export function tempTint(T) {
  const t = T / 100; let r, g, b;
  if (t <= 66) { r = 255; g = 99.47 * Math.log(t) - 161.1; b = t <= 19 ? 0 : 138.5 * Math.log(t - 10) - 305; }
  else { r = 329.7 * Math.pow(t - 60, -0.1332); g = 288.1 * Math.pow(t - 60, -0.0755); b = 255; }
  const c = (x) => Math.max(0, Math.min(255, x)) / 255;
  return new THREE.Color().setRGB(c(r), c(g), c(b), THREE.SRGBColorSpace); // blackbody colours are display (sRGB) values
}

let glowTex = null;
export function glowTexture() {
  if (glowTex) return glowTex;
  const S = 512, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d');
  const grd = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.1, 'rgba(255,245,225,0.75)');
  grd.addColorStop(0.2, 'rgba(255,215,160,0.28)');
  grd.addColorStop(0.45, 'rgba(255,170,90,0.07)');
  grd.addColorStop(1, 'rgba(255,140,60,0)');
  g.fillStyle = grd; g.fillRect(0, 0, S, S);
  glowTex = new THREE.CanvasTexture(cv);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

export function starTint(GM) {
  // rough main-sequence colour from mass
  const m = GM / 1.32712440018e11;
  if (m < 0.45) return new THREE.Color(1.0, 0.55, 0.35);
  if (m < 0.8) return new THREE.Color(1.0, 0.78, 0.55);
  if (m < 1.4) return new THREE.Color(1.0, 0.95, 0.88);
  return new THREE.Color(0.75, 0.85, 1.0);
}

// Build visual objects for a sim body
export function buildVisual(b, quality) {
  const def = b.def || {};
  const group = new THREE.Group();
  const v = { group, u: null };

  if (b.star) {
    // stars without their own map get a generated 4K photosphere (granulation, sunspots), tinted by temperature
    const map = !def.texture && starSurface() ? starSurface((t) => { if (v.mesh?.material?.uniforms?.uMap) v.mesh.material.uniforms.uMap.value = t; }) : loadTex(texUrl(def.texture || 'textures/2k_sun.jpg', def.hd));
    const tint = def.id === 'sun' ? new THREE.Color(1.0, 0.82, 0.62) : def.teff ? tempTint(def.teff) : starTint(b.GM);
    const boost = def.teff && def.id !== 'sun' ? (def.teff < 3600 ? 0.55 : def.teff < 5000 ? 0.85 : def.teff < 7000 ? 1.1 : 1.25) : 1.25; // cool stars dimmer so tone mapping keeps their colour
    if (def.brownDwarf) { // banded, self-glowing gas ball instead of a photosphere
      const T = def.teff || 900, pal = T > 1300 ? { base: '#7a3420', light: '#c0663a', dark: '#3a1208', bands: 1 } : T > 550 ? { base: '#5a2440', light: '#8e4a66', dark: '#22091a', bands: 1 } : { base: '#3a2030', light: '#62404f', dark: '#150811', bands: 0.8 };
      v.mesh = new THREE.Mesh(SPHERE_HI, brownDwarfMaterial(procTex(b.id, pal, 2048), T));
      if (map?.userData?.procKey) releaseProcTex(map);
    } else v.mesh = new THREE.Mesh(SPHERE_HI, sunMaterial(map, tint, boost, def.teff ? 1 : 0));
    const gm = new THREE.SpriteMaterial({ map: glowTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, color: tint.clone().multiplyScalar(1.3 * boost / 1.25) });
    v.glow = new THREE.Sprite(gm);
    if (def.brownDwarf) gm.color.multiplyScalar(0.3); // a faint heat haze, not a stellar glare
    group.add(v.glow);
    // not a scene light: a fixed pool of lights in app.js goes to the brightest stars, so a new star never
    // changes the light count (that would recompile every lit material and freeze the app for a moment)
    v.light = { color: tint.clone(), intensity: 3.4 };
    if (def.fx === 'pulsar' || def.fx === 'magnetar') addBeams(v, def.fx);
  } else if (def.type === 'probe' && !def.natural) {
    v.mesh = buildProbeModel(def.model, b.radius, def.surface ? { ground: def.groundColor || '#b07a55', seed: def.id.length * 31 + def.model.length, clear: b.radius * 1000 * 1.3, slabs: def.surface === 'venus' } : {});
    v.probe = true;
    v.mesh.traverse((o) => { if (o.material) [].concat(o.material).forEach(patchCraftMaterial); }); // eclipses and night fall on craft too
  } else if (b.blackHole) {
    v.mesh = new THREE.Mesh(SPHERE_LO, new THREE.MeshBasicMaterial({ color: 0x000000 }));
    if (b.GM > 1e9) { // only stellar-mass holes get a glowing accretion disk
      const disk = new THREE.Mesh(new THREE.RingGeometry(3, 14, 256, 4), diskMaterial());
      const rngf = rng(b.id);
      disk.rotation.set(-Math.PI / 2 + (rngf() - 0.5) * 0.9, 0, (rngf() - 0.5) * 0.9);
      group.add(disk); v.disk = disk;
    }
    if (def.fx === 'quasar') addBeams(v, 'quasar');
  } else {
    const pSize = def.mapSize || ((b.gen > 0 || /^frag/.test(b.id)) ? 512 : b.radius < 300 ? 1024 : b.radius < 2000 ? 2048 : 4096);
    // procedural surfaces start as a small map and are regenerated at full size once the body is seen up close
    const pal = def.procedural || { base: b.color || '#888', light: '#bbb', dark: '#444', craters: 0.7 };
    const lazy = !def.texture && pSize > 512;
    const map = def.texture ? loadTex(texUrl(def.texture, def.hd)) : procTex(b.id, pal, lazy ? 256 : pSize);
    if (lazy) v.surfUp = { seed: b.id, p: pal, size: pSize };
    const mat = new THREE.MeshStandardMaterial({ map, roughness: 1, metalness: 0 });
    if (def.bump && quality.bump) { mat.bumpMap = map; mat.bumpScale = 1.2; }
    else if (map.userData.bump && quality.bump !== false) { mat.bumpMap = map.userData.bump; mat.bumpScale = 1.6; } // generated relief
    const night = def.night ? loadTex(texUrl(def.night, def.hdNight)) : null;
    const ringTex = def.rings ? loadTex(texUrl(def.rings.texture, def.rings.hd)) : null;
    const tr = def.terrain && quality.terrain !== false ? def.terrain : null;
    if (tr) {
      mat.normalMap = loadTex(tr.normal, false);
      mat.normalScale.set(1, 1);
      mat.bumpMap = null;
    }
    // gas giants have no solid surface to add relief to
    v.u = patchPlanetMaterial(mat, { ocean: !!def.ocean, night, ringTex, height: tr ? heightTex(tr.height) : null, detail: b.radius < 15000 });
    v.u.uR.value = b.radius; v.u.uSeed.value = (b.id.length * 7.13) % 50;
    // crater density: old airless surfaces are saturated, young or atmospheric ones are not
    v.u.uCrater.value = { earth: 0, venus: 0.05, titan: 0.05, io: 0, europa: 0.15, enceladus: 0.4, triton: 0.15, pluto: 0.5, mars: 0.6 }[def.id] ?? (def.atmosphere ? 0.1 : 1);
    v.map = map;
    if (tr) { v.u.uHeight.value.set(tr.lo, tr.hi, 0); v.terrain = tr; v.heightTex = v.u.uHeightTex.value; v.u.uHeightLE.value = v.heightTex.userData.le ? 1 : 0; }
    v.mesh = new THREE.Mesh(SPHERE_HI, mat);
    // small bodies are not rounded by their own gravity: give them a real irregular shape
    const frag = b.gen > 0 || /^frag/.test(b.id);
    const spec = def.shape || SHAPES[def.sb] || (!tr && !def.rings && !def.atmosphere && (b.radius < 380 || (frag && b.radius < 1500)) && (def.sbKind || frag || ['asteroid', 'comet', 'kbo', 'centaur'].includes(def.type))
      ? randomShape(frag ? 'frag' + (hashStr(b.id) % 16) : b.id.replace(/#\d+$/, ''), def.type === 'comet' ? 'comet' : frag ? 'fragment' : 'rock') : null);
    if (spec) { v.mesh.geometry = shapeGeometry(spec, frag ? 'frag' + (hashStr(b.id) % 16) : (def.sb || b.id)); v.irregular = true; }

    if (def.clouds) {
      const cm = new THREE.MeshStandardMaterial({ color: 0xffffff, alphaMap: loadTex(texUrl(def.clouds, def.hdClouds), false), transparent: true, depthWrite: false, roughness: 1, metalness: 0 });
      v.cu = patchPlanetMaterial(cm, {});
      const clouds = new THREE.Mesh(SPHERE_HI, cm);
      clouds.scale.setScalar(1.0035);
      v.mesh.add(clouds); v.clouds = clouds;
    }
    if (def.rings) {
      const r0 = def.rings.inner / def.radius, r1 = def.rings.outer / def.radius;
      const rg = new THREE.RingGeometry(r0, r1, 512, 1);
      const pos = rg.attributes.position, uv = rg.attributes.uv;
      for (let k = 0; k < pos.count; k++) uv.setXY(k, (Math.hypot(pos.getX(k), pos.getY(k)) - r0) / (r1 - r0), 0.5);
      const rm = new THREE.MeshStandardMaterial({ map: ringTex, side: THREE.DoubleSide, transparent: true, depthWrite: false, roughness: 1, metalness: 0 });
      v.ru = patchPlanetMaterial(rm, {});
      const ring = new THREE.Mesh(rg, rm);
      ring.rotation.x = -Math.PI / 2;
      v.mesh.add(ring); v.ring = ring;
    }
    if (def.atmosphere) {
      const am = atmosphereMaterial(def.atmosphere, def.radius);
      const atm = new THREE.Mesh(SPHERE_ATM, am);
      atm.scale.setScalar(am.uniforms.uAtm.value);
      group.add(atm); v.atm = atm;
    }
  }
  group.add(v.mesh);
  return v;
}

// swap a body's placeholder surface for the full-resolution one (call at most once per frame)
export function upgradeSurface(v) {
  if (v.surfWait) { // a map being generated over several frames: swap it in once it is complete
    if (v.surfWait.userData.ready === false) return false;
    const map = v.surfWait; v.surfWait = null; swapSurface(v, map); return true;
  }
  const u = v.surfUp; if (!u || !v.mesh) return false;
  v.surfUp = null;
  const map = procTex(u.seed, u.p, u.size);
  if (map.userData.ready === false) { v.surfWait = map; return false; }
  swapSurface(v, map);
  return true;
}
function swapSurface(v, map) {
  if (!v.mesh) { releaseProcTex(map); return; }
  const mat = v.mesh.material, old = mat.map;
  mat.map = map;
  if (mat.bumpMap && mat.bumpMap === old?.userData?.bump) mat.bumpMap = map.userData.bump || null;
  v.map = map;
  if (old?.userData?.procKey) releaseProcTex(old);
  return true;
}

export function disposeVisual(v) {
  if (v.surfWait) { releaseProcTex(v.surfWait); v.surfWait = null; }
  v.group.traverse((o) => {
    if (v.probe) { if (o.geometry && !o.geometry.userData.shared && ![SPHERE_HI, SPHERE_LO, SPHERE_ATM, SPHERE_ULTRA].includes(o.geometry)) o.geometry.dispose(); return; }
    const m = o.material?.map;
    if (m?.userData?.procKey) { if (o === v.mesh) releaseProcTex(m); o.material.dispose?.(); }
    else {
      if (o.material && !m?.isCanvasTexture) o.material.dispose?.();
      if (m?.isCanvasTexture && m !== glowTex) m.dispose();
    }
    if (o.geometry && !o.geometry.userData.shared && ![SPHERE_HI, SPHERE_LO, SPHERE_ATM, SPHERE_ULTRA].includes(o.geometry)) o.geometry.dispose();
  });
}

// Milky Way background: Gaia EDR3 render, galactic coordinates
export function buildSky() {
  const tex = loadTex('textures/milky_way_gaia.jpg');
  tex.wrapS = THREE.RepeatWrapping; tex.repeat.x = -1; tex.offset.x = 1;
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, depthWrite: false, color: new THREE.Color(0.5, 0.5, 0.5) }));
  m.renderOrder = -10;
  m.frustumCulled = false;
  const Rg = [[-0.0548755604, -0.8734370902, -0.4838350155], [0.4941094279, -0.4448296300, 0.7469822445], [-0.8676661490, -0.1980763734, 0.4559837762]];
  const eps = 23.4392911 * Math.PI / 180;
  const galToEq = (g) => [0, 1, 2].map((i) => Rg[0][i] * g[0] + Rg[1][i] * g[1] + Rg[2][i] * g[2]);
  const eqToEcl = (e) => [e[0], Math.cos(eps) * e[1] + Math.sin(eps) * e[2], -Math.sin(eps) * e[1] + Math.cos(eps) * e[2]];
  const toT = (a) => new THREE.Vector3(a[0], a[2], -a[1]);
  const X = toT(eqToEcl(galToEq([1, 0, 0]))), Y = toT(eqToEcl(galToEq([0, 0, 1])));
  const Z = new THREE.Vector3().crossVectors(X, Y);
  m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
  return m;
}

// Lens flare elements in screen space (HUD scene, orthographic -1..1)
export function buildFlare() {
  const mk = (draw, S = 256) => {
    const cv = document.createElement('canvas'); cv.width = cv.height = S;
    draw(cv.getContext('2d'), S);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  };
  const disc = mk((g, S) => { const r = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2); r.addColorStop(0, 'rgba(255,255,255,0.6)'); r.addColorStop(0.7, 'rgba(255,255,255,0.25)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, S, S); });
  const ringT = mk((g, S) => { const r = g.createRadialGradient(S / 2, S / 2, S * 0.36, S / 2, S / 2, S / 2); r.addColorStop(0, 'rgba(255,255,255,0)'); r.addColorStop(0.5, 'rgba(160,200,255,0.5)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, S, S); });
  const streak = mk((g, S) => { const r = g.createLinearGradient(0, 0, S, 0); r.addColorStop(0, 'rgba(255,255,255,0)'); r.addColorStop(0.5, 'rgba(255,240,220,1)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, S / 2 - 2, S, 4); });
  const hex = mk((g, S) => { g.filter = 'blur(' + Math.round(S * 0.03) + 'px)'; g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; g.lineTo(S / 2 + Math.cos(a) * S * 0.45, S / 2 + Math.sin(a) * S * 0.45); } g.fill(); });
  const grp = new THREE.Group();
  const els = [
    [streak, 0, 1.6, 0.05, new THREE.Color(1.0, 0.85, 0.7), true],
    [disc, 0, 0.35, 0.35, new THREE.Color(1.0, 0.9, 0.75)],
    [hex, 0.35, 0.06, 0.06, new THREE.Color(0.4, 0.8, 1.0)],
    [disc, 0.55, 0.04, 0.04, new THREE.Color(0.6, 1.0, 0.6)],
    [hex, 0.8, 0.10, 0.10, new THREE.Color(0.7, 0.5, 1.0)],
    [ringT, 1.15, 0.28, 0.28, new THREE.Color(0.5, 0.7, 1.0)],
    [disc, 1.4, 0.07, 0.07, new THREE.Color(1.0, 0.6, 0.3)],
    [hex, 1.7, 0.14, 0.14, new THREE.Color(0.4, 0.6, 1.0)],
  ];
  for (const [map, t, sx, sy, color] of els) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, color, blending: THREE.AdditiveBlending, transparent: true, depthTest: false, depthWrite: false }));
    s.userData = { t, sx, sy, base: color.clone() };
    grp.add(s);
  }
  return grp;
}

// Terrain height (km) under a direction given in the mesh's local frame (matches SphereGeometry's UV layout).
export function terrainHeightAt(v, lx, ly, lz) {
  const cpu = v.heightTex && v.heightTex.userData.cpu;
  if (!cpu) return v.terrain ? v.terrain.hi : 0;
  let u = Math.atan2(lz, -lx) / (2 * Math.PI); if (u < 0) u += 1;
  const th = Math.acos(Math.max(-1, Math.min(1, ly / Math.hypot(lx, ly, lz))));
  const x = Math.min(cpu.w - 1, Math.floor(u * cpu.w)), y = Math.min(cpu.h - 1, Math.floor(th / Math.PI * cpu.h));
  let m = 0; // max of a small neighbourhood so the camera never clips a slope
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const yy = Math.max(0, Math.min(cpu.h - 1, y + dy)), xx = (x + dx + cpu.w) % cpu.w;
    m = Math.max(m, cpu.data[yy * cpu.w + xx]);
  }
  return v.terrain.lo + m / 65535 * (v.terrain.hi - v.terrain.lo);
}

// ---------------------------------------------------------------- pulsar beams and quasar jets
let beamTex = null;
function beamTexture() {
  if (beamTex) return beamTex;
  const cv = document.createElement('canvas'); cv.width = 4; cv.height = 256;
  const g = cv.getContext('2d'), r = g.createLinearGradient(0, 0, 0, 256);
  r.addColorStop(0, 'rgba(255,255,255,0)'); r.addColorStop(0.6, 'rgba(255,255,255,0.35)'); r.addColorStop(1, 'rgba(255,255,255,1)');
  g.fillStyle = r; g.fillRect(0, 0, 4, 256);
  beamTex = new THREE.CanvasTexture(cv); return beamTex;
}
function addBeams(v, kind) {
  const col = kind === 'magnetar' ? new THREE.Color(1.6, 0.7, 2.4) : kind === 'quasar' ? new THREE.Color(0.9, 1.4, 2.6) : new THREE.Color(1.1, 1.6, 2.6);
  const spin = new THREE.Group(), tilt = new THREE.Group();
  const wide = kind === 'quasar' ? 0.035 : kind === 'magnetar' ? 0.14 : 0.1;
  for (const sgn of [1, -1]) {
    const geo = new THREE.ConeGeometry(wide, 1, 48, 1, true); geo.translate(0, -0.5, 0); // apex at origin, opening outward along -y
    const m = new THREE.MeshBasicMaterial({ map: beamTexture(), color: col, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const cone = new THREE.Mesh(geo, m);
    cone.rotation.x = sgn > 0 ? Math.PI : 0;
    tilt.add(cone);
  }
  tilt.rotation.z = kind === 'quasar' ? 0 : 0.55; // magnetic axis misaligned with spin axis → lighthouse sweep
  spin.add(tilt);
  v.group.add(spin);
  v.beams = spin; v.beamKind = kind;
}
