// The universe beyond the Solar neighbourhood, drawn as particle systems at their real positions:
// the Milky Way (bar, four arms, bulge, dust lanes, star-forming regions, globular clusters) with the Sun in
// its real place, the Local Group (Andromeda, Triangulum, the Magellanic Clouds, dwarf galaxies), the cosmic
// web of the nearby universe with the real galaxy clusters as its nodes and the Laniakea supercluster around
// them, and the observable universe out to the cosmic microwave background, 46.5 billion light years away.
// Everything lives in the simulation frame (km, ecliptic J2000, Sun at the origin); units inside are light years.
import * as THREE from 'three';
import { extraCosmic } from './cosmos-data.js';
import { coreTable, GalaxyCollider, colliderSupported, KPC_KM } from './collide.js';

export const LY = 9.4607e12;
// overall exposure of everything beyond the stars: toned down so galaxies, clusters and superclusters look like deep
// photographs (bright, never blown-out cores; faint outskirts) instead of glowing balls; GLARE caps the total light
// of a galaxy that is only a few pixels across
const EXPOSE = 0.55, GLARE = 1.6, GLARE_A = 0.028;
const EPS = 23.4392911 * Math.PI / 180;
// galactic -> equatorial (transpose of the IAU equatorial -> galactic rotation)
const RG = [[-0.0548755604, -0.8734370902, -0.4838350155], [0.4941094279, -0.4448296300, 0.7469822445], [-0.8676661490, -0.1980763734, 0.4559837762]];
const galToEq = (g) => [0, 1, 2].map((i) => RG[0][i] * g[0] + RG[1][i] * g[1] + RG[2][i] * g[2]);
const eqToEcl = (e) => [e[0], Math.cos(EPS) * e[1] + Math.sin(EPS) * e[2], -Math.sin(EPS) * e[1] + Math.cos(EPS) * e[2]];
const eqDir = (raH, decD) => { const a = raH * Math.PI / 12, d = decD * Math.PI / 180; return [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)]; };
const toT = (a) => new THREE.Vector3(a[0], a[2], -a[1]);
// sim-frame (ecliptic) position in km of an object at RA/Dec and a distance in light years
export const eqPosKm = (raH, decD, ly) => eqToEcl(eqDir(raH, decD)).map((x) => x * ly * LY);
const galDirSim = (g) => eqToEcl(galToEq(g));

function rnd(seed) { let s = seed >>> 0 || 1; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const gauss = (R) => { let u = 0; while (u === 0) u = R(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * R()); };

// ---------------------------------------------------------------- particle material (sizes in light years)
function pointsMaterial({ dust = false, floor = 0.002, near = 0 } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { uAlpha: { value: 0 }, uFocal: { value: 800 }, uPR: { value: 1 }, uUnit: { value: LY }, uFloor: { value: floor }, uNear: { value: near } },
    vertexShader: /* glsl */`
      attribute vec3 color; attribute float size; varying vec3 vC; varying float vA;
      uniform float uAlpha, uFocal, uPR, uUnit, uFloor, uNear;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float z = -mv.z;
        float px = z > 0.0 ? size * uUnit * uFocal / z : 0.0;
        gl_PointSize = clamp(px, 1.0, 64.0) * uPR;
        vA = z > 0.0 ? uAlpha * clamp(px * px, uFloor, 1.0) : 0.0;
        if (uNear > 0.0) vA *= 1.0 - smoothstep(uNear, uNear * 4.0, px); // a blob standing for many galaxies vanishes once the camera is among them
        vC = color;
      }`,
    fragmentShader: dust ? /* glsl */`
      varying vec3 vC; varying float vA;
      void main() { vec2 d = gl_PointCoord - 0.5; float a = exp(-dot(d, d) * 10.0) * vA; if (a < 0.002) discard; gl_FragColor = vec4(0.0, 0.0, 0.0, a); }`
      : /* glsl */`
      varying vec3 vC; varying float vA;
      void main() { vec2 d = gl_PointCoord - 0.5; float a = exp(-dot(d, d) * 12.0) * vA; if (a < 0.001) discard; gl_FragColor = vec4(vC * a, 1.0); }`,
    blending: dust ? THREE.CustomBlending : THREE.AdditiveBlending,
    blendSrc: THREE.ZeroFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    depthWrite: false, depthTest: false, transparent: true,
  });
}
// the same look, but each star's place read from the galaxy-collision state texture (ecliptic kpc)
function statePointsMaterial(src) {
  const dust = src.blending === THREE.CustomBlending;
  const m = new THREE.ShaderMaterial({
    uniforms: { tState: { value: null }, uOff: { value: new THREE.Vector3() }, uAlpha: { value: 0 }, uFocal: { value: 800 }, uPR: { value: 1 }, uUnit: { value: LY },
      uFloor: { value: src.uniforms.uFloor.value }, uNear: { value: src.uniforms.uNear?.value || 0 } },
    vertexShader: /* glsl */`
      attribute vec3 color; attribute float size; attribute float idx; varying vec3 vC; varying float vA;
      uniform sampler2D tState; uniform vec3 uOff; uniform float uAlpha, uFocal, uPR, uUnit, uFloor, uNear;
      void main() {
        int i = int(idx + 0.5);
        vec3 e = (texelFetch(tState, ivec2(i % 1024, i / 1024), 0).xyz - uOff) * ${KPC_KM.toExponential()};
        vec4 mv = modelViewMatrix * vec4(e.x, e.z, -e.y, 1.0);
        gl_Position = projectionMatrix * mv;
        float z = -mv.z;
        float px = z > 0.0 ? size * uUnit * uFocal / z : 0.0;
        gl_PointSize = clamp(px, 1.0, 64.0) * uPR;
        vA = z > 0.0 ? uAlpha * clamp(px * px, uFloor, 1.0) : 0.0;
        if (uNear > 0.0) vA *= 1.0 - smoothstep(uNear, uNear * 4.0, px);
        vC = color;
      }`,
    fragmentShader: src.fragmentShader,
    blending: src.blending, blendSrc: src.blendSrc, blendDst: src.blendDst,
    depthWrite: false, depthTest: false, transparent: true,
  });
  m.userData.dust = dust;
  return m;
}
function cloud(list, opts) {
  const n = list.length / 7, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 7) { pos[i * 3] = list[j]; pos[i * 3 + 1] = list[j + 1]; pos[i * 3 + 2] = list[j + 2]; col[i * 3] = list[j + 3]; col[i * 3 + 1] = list[j + 4]; col[i * 3 + 2] = list[j + 5]; size[i] = list[j + 6]; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('size', new THREE.BufferAttribute(size, 1));
  const p = new THREE.Points(g, pointsMaterial(opts));
  p.frustumCulled = false; p.renderOrder = opts?.dust ? -4 : -5;
  return p;
}

// ---------------------------------------------------------------- field galaxies: small textured sprites (spiral, elliptical, irregular)
let ATLAS = null;
function galaxyAtlas() {
  if (ATLAS) return ATLAS;
  const T = 128, cv = document.createElement('canvas'); cv.width = T * 3; cv.height = T;
  const x = cv.getContext('2d'), R = rnd(4242);
  x.fillStyle = '#000'; x.fillRect(0, 0, T * 3, T);
  x.globalCompositeOperation = 'lighter';
  const dot = (cx, cy, r, col, a) => { const g = x.createRadialGradient(cx, cy, 0, cx, cy, r); g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(1, `rgba(${col},0)`); x.fillStyle = g; x.fillRect(cx - r, cy - r, 2 * r, 2 * r); };
  // spiral: bright core, two logarithmic arms with blue knots
  dot(T / 2, T / 2, T * 0.5, '255,225,180', 0.35); dot(T / 2, T / 2, T * 0.14, '255,235,200', 0.9);
  for (let k = 0; k < 2; k++) for (let i = 0; i < 700; i++) {
    const f = R(), r = T * (0.06 + 0.4 * f), t = k * Math.PI + Math.log(r / (T * 0.06)) / Math.tan(0.32) + (R() - 0.5) * 0.35;
    dot(T / 2 + r * Math.cos(t), T / 2 + r * Math.sin(t), 2 + 4 * R(), R() < 0.2 ? '255,150,190' : '170,200,255', 0.18 * (1 - f * 0.6));
  }
  // elliptical: smooth warm glow
  for (const [r, a] of [[0.5, 0.25], [0.3, 0.4], [0.14, 0.7], [0.05, 0.9]]) dot(T * 1.5, T / 2, T * r, '255,215,165', a);
  // irregular: clumps of young blue stars
  for (let i = 0; i < 60; i++) { const a = R() * 6.28, r = T * 0.3 * Math.sqrt(R()); dot(T * 2.5 + r * Math.cos(a), T / 2 + r * Math.sin(a) * 0.7, 3 + 10 * R(), R() < 0.25 ? '255,160,200' : '175,205,255', 0.3); }
  dot(T * 2.5, T / 2, T * 0.35, '200,215,255', 0.2);
  ATLAS = new THREE.CanvasTexture(cv); ATLAS.generateMipmaps = true; ATLAS.minFilter = THREE.LinearMipmapLinearFilter;
  return ATLAS;
}
function fieldGalaxies(list, seed, step) { // one textured galaxy for every step-th point of a web layer
  const R = rnd(seed), n = Math.floor(list.length / 7 / step);
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n), shape = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const j = (i * step + Math.floor(R() * step)) * 7;
    pos[i * 3] = list[j] + gauss(R) * 3e5; pos[i * 3 + 1] = list[j + 1] + gauss(R) * 3e5; pos[i * 3 + 2] = list[j + 2] + gauss(R) * 3e5;
    const u = R(), tile = u < 0.6 ? 0 : u < 0.9 ? 1 : 2, k = 0.7 + 0.6 * R();
    col[i * 3] = k; col[i * 3 + 1] = k; col[i * 3 + 2] = k;
    size[i] = (tile === 2 ? 8000 : 20000) + Math.pow(R(), 2) * 90000;
    shape[i * 3] = tile; shape[i * 3 + 1] = R() * Math.PI; shape[i * 3 + 2] = tile === 1 ? 0.55 + 0.45 * R() : tile === 0 ? 0.12 + 0.88 * Math.abs(Math.cos(R() * Math.PI / 2)) : 0.6 + 0.4 * R();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('size', new THREE.BufferAttribute(size, 1));
  g.setAttribute('shape', new THREE.BufferAttribute(shape, 3));
  const m = new THREE.ShaderMaterial({
    uniforms: { uAlpha: { value: 0 }, uFocal: { value: 800 }, uPR: { value: 1 }, uUnit: { value: LY }, uFloor: { value: 0.15 }, uAtlas: { value: galaxyAtlas() } },
    vertexShader: /* glsl */`
      attribute vec3 color; attribute float size; attribute vec3 shape; varying vec3 vC; varying float vA; varying vec3 vS;
      uniform float uAlpha, uFocal, uPR, uUnit, uFloor;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float z = -mv.z, px = z > 0.0 ? 2.0 * size * uUnit * uFocal / z : 0.0;
        gl_PointSize = clamp(px, 1.0, 256.0) * uPR;
        vA = z > 0.0 ? uAlpha * clamp(px * px * 0.04, uFloor, 1.0) : 0.0;
        vC = color; vS = shape;
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uAtlas; varying vec3 vC; varying float vA; varying vec3 vS;
      void main() {
        vec2 d = gl_PointCoord - 0.5; float c = cos(vS.y), s = sin(vS.y);
        vec2 r = vec2(c * d.x - s * d.y, s * d.x + c * d.y); r.y /= vS.z;
        if (abs(r.x) > 0.5 || abs(r.y) > 0.5) discard;
        vec3 t = texture2D(uAtlas, vec2((r.x + 0.5 + vS.x) / 3.0, r.y + 0.5)).rgb * vC * vA;
        if (max(t.r, max(t.g, t.b)) < 0.002) discard;
        gl_FragColor = vec4(t, 1.0);
      }`,
    blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true,
  });
  const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = -5;
  return p;
}

// ---------------------------------------------------------------- spiral galaxy generator (local frame: disk in x-y, z up)
function spiral(o) {
  const R = rnd(o.seed), L = [], D = [];
  const rd = o.radius / 3.6; // exponential scale length
  const put = (x, y, z, c, k, s) => L.push(x, y, z, c[0] * k, c[1] * k, c[2] * k, s);
  const old = [1.0, 0.82, 0.6], young = [0.62, 0.76, 1.0], hii = [1.0, 0.42, 0.62], white = [0.95, 0.93, 1.0];
  const armAngle = (r, k) => o.phase + 2 * Math.PI * k / o.arms + Math.log(Math.max(r, o.r0) / o.r0) / Math.tan(o.pitch) * o.hand;
  // bulge and bar
  for (let i = 0; i < o.n * 0.16; i++) {
    const a = gauss(R) * o.radius * (o.bar || 0.05) * 0.5, b = gauss(R) * o.radius * 0.035, z = gauss(R) * o.radius * 0.03;
    const ca = Math.cos(o.barAngle || 0), sa = Math.sin(o.barAngle || 0);
    put(a * ca - b * sa, a * sa + b * ca, z, old, 0.62 + R() * 0.3, o.radius * 0.012); // toned down: the centre no longer burns out
  }
  for (let i = 0; i < o.n * 0.06; i++) { const r = Math.abs(gauss(R)) * o.radius * 0.06, t = R() * 2 * Math.PI, ph = Math.acos(2 * R() - 1); put(r * Math.sin(ph) * Math.cos(t), r * Math.sin(ph) * Math.sin(t), r * Math.cos(ph) * 0.7, old, 0.9, o.radius * 0.01); }
  // disk: old stars smoothly, young stars along the arms
  for (let i = 0; i < o.n * 0.62; i++) {
    const r = Math.min(o.radius * 1.1, -rd * Math.log(1 - R() * 0.995) + o.radius * 0.04);
    const onArm = R() < o.armFrac;
    let t;
    if (onArm) { const k = Math.floor(R() * o.arms); t = armAngle(r, k) + gauss(R) * (0.26 + 0.12 * (o.radius * 0.3 / (r + o.radius * 0.1))); }
    else t = R() * 2 * Math.PI;
    const z = gauss(R) * o.thick * (onArm ? 0.5 : 1) * (1 + r / o.radius);
    const c = onArm ? (R() < 0.6 ? young : white) : old;
    put(r * Math.cos(t), r * Math.sin(t), z, c, (onArm ? 0.8 : 0.55) * (0.6 + R() * 0.6), o.radius * (onArm ? 0.006 : 0.008));
    // dust lanes on the inner edge of the arms
    if (onArm && R() < 0.5 && r > o.radius * 0.06) { const td = t - 0.1 * o.hand; D.push(r * Math.cos(td), r * Math.sin(td), gauss(R) * o.thick * 0.25, 0, 0, 0, o.radius * 0.011); }
  }
  // diffuse light: big soft sprites that blend the unresolved stars into a smooth glow
  for (let i = 0; i < o.n * 0.03; i++) {
    const r = Math.min(o.radius, -rd * Math.log(1 - R() * 0.99) + o.radius * 0.02), arm = R() < o.armFrac * 0.8;
    const t = arm ? armAngle(r, Math.floor(R() * o.arms)) + gauss(R) * 0.22 : R() * 2 * Math.PI;
    const c = r < o.radius * 0.15 ? old : arm ? [0.8, 0.86, 1.0] : [1.0, 0.9, 0.78];
    put(r * Math.cos(t), r * Math.sin(t), gauss(R) * o.thick * 0.6, c, 0.11 * (r < o.radius * 0.12 ? 1.6 : 1), o.radius * (0.035 + 0.03 * R()));
  }
  // star-forming regions (pink nebulae) strung along the arms
  for (let i = 0; i < o.n * 0.02; i++) {
    const r = o.radius * (0.15 + 0.8 * R()), k = Math.floor(R() * o.arms), t = armAngle(r, k) + gauss(R) * 0.06;
    put(r * Math.cos(t), r * Math.sin(t), gauss(R) * o.thick * 0.3, R() < 0.7 ? hii : young, 1.1, o.radius * 0.012 * (0.5 + R()));
  }
  // halo and globular clusters
  for (let i = 0; i < (o.globulars || 0); i++) { const r = o.radius * 0.6 * Math.pow(R(), 0.6), t = R() * 2 * Math.PI, ph = Math.acos(2 * R() - 1); put(r * Math.sin(ph) * Math.cos(t), r * Math.sin(ph) * Math.sin(t), r * Math.cos(ph), old, 1.6, o.radius * 0.004); }
  return { stars: L, dust: D };
}
function blob(o) { // irregular and spheroidal dwarfs
  const R = rnd(o.seed), L = [];
  for (let i = 0; i < o.n; i++) {
    let x = gauss(R) * o.radius * 0.45, y = gauss(R) * o.radius * 0.45 * (o.flat || 1), z = gauss(R) * o.radius * 0.3 * (o.flat || 1);
    if (o.bar && i < o.n * 0.3) { x = gauss(R) * o.radius * 0.35; y = gauss(R) * o.radius * 0.07; z = gauss(R) * o.radius * 0.07; }
    const young = o.irregular && R() < 0.35, c = young ? (R() < 0.2 ? [1, 0.45, 0.65] : [0.65, 0.78, 1]) : [1, 0.84, 0.64];
    const k = (o.k || 0.7) * (0.5 + R() * 0.7);
    L.push(x, y, z, c[0] * k, c[1] * k, c[2] * k, o.radius * (young ? 0.02 : 0.014));
  }
  return { stars: L, dust: [] };
}

// ---------------------------------------------------------------- more galaxy shapes (local frame: disk in x-y, z = its axis)
const OLD = [1.0, 0.8, 0.58], YOUNG = [0.6, 0.75, 1.0], HII = [1.0, 0.4, 0.62], WHITE = [0.95, 0.93, 1.0];
function sphPoint(R, r) { const u = 2 * R() - 1, t = R() * 2 * Math.PI, s = Math.sqrt(1 - u * u); return [r * s * Math.cos(t), r * s * Math.sin(t), r * u]; }
// elliptical: de Vaucouleurs-like light profile, old reddish stars, globular clusters, a bright core
function elliptical(o) {
  const R = rnd(o.seed), L = [], D = [], q = o.q ?? 0.8, c = o.c ?? 0.7;
  const put = (x, y, z, col, k, s) => L.push(x, y, z, col[0] * k, col[1] * k, col[2] * k, s);
  for (let i = 0; i < o.n; i++) {
    const r = Math.min(o.radius * 1.3, o.radius * 0.035 * Math.pow(-Math.log(1 - R() * 0.9999), 2.4));
    const [x, y, z] = sphPoint(R, r);
    const tint = r < o.radius * 0.08 ? [1.0, 0.86, 0.66] : OLD;
    put(x, y * q, z * c, tint, (o.k || 0.75) * (0.55 + R() * 0.6), o.radius * 0.009);
  }
  for (let i = 0; i < o.n * 0.03; i++) { // unresolved glow
    const r = o.radius * 0.25 * Math.pow(R(), 1.6), [x, y, z] = sphPoint(R, r);
    put(x, y * q, z * c, [1.0, 0.88, 0.7], 0.1, o.radius * (0.05 + 0.06 * R()));
  }
  for (let i = 0; i < 40; i++) put(gauss(R) * o.radius * 0.004, gauss(R) * o.radius * 0.004, gauss(R) * o.radius * 0.004, [1, 0.93, 0.8], 2.2, o.radius * 0.006); // nucleus
  for (let i = 0; i < (o.globulars || 0); i++) { const [x, y, z] = sphPoint(R, o.radius * 1.4 * Math.pow(R(), 0.7)); put(x, y, z, OLD, 1.3, o.radius * 0.0025); }
  if (o.lane) { // dusty disk seen across the body (Centaurus A): dark lane plus pink star-forming knots, slightly warped
    for (let i = 0; i < o.n * 0.25; i++) {
      const r = o.radius * (0.05 + 0.35 * Math.sqrt(R())), t = R() * 2 * Math.PI, warp = 0.12 * r * Math.sin(t * 2);
      D.push(r * Math.cos(t), r * Math.sin(t), gauss(R) * o.radius * 0.012 + warp, 0, 0, 0, o.radius * 0.016);
      if (R() < 0.2) put(r * Math.cos(t), r * Math.sin(t), warp + gauss(R) * o.radius * 0.01, R() < 0.6 ? HII : YOUNG, 1.2, o.radius * 0.006);
    }
  }
  if (o.jet) jets(L, R, o.jet);
  if (o.cluster) clusterAround(L, R, o.cluster);
  return { stars: L, dust: D };
}
// relativistic jets along ±z (one-sided if o.one), knots, and radio lobes at the ends
function jets(L, R, o) {
  const col = o.col || [0.75, 0.85, 1.0];
  for (const s of o.one ? [1] : [1, -1]) {
    for (let i = 0; i < o.n; i++) {
      const f = Math.pow(R(), 0.8), z = s * o.len * f, w = o.len * (0.008 + 0.03 * f) * (o.open || 1);
      const knot = 0.7 + 0.6 * Math.max(0, Math.sin(f * 37 + s));
      L.push(gauss(R) * w, gauss(R) * w, z, col[0] * knot, col[1] * knot, col[2] * knot, o.len * 0.006 * Math.sqrt(o.fine || 1));
    }
    if (o.lobes) for (let i = 0; i < o.n * 0.6; i++) {
      const c = s * o.len * 1.05, r = o.len * 0.28 * Math.cbrt(R()), [x, y, z] = sphPoint(R, r);
      L.push(x, y, c + z * 0.8, 0.35, 0.45, 0.9, o.len * 0.03 * (o.fine || 1));
    }
  }
}
// a galaxy cluster around a giant central galaxy: member galaxies and hot intracluster gas
function clusterAround(L, R, o) {
  for (let g = 0; g < o.members; g++) {
    const [cx, cy, cz] = sphPoint(R, o.conc ? o.radius * Math.min(1, 0.12 * Math.pow(-Math.log(1 - R() * 0.995), 1.6)) : o.radius * Math.pow(R(), 0.7)), sz = o.galR * (0.3 + R() * R() * 1.4), ell = R() < (o.conc ? 0.8 : 0.7);
    const nx = gauss(R), ny = gauss(R), nz = gauss(R), ln = Math.hypot(nx, ny, nz) || 1;
    for (let i = 0; i < o.per; i++) {
      let x, y, z;
      if (ell) { const r = sz * 0.25 * Math.pow(-Math.log(1 - R() * 0.999), 1.5); [x, y, z] = sphPoint(R, r); }
      else { const r = sz * 0.3 * -Math.log(1 - R() * 0.99), t = R() * 2 * Math.PI; const a = [r * Math.cos(t), r * Math.sin(t), gauss(R) * sz * 0.02]; // tilted disk
        const k = (nz / ln); x = a[0]; y = a[1] * k + a[2] * (ny / ln); z = a[2] * k - a[1] * (ny / ln); }
      const col = ell ? OLD : (R() < 0.5 ? YOUNG : WHITE);
      L.push(cx + x, cy + y, cz + z, col[0] * 0.7, col[1] * 0.7, col[2] * 0.7, sz * 0.03);
    }
    if (o.glow) { const c = ell ? OLD : WHITE; L.push(cx, cy, cz, c[0] * 1.3, c[1] * 1.3, c[2] * 1.3, sz * 0.5); } // the whole galaxy as one soft dot from afar (fades out up close)
  }
  for (let i = 0; i < o.gas; i++) { // X-ray hot gas, drawn as a faint violet haze concentrated to the centre
    const [x, y, z] = sphPoint(R, o.radius * 0.6 * Math.pow(R(), 1.3));
    L.push(x, y, z, 0.012, 0.009, 0.022, o.radius * 0.05);
  }
  if (o.filaments) for (let f = 0; f < 14; f++) { // Phoenix: cold gas filaments forming stars around the core
    let p = [0, 0, 0]; const dir = sphPoint(R, 1);
    for (let i = 0; i < 160; i++) { p = p.map((v, k) => v + (dir[k] + gauss(R) * 0.3) * o.filaments / 160); L.push(p[0], p[1], p[2], R() < 0.6 ? 1 : 0.6, R() < 0.6 ? 0.45 : 0.75, R() < 0.6 ? 0.7 : 1, o.filaments * 0.012); }
  }
}
// a ring galaxy (the Cartwheel): an expanding outer ring of young stars after a head-on collision, spokes and an inner ring
function ringGalaxy(o) {
  const R = rnd(o.seed), L = [], D = [];
  const put = (x, y, z, c, k, s) => L.push(x, y, z, c[0] * k, c[1] * k, c[2] * k, s);
  for (let i = 0; i < o.n * 0.45; i++) { const t = R() * 2 * Math.PI, r = o.radius * (o.ring ?? 0.92) * (1 + gauss(R) * 0.035) * (1 + 0.08 * Math.sin(t * 3)); put(r * Math.cos(t), r * Math.sin(t), gauss(R) * o.radius * 0.01, R() < 0.35 ? HII : YOUNG, 0.95, o.radius * 0.006); }
  for (let i = 0; i < o.n * 0.06; i++) { const t = R() * 2 * Math.PI, r = o.radius * (o.ring ?? 0.92); put(r * Math.cos(t), r * Math.sin(t), 0, HII, 1.4, o.radius * 0.012); } // giant HII knots
  if (o.inner) for (let i = 0; i < o.n * 0.15; i++) { const t = R() * 2 * Math.PI, r = o.radius * o.inner * (1 + gauss(R) * 0.06); put(r * Math.cos(t), r * Math.sin(t), gauss(R) * o.radius * 0.01, OLD, 0.9, o.radius * 0.007); }
  if (o.spokes) for (let k = 0; k < o.spokes; k++) { const t0 = k * 2 * Math.PI / o.spokes + R() * 0.2; for (let i = 0; i < o.n * 0.02; i++) { const r = o.radius * (o.inner + (0.85 - o.inner) * R()), t = t0 + 0.15 * (r / o.radius) + gauss(R) * 0.03; put(r * Math.cos(t), r * Math.sin(t), 0, WHITE, 0.6, o.radius * 0.006); } }
  for (let i = 0; i < o.n * (o.core ?? 0.15); i++) { const r = o.radius * (o.coreR ?? 0.08) * Math.pow(-Math.log(1 - R() * 0.999), 1.6), [x, y, z] = sphPoint(R, r); put(x, y, z * 0.8, [1, 0.85, 0.62], 1.0, o.radius * 0.007); }
  for (let i = 0; i < o.n * 0.04; i++) { const t = R() * 2 * Math.PI, r = o.radius * (0.2 + 0.7 * R()); put(r * Math.cos(t), r * Math.sin(t), gauss(R) * o.radius * 0.02, [0.7, 0.75, 0.9], 0.1, o.radius * 0.05); }
  return { stars: L, dust: D };
}
// two colliding spirals with long tidal tails (the Antennae)
function mergerPair(o) {
  const R = rnd(o.seed), L = [], D = [];
  const put = (x, y, z, c, k, s) => L.push(x, y, z, c[0] * k, c[1] * k, c[2] * k, s);
  const nuclei = [[-o.radius * 0.12, 0.02 * o.radius, 0, 1], [o.radius * 0.1, -0.05 * o.radius, o.radius * 0.03, -1]];
  for (const [nx, ny, nz, s] of nuclei) {
    const disk = spiral({ seed: o.seed + (s > 0 ? 1 : 2), n: o.n * 0.3, radius: o.radius * 0.22, arms: 2, pitch: 0.4, r0: o.radius * 0.02, phase: s, hand: s, armFrac: 0.6, thick: o.radius * 0.006, bar: 0.05 });
    for (let i = 0; i < disk.stars.length; i += 7) L.push(disk.stars[i] + nx, disk.stars[i + 1] * 0.8 + ny, disk.stars[i + 2] + nz, disk.stars[i + 3], disk.stars[i + 4], disk.stars[i + 5], disk.stars[i + 6]);
    for (let i = 0; i < disk.dust.length; i += 7) D.push(disk.dust[i] + nx, disk.dust[i + 1] * 0.8 + ny, disk.dust[i + 2] + nz, 0, 0, 0, disk.dust[i + 6]);
    for (let i = 0; i < o.n * 0.18; i++) { // tidal tail: a long curved arc flung out of each disk
      const f = Math.pow(R(), 0.7), a = s * (0.6 + 2.4 * f), r = o.radius * (0.15 + 0.85 * f);
      put(nx + s * r * Math.cos(a) * 0.9 + gauss(R) * o.radius * 0.02 * (1 + f), ny + r * Math.sin(a) * 0.6 * s + gauss(R) * o.radius * 0.02, nz + gauss(R) * o.radius * 0.03 * f, f < 0.3 ? YOUNG : WHITE, 0.55 * (1 - 0.6 * f), o.radius * 0.005);
    }
  }
  for (let i = 0; i < o.n * 0.05; i++) put(gauss(R) * o.radius * 0.08, gauss(R) * o.radius * 0.05, gauss(R) * o.radius * 0.02, HII, 1.4, o.radius * 0.006); // starburst between the nuclei
  return { stars: L, dust: D };
}
// a spiral with an outer companion and a bridge of stars (M51 and NGC 5195)
function withCompanion(o) {
  const g = spiral(o), R = rnd(o.seed + 9), L = g.stars;
  const cx = o.radius * 1.05, cy = o.radius * 0.25, cz = -o.radius * 0.15;
  for (let i = 0; i < o.n * 0.12; i++) { const r = o.radius * 0.07 * Math.pow(-Math.log(1 - R() * 0.999), 1.6), [x, y, z] = sphPoint(R, r); L.push(cx + x, cy + y * 0.8, cz + z * 0.7, 1, 0.82, 0.6, o.radius * 0.007); }
  for (let i = 0; i < o.n * 0.04; i++) { const f = R(), t = o.phase + f * 1.1; const r = o.radius * (0.75 + 0.3 * f); L.push(r * Math.cos(t) * (1 - f) + cx * f, r * Math.sin(t) * (1 - f) + cy * f, cz * f + gauss(R) * o.radius * 0.02, 0.8, 0.8, 0.9, o.radius * 0.006); }
  return g;
}
// a big bulge and a sharp dust ring seen nearly edge-on (Sombrero)
function sombrero(o) {
  const disk = spiral({ ...o, n: o.n * 0.5, armFrac: 0.25, bar: 0.02 });
  const bul = elliptical({ seed: o.seed + 3, n: o.n * 0.6, radius: o.radius * 1.6, q: 0.85, c: 0.62, k: 1.1, globulars: 1200 });
  const R = rnd(o.seed + 5), D = disk.dust;
  for (let i = 0; i < o.n * 0.35; i++) { const t = R() * 2 * Math.PI, r = o.radius * (0.62 + 0.16 * R()); D.push(r * Math.cos(t), r * Math.sin(t), gauss(R) * o.radius * 0.012, 0, 0, 0, o.radius * 0.016); }
  for (let i = 0; i < o.n * 0.08; i++) { const t = R() * 2 * Math.PI, r = o.radius * (0.8 + 0.1 * R()); disk.stars.push(r * Math.cos(t), r * Math.sin(t), gauss(R) * o.radius * 0.008, 0.9, 0.85, 0.8, o.radius * 0.006); }
  return { stars: disk.stars.concat(bul.stars), dust: D };
}
// an edge-on starburst (M82): a disk plus red hydrogen filaments blown out along the axis
function starburst(o) {
  const g = spiral(o), R = rnd(o.seed + 4);
  for (let i = 0; i < o.n * 0.12; i++) { const s = R() < 0.5 ? 1 : -1, h = o.radius * 0.9 * Math.pow(R(), 0.8), w = h * 0.45 * R(); const t = R() * 2 * Math.PI; g.stars.push(w * Math.cos(t), w * Math.sin(t) * 0.6, s * h, 1.0, 0.25, 0.35, o.radius * 0.01); }
  for (let i = 0; i < o.n * 0.05; i++) g.stars.push(gauss(R) * o.radius * 0.08, gauss(R) * o.radius * 0.03, gauss(R) * o.radius * 0.02, 1, 0.7, 0.85, o.radius * 0.008);
  return g;
}
// a quasar: an enormous point of light at the centre of a host galaxy, jets, and for TON 618 a giant glowing gas halo
function quasar(o) {
  const g = elliptical({ seed: o.seed, n: o.n * 0.5, radius: o.radius, q: 0.8, c: 0.75, k: 0.55 });
  const R = rnd(o.seed + 7), L = g.stars;
  for (let i = 0; i < 400; i++) { const k = 3 + 4 * R(); L.push(gauss(R) * o.radius * 0.002, gauss(R) * o.radius * 0.002, gauss(R) * o.radius * 0.002, 0.8 * k, 0.9 * k, k, o.radius * 0.01); }
  for (let i = 0; i < 60; i++) L.push(0, 0, 0, 1.2, 1.25, 1.4, o.radius * (0.05 + 0.25 * R())); // glare
  if (o.jet) jets(L, R, o.jet);
  if (o.nebula) for (let i = 0; i < o.n * 0.5; i++) { // Lyman-alpha nebula (ultraviolet light shown in violet-blue)
    const [x, y, z] = sphPoint(R, o.nebula * Math.pow(R(), 0.8) * (0.7 + 0.3 * Math.sin(i))); L.push(x + gauss(R) * o.nebula * 0.1, y, z, 0.2, 0.17, 0.5, o.nebula * 0.03);
  }
  return g;
}
// ---------------------------------------------------------------- nebulae inside the Milky Way (sizes in light years)
function nebula(o) {
  const R = rnd(o.seed), L = [], D = [];
  const put = (x, y, z, c, k, s) => L.push(x, y, z, c[0] * k, c[1] * k, c[2] * k, s);
  const S = o.radius;
  if (o.type === 'cat') { // Cat's Eye: nested ellipsoidal shells, a central bubble, opposed jets and knots, rings of an old halo
    for (let i = 0; i < o.n * 0.35; i++) { const [x, y, z] = sphPoint(R, S * 0.12 * (0.9 + 0.1 * R())); put(x * 0.7, y * 1.3, z * 0.7, [0.35, 1.0, 0.75], 0.5, S * 0.006); }
    for (let i = 0; i < o.n * 0.25; i++) { const a = R() * Math.PI, [x, y, z] = sphPoint(R, S * 0.2); const c = Math.cos(a), s2 = Math.sin(a); put(x * 0.55 * c - y * 1.4 * s2, x * 0.55 * s2 + y * 1.4 * c, z * 0.55, [0.45, 0.95, 0.85], 0.35, S * 0.006); }
    for (const s of [1, -1]) for (let i = 0; i < o.n * 0.06; i++) { const f = 0.2 + 0.15 * R(); put(s * S * f * 0.5 + gauss(R) * S * 0.01, s * S * f + gauss(R) * S * 0.01, gauss(R) * S * 0.01, [1.0, 0.35, 0.3], 1.1, S * 0.006); }
    for (let k = 1; k <= 9; k++) for (let i = 0; i < o.n * 0.03; i++) { const [x, y, z] = sphPoint(R, S * (0.3 + k * 0.075)); put(x, y, z, [0.9, 0.35, 0.3], 0.12, S * 0.01); }
    for (let i = 0; i < o.n * 0.05; i++) { const [x, y, z] = sphPoint(R, S * (0.35 + 0.6 * R())); put(x, y, z, [0.8, 0.3, 0.3], 0.08, S * 0.04); }
    put(0, 0, 0, [0.85, 0.9, 1], 6, S * 0.01);
  } else if (o.type === 'ring' || o.type === 'helix') { // a thick torus seen nearly pole-on: blue-green inside, red outside
    const helix = o.type === 'helix';
    for (let i = 0; i < o.n; i++) {
      const t = R() * 2 * Math.PI, f = R(), r = S * (0.45 + 0.5 * f), h = gauss(R) * S * 0.25 * (1 - f * 0.5);
      const col = f < 0.35 ? [0.3, 0.8, 1.0] : f < 0.6 ? [0.5, 1.0, 0.6] : [1.0, 0.3, 0.32];
      put(r * Math.cos(t), r * Math.sin(t) * (helix ? 1 : 0.85), h, col, f < 0.35 ? 0.25 : 0.4, S * 0.012);
      if (helix && f > 0.5 && R() < 0.15) put(r * Math.cos(t) * 0.97, r * Math.sin(t) * 0.97, h, [1, 0.75, 0.5], 1.2, S * 0.004); // cometary knots
    }
    if (helix) for (let i = 0; i < o.n * 0.4; i++) { const t = R() * 2 * Math.PI, r = S * (0.8 + 0.35 * R()); put(r * Math.cos(t + 0.4), r * Math.sin(t + 0.4) * 0.8, S * 0.3 + gauss(R) * S * 0.1, [1, 0.35, 0.35], 0.25, S * 0.012); }
    for (let i = 0; i < o.n * 0.2; i++) { const [x, y, z] = sphPoint(R, S * 0.45 * R()); put(x, y, z, [0.35, 0.6, 1.0], 0.12, S * 0.02); }
    put(0, 0, 0, [0.85, 0.9, 1], 5, S * 0.008);
  } else if (o.type === 'crab') { // supernova remnant: a web of red-orange filaments around a blue synchrotron glow, the pulsar at the centre
    for (let f = 0; f < 90; f++) {
      let p = sphPoint(R, S * 0.3); const d = sphPoint(R, 1);
      for (let i = 0; i < o.n / 180; i++) { p = p.map((v, k) => v + (d[k] + gauss(R) * 0.6) * S * 0.012); const r = Math.hypot(...p); if (r > S) break; put(p[0] * 1.3, p[1], p[2] * 0.9, R() < 0.6 ? [1.0, 0.45, 0.25] : [1.0, 0.8, 0.4], 0.9, S * 0.008); }
    }
    for (let i = 0; i < o.n * 0.5; i++) { const [x, y, z] = sphPoint(R, S * 0.75 * Math.pow(R(), 0.6)); put(x * 1.3, y, z * 0.9, [0.4, 0.55, 1.0], 0.12, S * 0.025); }
  } else if (o.type === 'snr' || o.type === 'snrYoung') { // supernova remnant shell: thin wavy filaments on a sphere (Veil, Vela), or a young clumpy shell (Cas A)
    const young = o.type === 'snrYoung';
    for (let f = 0; f < (young ? 140 : 70); f++) {
      const a0 = R() * 6.28, b0 = Math.acos(2 * R() - 1), da = (R() - 0.5) * 0.06, db = (R() - 0.5) * 0.06, col = young ? (R() < 0.5 ? [0.4, 1, 0.6] : [1, 0.5, 0.35]) : (R() < 0.5 ? [0.35, 0.85, 1] : [1, 0.38, 0.4]);
      let a = a0, b = b0;
      for (let i = 0; i < o.n / (young ? 200 : 100); i++) {
        a += da + gauss(R) * 0.01; b += db + gauss(R) * 0.01;
        const r = S * (young ? 0.75 + 0.25 * R() : 0.93 + 0.07 * Math.sin(i * 0.2 + f)), sb = Math.sin(b);
        put(r * sb * Math.cos(a), r * sb * Math.sin(a), r * Math.cos(b), col, young ? 0.7 : 0.55, S * (young ? 0.01 : 0.006));
      }
    }
    for (let i = 0; i < o.n * 0.2; i++) { const [x, y, z] = sphPoint(R, S * (young ? 0.95 : 0.9) * Math.cbrt(R())); put(x, y, z, young ? [0.45, 0.6, 1] : [0.5, 0.35, 0.6], 0.05, S * 0.05); }
    put(0, 0, 0, [0.8, 0.9, 1], 4, S * 0.004); // the neutron star / pulsar
  } else if (o.type === 'bipolar') { // two lobes from a dusty waist (Butterfly, Boomerang)
    for (let i = 0; i < o.n; i++) {
      const s2 = R() < 0.5 ? 1 : -1, f = Math.pow(R(), 0.7), h = s2 * S * f, w = S * 0.45 * Math.sin(Math.PI * Math.min(f * 1.05, 1)) * (0.7 + 0.3 * R()), t = R() * 6.28;
      const edge = R() < 0.6; const rr = edge ? w : w * R();
      put(rr * Math.cos(t), h, rr * Math.sin(t) * 0.8, f < 0.3 ? [1, 0.85, 0.6] : R() < 0.5 ? [1, 0.4, 0.35] : [0.5, 0.75, 1], edge ? 0.45 : 0.2, S * 0.012);
    }
    for (let i = 0; i < o.n * 0.25; i++) { const t = R() * 6.28, r = S * (0.05 + 0.12 * R()); D.push(r * Math.cos(t), gauss(R) * S * 0.02, r * Math.sin(t), 0, 0, 0, S * 0.03); }
    put(0, 0, 0, [0.85, 0.9, 1], 5, S * 0.008);
  } else if (o.type === 'bubble' || o.type === 'rosette') { // a shell blown by stellar winds: a bubble with its star off-centre, or a thick ring with a hollow middle and a cluster
    const ros = o.type === 'rosette';
    for (let i = 0; i < o.n * 0.8; i++) {
      const [x, y, z] = sphPoint(R, S * (ros ? 0.45 + 0.55 * Math.sqrt(R()) : 0.9 + 0.1 * R()));
      put(x, y, z * (ros ? 0.6 : 1), ros ? (R() < 0.8 ? [1, 0.32, 0.4] : [1, 0.6, 0.45]) : (R() < 0.5 ? [0.45, 0.7, 1] : [1, 0.45, 0.45]), ros ? 0.3 : 0.35, S * (ros ? 0.03 : 0.012));
    }
    if (ros) { for (let i = 0; i < o.n * 0.3; i++) { const [x, y, z] = sphPoint(R, S * (0.6 + 0.4 * R())); D.push(x, y, z * 0.6, 0, 0, 0, S * 0.03); } for (let i = 0; i < 300; i++) { const [x, y, z] = sphPoint(R, S * 0.15 * R()); put(x, y, z, [0.8, 0.88, 1], 2, S * 0.003); } }
    else put(S * 0.25, S * 0.1, 0, [0.85, 0.9, 1], 6, S * 0.01);
  } else if (o.type === 'dark') { // a dark cloud in front of glowing hydrogen (Horsehead)
    for (let i = 0; i < o.n * 0.75; i++) { const x = (R() - 0.5) * S * 4, y = (R() - 0.2) * S * 3, z = -S * 0.6 + gauss(R) * S * 0.2; put(x, y, z, R() < 0.85 ? [1, 0.32, 0.4] : [1, 0.55, 0.5], 0.22, S * 0.025); }
    const head = (x, y, w, h, n) => { for (let i = 0; i < n; i++) D.push(x + gauss(R) * w, y + gauss(R) * h, gauss(R) * S * 0.08, 0, 0, 0, S * 0.08); };
    head(0, -S * 0.6, S * 2, S * 0.25, o.n * 0.2); // the dark ridge below
    head(0, -S * 0.1, S * 0.18, S * 0.45, o.n * 0.08); // neck
    head(S * 0.12, S * 0.35, S * 0.16, S * 0.22, o.n * 0.06); // head
    head(-S * 0.08, S * 0.5, S * 0.12, S * 0.1, o.n * 0.03); // ears and mane
    head(S * 0.32, S * 0.28, S * 0.12, S * 0.08, o.n * 0.03); // snout
    for (let i = 0; i < 20; i++) put((R() - 0.5) * S * 3, (R() - 0.5) * S * 2, S * 0.3, [0.85, 0.9, 1], 3, S * 0.006);
  } else if (o.type === 'trifid') { // red emission split by three dark lanes, blue reflection nebula beside it
    for (let i = 0; i < o.n * 0.6; i++) { const [x, y, z] = sphPoint(R, S * 0.7 * Math.sqrt(R())); const a = Math.atan2(y, x); const lane = Math.min(...[0.3, 2.4, 4.4].map((l) => Math.abs(((a - l + 9.42) % 6.28) - 3.14))); if (lane < 0.12 && R() < 0.9) continue; put(x, y, z * 0.5, [1, 0.32, 0.42], 0.35, S * 0.03); }
    for (let i = 0; i < o.n * 0.3; i++) { const [x, y, z] = sphPoint(R, S * 0.6 * Math.sqrt(R())); put(x, y + S * 0.95, z * 0.5, [0.45, 0.6, 1], 0.25, S * 0.03); }
    for (let i = 0; i < o.n * 0.15; i++) { const t = [0.3, 2.4, 4.4][i % 3], r = S * 0.7 * R(); D.push(r * Math.cos(t), r * Math.sin(t), S * 0.05, 0, 0, 0, S * 0.04); }
    put(0, 0, 0, [0.85, 0.9, 1], 5, S * 0.006);
  } else { // emission nebula (Orion, Eagle): glowing hydrogen, a young cluster, dark dust and pillars
    const puffs = Array.from({ length: 40 }, () => { const [x, y, z] = sphPoint(R, S * 0.75 * Math.pow(R(), 0.6)); return [x, y, z * 0.5, S * (0.08 + 0.2 * R())]; });
    for (let i = 0; i < o.n * 0.7; i++) {
      const pf = puffs[Math.floor(R() * puffs.length)], x = pf[0] + gauss(R) * pf[3], y = pf[1] + gauss(R) * pf[3], z = (pf[2] + gauss(R) * pf[3]) * 2, r = Math.hypot(x, y, z * 0.5), core = r < S * 0.25;
      const col = core && o.type === 'orion' ? [0.5, 1.0, 0.8] : R() < 0.75 ? [1.0, 0.32, 0.42] : [0.6, 0.6, 1.0];
      put(x, y, z * 0.5, col, core ? 0.5 : 0.25, S * (0.02 + 0.03 * R()));
    }
    for (let i = 0; i < o.n * 0.08; i++) { const [x, y, z] = sphPoint(R, S * 0.15 * Math.pow(R(), 1.5)); put(x, y, z, [0.8, 0.88, 1.0], 1.5 + 2 * R(), S * 0.003); } // the young cluster
    for (let i = 0; i < o.n * 0.4; i++) { const [x, y, z] = sphPoint(R, S * (0.4 + 0.6 * R())); D.push(x * 1.1, y, z * 0.5 + S * 0.15, 0, 0, 0, S * 0.04); }
    if (o.type === 'eagle') for (const [px, h, w] of [[-0.12, 0.42, 0.05], [0.0, 0.3, 0.04], [0.1, 0.22, 0.035]]) for (let i = 0; i < o.n * 0.06; i++) { // Pillars of Creation
      const f = R(), x = S * px + gauss(R) * S * w * (1 - 0.4 * f), y = -S * 0.35 + S * h * f;
      D.push(x, y, S * 0.05, 0, 0, 0, S * w * 0.5); if (R() < 0.3) put(x + S * w * 0.4, y, S * 0.06, [1.0, 0.6, 0.45], 0.6, S * 0.006);
    }
  }
  return { stars: L, dust: D };
}

// a supercluster: rich clusters as knots along an elongated body, filaments of galaxies between them, field galaxies
// around; o.sheet flattens it into a wall, o.void makes a nearly empty bubble with galaxies on its walls
function supercluster(o) {
  const R = rnd(o.seed), L = [], [ax, ay, az] = o.axes || [1, 0.6, 0.45], S = o.radius;
  const put = (x, y, z, c, k, sz) => L.push(x, y, z, c[0] * k, c[1] * k, c[2] * k, sz);
  const warm = [1, 0.84, 0.66], cool = [0.72, 0.8, 1];
  if (o.void) {
    for (let i = 0; i < o.n; i++) { const r = S * (0.92 + 0.16 * Math.abs(gauss(R))), [x, y, z] = sphPoint(R, r); put(x * ax, y * ay, z * az, R() < 0.6 ? warm : cool, 0.7, S * 0.006); }
    for (let i = 0; i < 60; i++) { const [x, y, z] = sphPoint(R, S * 0.85 * Math.cbrt(R())); put(x * ax, y * ay, z * az, cool, 1.2, S * 0.01); } // the ~60 lonely galaxies inside
    return { stars: L, dust: [] };
  }
  if (o.qso) { // a large quasar group: a few dozen brilliant quasars, each in a faint host, and nothing else visible
    for (let i = 0; i < o.qso; i++) {
      const x = gauss(R) * 0.5 * S * ax, y = gauss(R) * 0.5 * S * ay, z = gauss(R) * 0.5 * S * az;
      for (let k = 0; k < 30; k++) put(x + gauss(R) * S * 0.002, y + gauss(R) * S * 0.002, z + gauss(R) * S * 0.002, [0.75, 0.82, 1], 3, S * 0.0015);
      for (let k = 0; k < 120; k++) put(x + gauss(R) * S * 0.01, y + gauss(R) * S * 0.01, z + gauss(R) * S * 0.01, [0.8, 0.7, 1], 0.25, S * 0.002);
    }
    return { stars: L, dust: [] };
  }
  if (o.ring) { // a ring or shell of galaxies (Big Ring, Ho'oleilana): clumps of clusters along a circle, thin scatter
    const nk = 40;
    for (let k = 0; k < nk; k++) {
      const t = k / nk * 2 * Math.PI + gauss(R) * 0.03, rr = S * (1 + gauss(R) * 0.04), cx = rr * Math.cos(t) * ax, cy = rr * Math.sin(t) * ay, cz = gauss(R) * S * 0.05 * az * 4, w = 0.3 + Math.pow(R(), 2) * 1.5, sg = S * 0.02 * w;
      for (let i = 0; i < o.n / nk * 0.5 * w; i++) put(cx + gauss(R) * sg, cy + gauss(R) * sg, cz + gauss(R) * sg, R() < 0.7 ? warm : cool, 0.9, S * 0.003);
      put(cx, cy, cz, [1, 0.9, 0.75], 2, S * 0.008);
    }
    for (let i = 0; i < o.n * 0.5; i++) { const t = R() * 2 * Math.PI, rr = S * (1 + gauss(R) * 0.05); put(rr * Math.cos(t) * ax, rr * Math.sin(t) * ay, gauss(R) * S * 0.03, R() < 0.5 ? warm : cool, 0.5, S * 0.003); }
    for (let i = 0; i < o.n * 0.1; i++) { const [x, y, z] = sphPoint(R, S * 1.4 * Math.cbrt(R())); put(x, y, z * 0.6, cool, 0.25, S * 0.003); }
    return { stars: L, dust: [] };
  }
  const nodes = [];
  if (o.path) { // nodes along a given winding path (already in the show's own frame)
    const P = o.path, segs = P.length - 1;
    for (let k = 0; k < o.nodes; k++) {
      const u = k / (o.nodes - 1) * segs, i = Math.min(segs - 1, Math.floor(u)), t = u - i, a = P[i], b = P[i + 1];
      nodes.push([a[0] + (b[0] - a[0]) * t + gauss(R) * S * 0.03, a[1] + (b[1] - a[1]) * t + gauss(R) * S * 0.03, a[2] + (b[2] - a[2]) * t + gauss(R) * S * 0.03, 0.4 + Math.pow(R(), 2.5) * 1.8]);
    }
    o = { ...o, nodes: 0 };
  }
  for (let k = 0; k < o.nodes; k++) {
    let x = gauss(R) * 0.45, y = gauss(R) * 0.45, z = gauss(R) * 0.45;
    if (o.chain) { x = (k / (o.nodes - 1) - 0.5) * 1.9 + gauss(R) * 0.05; y = Math.sin(x * 2.2 + 0.5) * 0.25 + gauss(R) * 0.06; z = gauss(R) * 0.08; }
    nodes.push([x * S * ax, y * S * ay, z * S * az * (o.sheet ? 0.25 : 1), 0.3 + Math.pow(R(), 2.5) * 2]);
  }
  for (const [x, y, z, w] of nodes) { // a cluster: a dense swarm of mostly red ellipticals, a bright central galaxy and hot gas
    const sg = S * 0.025 * (0.6 + w);
    for (let i = 0; i < 700 * w * (o.n / 40000); i++) put(x + gauss(R) * sg, y + gauss(R) * sg, z + gauss(R) * sg, R() < 0.75 ? warm : cool, 0.85, S * 0.0035);
    put(x, y, z, [1, 0.9, 0.75], 2.5, S * 0.01);
    for (let i = 0; i < 30; i++) put(x + gauss(R) * sg * 0.6, y + gauss(R) * sg * 0.6, z + gauss(R) * sg * 0.6, [0.55, 0.45, 0.9], 0.05, sg * 0.8);
  }
  for (let i = 0; i < nodes.length; i++) { // filaments to the two nearest knots
    const a = nodes[i], near = nodes.map((b, j) => [Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), j]).filter((q) => q[1] !== i).sort((p, q) => p[0] - q[0]).slice(0, 2);
    for (const [d, j] of near) {
      const b = nodes[j], m = Math.round(d / S * 2500 * (o.n / 40000)), bend = [gauss(R), gauss(R), gauss(R)].map((v) => v * d * 0.1);
      for (let k = 0; k < m; k++) { const t = R(), q = 4 * t * (1 - t), w = S * 0.012; put(a[0] + (b[0] - a[0]) * t + bend[0] * q + gauss(R) * w, a[1] + (b[1] - a[1]) * t + bend[1] * q + gauss(R) * w, a[2] + (b[2] - a[2]) * t + bend[2] * q + gauss(R) * w, R() < 0.5 ? warm : cool, 0.55, S * 0.0035); }
    }
  }
  for (let i = 0; i < o.n * 0.15; i++) { const [x, y, z] = sphPoint(R, S * Math.cbrt(R())); put(x * ax, y * ay, z * az * (o.sheet ? 0.3 : 1), cool, 0.3, S * 0.003); }
  return { stars: L, dust: [] };
}
// the youngest galaxies we can see: small, clumpy, blue, a few hundred to a few thousand light years across
function earlyGalaxy(o) {
  const R = rnd(o.seed), L = [], S = o.radius;
  const put = (x, y, z, c, k, sz) => L.push(x, y, z, c[0] * k, c[1] * k, c[2] * k, sz);
  const clumps = Array.from({ length: o.clumps || 4 }, (_, k) => [...sphPoint(R, k ? S * 0.5 * Math.sqrt(R()) : 0), k ? 0.12 + 0.15 * R() : 0.25]);
  for (let i = 0; i < o.n; i++) { const c = clumps[i % clumps.length], r = S * c[3]; put(c[0] + gauss(R) * r, c[1] + gauss(R) * r, c[2] + gauss(R) * r * 0.7, R() < 0.25 ? HII : R() < 0.7 ? YOUNG : WHITE, 0.9, S * 0.012); }
  for (let i = 0; i < o.n * 0.04; i++) { const [x, y, z] = sphPoint(R, S * 0.4 * Math.pow(R(), 1.5)); put(x, y, z, [0.7, 0.8, 1], 0.12, S * 0.12); }
  if (o.core) for (let i = 0; i < 80; i++) put(gauss(R) * S * 0.01, gauss(R) * S * 0.01, gauss(R) * S * 0.01, [0.9, 0.95, 1], 4, S * 0.02); // an active black hole
  if (o.star) for (let i = 0; i < 30; i++) put(S * 0.35 + gauss(R) * S * 0.002, S * 0.1, 0, [0.85, 0.9, 1], 6, S * 0.006); // Earendel: one huge star seen through a lens
  return { stars: L, dust: [] };
}

// a star cluster: open (young blue, with a reflection haze for the Pleiades), old open, double, globular (King-like
// profile: red giants, blue stragglers) or a young super star cluster (dense, with red supergiants)
function starCluster(o) {
  const R = rnd(o.seed), L = [], S = o.radius;
  const put = (x, y, z, c, k, s) => L.push(x, y, z, c[0] * k, c[1] * k, c[2] * k, s);
  const blue = [0.7, 0.8, 1], wh = [1, 0.97, 0.92], yel = [1, 0.86, 0.6], red = [1, 0.6, 0.35];
  if (o.type === 'globular') {
    for (let i = 0; i < o.n; i++) {
      const u = Math.max(R(), 1e-4), r = Math.min(S, S * 0.04 / Math.sqrt(Math.pow(u, -2 / 3) - 1 + 1e-3)), [x, y, z] = sphPoint(R, r);
      const q = R(), c = q < 0.015 ? red : q < 0.03 ? blue : q < 0.5 ? yel : wh;
      put(x, y, z, c, q < 0.03 ? 2.2 : 0.45 + 0.4 * R(), S * 0.0025);
    }
    for (let i = 0; i < o.n * 0.02; i++) { const [x, y, z] = sphPoint(R, S * 0.05 * Math.pow(R(), 1.5)); put(x, y, z, [1, 0.9, 0.75], 0.25, S * 0.03); } // unresolved core glow
  } else if (o.type === 'ssc') {
    for (let i = 0; i < o.n; i++) { const [x, y, z] = sphPoint(R, S * 0.35 * Math.pow(-Math.log(1 - R() * 0.99), 1.3)); const q = R(); put(x, y, z, q < 0.04 ? red : q < 0.07 ? yel : blue, q < 0.07 ? 2.5 : 0.6 + 0.6 * R(), S * 0.004); }
    for (let i = 0; i < o.n * 0.15; i++) { const [x, y, z] = sphPoint(R, S * (0.8 + 2 * R())); put(x, y, z, [1, 0.35, 0.45], 0.08, S * 0.12); } // the gas it blew away
  } else {
    const cores = o.type === 'double' ? [[-S * 0.35, 0, 0], [S * 0.35, 0, 0]] : [[0, 0, 0]];
    for (const c0 of cores) {
      for (let i = 0; i < o.n / cores.length; i++) {
        const [x, y, z] = sphPoint(R, S * (cores.length > 1 ? 0.35 : 1) * Math.pow(R(), 1.6)), q = R();
        const young = o.type !== 'old', c = young ? (q < 0.06 ? blue : q < 0.4 ? wh : yel) : (q < 0.06 ? red : q < 0.5 ? yel : wh);
        const bright = q < 0.02 ? 4 : q < 0.1 ? 1.6 : 0.5;
        put(c0[0] + x, c0[1] + y, c0[2] + z, c, bright * (0.7 + 0.6 * R()), S * 0.004);
      }
    }
    if (o.type === 'open') for (let i = 0; i < o.n * 0.6; i++) { const [x, y, z] = sphPoint(R, S * 0.9 * Math.pow(R(), 0.8)); put(x, y, z, [0.45, 0.6, 1], 0.06, S * 0.05); } // the blue reflection nebula
  }
  return { stars: L, dust: [] };
}

// ---------------------------------------------------------------- builders for the generated catalogue (cosmos-data.js)
const hashId = (id) => { let h = 2166136261; for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };
// a stream of stars and gas pulled out of a galaxy: tidal tail (tadpole) or gas stripped by the cluster (jellyfish)
function tail(L, R, o) {
  for (let s = 0; s < (o.count || 1); s++) {
    const bend = gauss(R) * 0.3, off = gauss(R) * o.width;
    for (let i = 0; i < o.n; i++) {
      const f = Math.pow(R(), o.jelly ? 1 : 0.7), x = -o.len * f, y = off + Math.sin(f * 2.2) * o.len * 0.12 * (bend + (o.curve || 0)) + gauss(R) * o.width * (0.3 + f), z = gauss(R) * o.width * 0.4 * (1 + f);
      const c = o.jelly ? (R() < 0.6 ? [0.55, 0.65, 1] : [1, 0.45, 0.7]) : (R() < 0.6 ? YOUNG : WHITE);
      L.push(x + o.start, y, z, c[0] * 0.8 * (1 - f * 0.5), c[1] * 0.8 * (1 - f * 0.5), c[2] * 0.8 * (1 - f * 0.5), o.width * 0.05);
    }
  }
}
// one galaxy of a given morphological type; r in light years
// Laniakea as in the Tully et al. (2014) map: streams of galaxies (white flow lines) running down the valleys of the
// gravity field into the Great Attractor, dense knots at the real member clusters, and the faint orange watershed
// boundary beyond which galaxies flow elsewhere. Points come in the simulation's three.js frame (ly) around the
// attractor, so the group is not turned on the sky.
function laniakea(o) {
  const R = rnd(o.seed), L = [], D = [];
  const nodes = o.nodes; // [x, y, z, weight] relative to the centre, three.js frame, ly
  const pull = (x, y, z) => { // flow direction: summed pull of the knots, softened
    let vx = 0, vy = 0, vz = 0;
    for (const [nx, ny, nz, w] of nodes) { const dx = nx - x, dy = ny - y, dz = nz - z, d2 = dx * dx + dy * dy + dz * dz + (o.radius * 0.06) ** 2, k = w / Math.pow(d2, 0.9); vx += dx * k; vy += dy * k; vz += dz * k; }
    const l = Math.hypot(vx, vy, vz) || 1; return [vx / l, vy / l, vz / l];
  };
  // an irregular watershed: radius by direction from a few low harmonics
  const waves = Array.from({ length: 7 }, () => { const u = 2 * R() - 1, t = R() * 6.283, q = Math.sqrt(1 - u * u); return [q * Math.cos(t), u, q * Math.sin(t), 0.08 + R() * 0.12]; });
  const edge = (x, y, z) => { const l = Math.hypot(x, y, z) || 1; let r = 1; for (const [a, b, c, k] of waves) r += k * Math.sin(3 * (a * x + b * y + c * z) / l + k * 20); return o.radius * r; };
  const sc = o.axes;
  const inside = (x, y, z) => Math.hypot(x / sc[0], y / sc[1], z / sc[2]) < edge(x / sc[0], y / sc[1], z / sc[2]);
  const white = [0.92, 0.95, 1.0], blue = [0.7, 0.82, 1.0], warm = [1.0, 0.86, 0.68];
  // flow lines
  for (let s = 0; s < o.lines; s++) {
    let x, y, z, tries = 0;
    do { const u = 2 * R() - 1, t = R() * 6.283, q = Math.sqrt(1 - u * u), r = o.radius * Math.cbrt(R()) * 1.3; x = q * Math.cos(t) * r * sc[0]; y = u * r * sc[1]; z = q * Math.sin(t) * r * sc[2]; } while (!inside(x, y, z) && ++tries < 30);
    const step = o.radius * 0.012, k0 = 0.5 + R() * 0.5;
    for (let i = 0; i < 260; i++) {
      const [vx, vy, vz] = pull(x, y, z);
      x += vx * step; y += vy * step; z += vz * step;
      let nearest = Infinity; for (const [nx, ny, nz] of nodes) nearest = Math.min(nearest, Math.hypot(nx - x, ny - y, nz - z));
      if (nearest < o.radius * 0.03) break;
      const c = i % 3 ? white : blue, sp = o.radius * 0.0025;
      L.push(x + gauss(R) * sp, y + gauss(R) * sp, z + gauss(R) * sp, c[0] * 0.7 * k0, c[1] * 0.7 * k0, c[2] * 0.7 * k0, o.radius * 0.0045);
    }
  }
  // galaxies gathered in the knots (clusters) and along the streams
  for (const [nx, ny, nz, w, r] of nodes) {
    const m = Math.round(o.knot * Math.sqrt(w));
    for (let i = 0; i < m; i++) { const rr = (r || o.radius * 0.02) * Math.abs(gauss(R)), p = sphPoint(R, rr); const c = R() < 0.6 ? warm : white; L.push(nx + p[0], ny + p[1], nz + p[2], c[0] * 0.55, c[1] * 0.55, c[2] * 0.55, o.radius * 0.005); }
  }
  // the watershed: a faint orange skin
  for (let i = 0; i < o.skin; i++) {
    const u = 2 * R() - 1, t = R() * 6.283, q = Math.sqrt(1 - u * u), d = [q * Math.cos(t), u, q * Math.sin(t)];
    const r = edge(d[0], d[1], d[2]);
    L.push(d[0] * r * sc[0], d[1] * r * sc[1], d[2] * r * sc[2], 1.0 * 0.3, 0.55 * 0.3, 0.22 * 0.3, o.radius * 0.006);
  }
  return { stars: L, dust: D };
}
function galaxyOfType(type, seed, r, n) {
  const R = rnd(seed), ph = R() * 6.28, hand = R() < 0.5 ? 1 : -1, dg = Math.PI / 180;
  switch (type) {
    case 'SB': return spiral({ seed, n, radius: r, arms: 2, pitch: (12 + 8 * R()) * dg, r0: r * 0.28, phase: ph, hand, armFrac: 0.55, thick: r * 0.012, bar: 0.4, barAngle: ph, globulars: Math.round(r / 400) });
    case 'S0': { const g = spiral({ seed, n: n * 0.6, radius: r, arms: 2, pitch: 10 * dg, r0: r * 0.15, phase: ph, hand, armFrac: 0.04, thick: r * 0.015, bar: 0.05 }); const e = elliptical({ seed: seed + 1, n: n * 0.4, radius: r * 0.45, q: 0.9, c: 0.7, k: 0.8 }); for (const v of e.stars) g.stars.push(v); return g; }
    case 'E': return elliptical({ seed, n, radius: r, q: 0.65 + 0.33 * R(), c: 0.55 + 0.35 * R(), k: 0.8, globulars: Math.round(r / 60) });
    case 'R': return elliptical({ seed, n, radius: r, q: 0.85, c: 0.8, k: 0.8, globulars: Math.round(r / 80), jet: { len: r * 4, n: 5000, lobes: true, open: 1.2, fine: 0.25 } });
    case 'Irr': return blob({ seed, n: Math.min(n, 20000), radius: r, flat: 0.7, irregular: true, k: 0.85 });
    case 'dE': return blob({ seed, n: Math.min(n, 9000), radius: r, flat: 0.8, k: 0.7 });
    case 'UDG': { const g = blob({ seed, n: Math.min(n, 9000), radius: r, flat: 0.85, k: 0.32 }); for (let i = 6; i < g.stars.length; i += 7) g.stars[i] *= 1.4; return g; }
    case 'M': return mergerPair({ seed, n, radius: r });
    case 'J': { const g = spiral({ seed, n, radius: r, arms: 2, pitch: 16 * dg, r0: r * 0.12, phase: ph, hand, armFrac: 0.6, thick: r * 0.012, bar: 0.05 }); tail(g.stars, R, { n: n * 0.3, len: r * 8, width: r * 0.12, start: -r * 0.3, count: 3, jelly: true }); return g; }
    case 'T': { const g = spiral({ seed, n, radius: r, arms: 2, pitch: 18 * dg, r0: r * 0.12, phase: ph, hand, armFrac: 0.6, thick: r * 0.012, bar: 0.05 }); tail(g.stars, R, { n: n * 0.35, len: r * 5.6, width: r * 0.1, start: -r * 0.7, curve: 0.8 }); return g; }
    case 'O': return ringGalaxy({ seed, n, radius: r, ring: 0.85, inner: R() < 0.5 ? 0.3 : 0, spokes: R() < 0.4 ? 8 : 0, core: 0.15, coreR: 0.1 });
    case 'H': return earlyGalaxy({ seed, n: Math.min(n, 12000), radius: r, clumps: 3 + Math.floor(R() * 4) });
    case 'Q': return quasar({ seed, n: Math.min(n, 30000), radius: r, jet: R() < 0.6 ? { len: r * 3, n: 1500, one: true } : undefined });
    case 'RG': return elliptical({ seed, n, radius: r / 100, q: 0.85, c: 0.8, k: 0.8, globulars: Math.round(r / 8000), jet: { len: r * 0.85, n: 12000, lobes: true, open: 0.6, fine: 0.3 } }); // r: half the length of the radio source
    default: return spiral({ seed, n, radius: r, arms: R() < 0.7 ? 2 : 3 + Math.floor(R() * 3), pitch: (11 + 12 * R()) * dg, r0: r * 0.1, phase: ph, hand, armFrac: 0.45 + 0.2 * R(), thick: r * 0.012, bar: 0.03, globulars: Math.round(r / 400) });
  }
}
// add a galaxy (local frame) into a bigger set, randomly turned, at an offset
function addTurned(dst, src, off, R) {
  const a = R() * 6.28, b = Math.acos(2 * R() - 1), c = R() * 6.28;
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(a, b, c)).elements;
  for (let i = 0; i < src.length; i += 7) {
    const x = src[i], y = src[i + 1], z = src[i + 2];
    dst.push(off[0] + m[0] * x + m[4] * y + m[8] * z, off[1] + m[1] * x + m[5] * y + m[9] * z, off[2] + m[2] * x + m[6] * y + m[10] * z, src[i + 3], src[i + 4], src[i + 5], src[i + 6]);
  }
}
function compactGroup(o) {
  const R = rnd(o.seed), L = [], D = [];
  [...o.members].forEach((t, k) => {
    const off = k ? sphPoint(R, o.radius * (0.35 + 0.55 * R())) : [0, 0, 0];
    off[2] *= 0.5;
    const r = o.radius * (t === 'I' ? 0.12 : 0.22) * (0.7 + 0.6 * R());
    const g = galaxyOfType(t === 'E' ? 'E' : t === 'I' ? 'Irr' : 'S', o.seed + k * 7919, r, t === 'I' ? 4000 : 9000);
    addTurned(L, g.stars, off, R); addTurned(D, g.dust, off, R);
  });
  for (let i = 0; i < 2500; i++) { const [x, y, z] = sphPoint(R, o.radius * 0.8 * Math.pow(R(), 0.6)); L.push(x, y, z * 0.5, 0.75, 0.75, 0.85, o.radius * 0.006); } // stars torn out into the group
  return { stars: L, dust: D };
}
function galaxyCluster(o) {
  const g = elliptical({ seed: o.seed, n: 16000, radius: 9e4 * (0.6 + o.rich * 0.35), q: 0.8, c: 0.75, k: 0.8, globulars: 1500,
    cluster: { members: Math.round(70 + o.rich * 80), per: 170, galR: 26000, radius: o.radius, gas: 0, glow: true, conc: true } });
  g.stars.push(0, 0, 0, 2, 1.76, 1.4, 9e4 * (0.6 + o.rich * 0.35) * 0.4);
  const R = rnd(o.seed + 3); // a second bright galaxy and a few big members, and faint intracluster light
  const e2 = elliptical({ seed: o.seed + 5, n: 4000, radius: 5e4, q: 0.8, c: 0.7, k: 0.8 }); addTurned(g.stars, e2.stars, sphPoint(R, o.radius * 0.25), R);
  for (let i = 0; i < 6000; i++) { const [x, y, z] = sphPoint(R, o.radius * 0.35 * Math.pow(R(), 1.5)); g.stars.push(x, y, z, 0.45, 0.38, 0.3, 1200); }
  for (let i = 0; i < 500; i++) { const [x, y, z] = sphPoint(R, o.radius * 0.3 * Math.pow(R(), 1.4)); g.stars.push(x, y, z, 0.06, 0.05, 0.035, o.radius * 0.025); } // the glow of the whole cluster from afar
  return g;
}
const EXTRA = extraCosmic();
function autoSpec(id, sp, c) {
  const seed = hashId(id);
  if (sp.kind === 'cluster') return [() => galaxyCluster({ seed, rich: sp.rich, radius: c[6] }), 30 + seed % 50, seed % 180];
  if (sp.kind === 'group') return [() => compactGroup({ seed, radius: c[6], members: sp.members }), 30 + seed % 40, seed % 180];
  if (sp.kind === 'nebula') return [() => nebula({ seed, n: 30000, radius: c[6], type: sp.type }), 20 + seed % 60, seed % 180];
  if (sp.kind === 'starcluster') return [() => starCluster({ seed, n: sp.type === 'globular' ? 40000 : sp.type === 'ssc' ? 15000 : 3000, radius: c[6], type: sp.type }), 20 + seed % 60, seed % 180];
  if (sp.kind === 'super' && sp.path) { // the path's points in the frame skyOrient(0, 0) gives this object: line of sight, north, east
    const ctr = eqPosKm(c[2], c[3], c[4]).map((v) => v / LY), d = eqDir(c[2], c[3]), nP = [0, 0, 1];
    let e = [nP[1] * d[2] - nP[2] * d[1], nP[2] * d[0] - nP[0] * d[2], nP[0] * d[1] - nP[1] * d[0]]; const le = Math.hypot(...e); e = e.map((v) => v / le);
    const n = [d[1] * e[2] - d[2] * e[1], d[2] * e[0] - d[0] * e[2], d[0] * e[1] - d[1] * e[0]];
    const [X, Y, Z] = [n, [-e[0], -e[1], -e[2]], d].map(eqToEcl); // skyOrient with incl 0, pa 0: x = north, z = line of sight, y = z cross x
    const path = sp.path.map(([ra, dec, ly]) => { const q = eqPosKm(ra, dec, ly).map((v, i) => v / LY - ctr[i]); return [X, Y, Z].map((b) => b[0] * q[0] + b[1] * q[1] + b[2] * q[2]); });
    return [() => supercluster({ seed, n: 50000, radius: c[6], nodes: 40, path, axes: [0.15, 0.15, 0.15] }), 0, 0];
  }
  if (sp.kind === 'super') return [() => supercluster({ seed, n: sp.void ? 30000 : 45000, radius: c[6], nodes: sp.nodes || 12, axes: sp.axes || undefined, chain: sp.chain, sheet: sp.sheet, void: sp.void, ring: sp.ring, qso: sp.qso }), 20 + seed % 60, seed % 180];
  const n = c[6] > 150000 ? 70000 : c[6] > 30000 ? 50000 : 30000;
  return [() => galaxyOfType(sp.type, seed, c[6], n), sp.incl, sp.pa];
}

// ---------------------------------------------------------------- catalogue of named structures
// [id, name, RA h, Dec deg, distance ly, kind, size ly (visual radius), note, [min, max] camera distance from the Sun (ly) for the label]
export const COSMIC = [
  ['sgra', 'Centrum Drogi Mlecznej', 17.7611, -29.0078, 26670, 'center', 600, 'Supermasywna czarna dziura Sagittarius A*, 4 mln mas Słońca, otoczona gęstą gromadą gwiazd.', [2e3, 2e6]],
  ['here', 'Słońce: tu jesteśmy', 0, 90, 0, 'here', 0, '', [3000, 4e5]],
  ['lmc', 'Wielki Obłok Magellana', 5.3931, -69.7561, 163000, 'galaxy', 16000, 'Największa galaktyka satelitarna Drogi Mlecznej, z Mgławicą Tarantula.', [2e4, 3e7]],
  ['smc', 'Mały Obłok Magellana', 0.8789, -72.8286, 203000, 'galaxy', 9000, 'Karłowata galaktyka nieregularna, rozrywana grawitacyjnie przez Drogę Mleczną i Wielki Obłok.', [2e4, 3e7]],
  ['sgrdsph', 'Karzeł w Strzelcu', 18.9167, -30.4783, 70000, 'dwarf', 9000, 'Galaktyka karłowata wchłaniana właśnie przez Drogę Mleczną.', [3e4, 5e6]],
  ['m31', 'Galaktyka Andromedy (M31)', 0.7123, 41.2692, 2537000, 'galaxy', 110000, 'Największa galaktyka Grupy Lokalnej, bilion gwiazd. Za ok. 4,5 mld lat zderzy się z Drogą Mleczną.', [3e5, 3e8]],
  ['m33', 'Galaktyka Trójkąta (M33)', 1.5642, 30.6602, 2730000, 'galaxy', 30000, 'Trzecia co do wielkości galaktyka Grupy Lokalnej.', [3e5, 1.5e8]],
  ['ngc6822', 'Galaktyka Barnarda (NGC 6822)', 19.7491, -14.8031, 1630000, 'dwarf', 4000, 'Nieregularna galaktyka karłowata.', [5e5, 3e7]],
  ['ic1613', 'IC 1613', 1.0828, 2.1172, 2380000, 'dwarf', 5000, 'Karłowata galaktyka nieregularna.', [5e5, 3e7]],
  ['leo1', 'Leo I', 10.1405, 12.3061, 820000, 'dwarf', 2000, 'Karłowata galaktyka sferoidalna.', [3e5, 2e7]],
  ['fornaxd', 'Karzeł w Piecu', 2.6667, -34.4497, 460000, 'dwarf', 3000, 'Galaktyka sferoidalna z sześcioma gromadami kulistymi.', [2e5, 2e7]],
  ['sculpt', 'Karzeł w Rzeźbiarzu', 1.0, -33.7092, 290000, 'dwarf', 2000, '', [2e5, 2e7]],
  ['draco', 'Karzeł w Smoku', 17.3333, 57.9153, 260000, 'dwarf', 1500, '', [2e5, 2e7]],
  ['umi', 'Karzeł w Małej Niedźwiedzicy', 15.15, 67.2147, 200000, 'dwarf', 1500, '', [2e5, 2e7]],
  ['carina', 'Karzeł w Kilu', 6.6919, -50.9661, 330000, 'dwarf', 1500, '', [2e5, 2e7]],
  ['localgroup', 'Grupa Lokalna', 0.7123, 41.2692, 1200000, 'label', 5e6, 'Około 80 galaktyk w kuli o średnicy 10 mln lat św.; dominują Droga Mleczna i Andromeda.', [6e6, 2e8]],
  ['m81', 'Grupa M81', 9.9258, 69.0653, 12000000, 'group', 300000, 'Galaktyka Bodego (M81) i Galaktyka Cygaro (M82).', [5e6, 3e8]],
  ['ngc253', 'Grupa w Rzeźbiarzu', 0.7925, -25.2883, 11400000, 'group', 300000, 'Najbliższa nam grupa galaktyk, z galaktyką NGC 253.', [5e6, 3e8]],
  ['cena', 'Grupa Centaurus A', 13.4247, -43.0192, 13000000, 'group', 300000, 'Radiogalaktyka Centaurus A z gigantycznymi dżetami.', [5e6, 3e8]],
  ['virgo', 'Gromada w Pannie', 12.5136, 12.3911, 53500000, 'cluster', 4e6, 'Ponad 1300 galaktyk. W centrum M87 z czarną dziurą sfotografowaną w 2019 r.', [1.5e7, 2e9]],
  ['fornax', 'Gromada w Piecu', 3.6383, -35.4506, 62000000, 'cluster', 2e6, '', [2e7, 1.5e9]],
  ['hydra', 'Gromada w Hydrze', 10.6167, -27.5242, 160000000, 'cluster', 4e6, '', [5e7, 3e9]],
  ['centaurus', 'Gromada w Centaurze', 12.8167, -41.3097, 170000000, 'cluster', 5e6, '', [5e7, 3e9]],
  ['norma', 'Wielki Atraktor (gromada w Węgielnicy)', 16.2333, -60.9, 220000000, 'cluster', 8e6, 'Centrum grawitacyjne Laniakei, ku któremu płyną galaktyki z całej okolicy, także Droga Mleczna.', [5e7, 4e9]],
  ['perseus', 'Gromada w Perseuszu', 3.33, 41.5117, 240000000, 'cluster', 6e6, 'Najjaśniejsza gromada w promieniowaniu X, serce supergromady Perseusz–Ryby.', [5e7, 4e9]],
  ['coma', 'Gromada w Warkoczu', 12.995, 27.98, 321000000, 'cluster', 1e7, 'Ponad 3000 galaktyk. Tu Zwicky w 1933 r. odkrył ciemną materię.', [8e7, 5e9]],
  ['leoc', 'Gromada w Lwie (Abell 1367)', 11.735, 19.7, 300000000, 'cluster', 5e6, '', [8e7, 4e9]],
  ['hercules', 'Gromada w Herkulesie', 16.0833, 17.73, 500000000, 'cluster', 6e6, '', [1e8, 6e9]],
  ['shapley', 'Supergromada Shapleya', 13.4667, -31.5, 650000000, 'cluster', 4e7, 'Największe skupisko materii w okolicy, przyciąga Laniakeę.', [1e8, 8e9]],
  ['laniakea', 'Laniakea', 16.2333, -60.9, 250000000, 'super', 2.6e8, 'Nasza supergromada: 100 000 galaktyk w obszarze 520 mln lat św. Nazwa po hawajsku: „niezmierzone niebo”.', [3e8, 2e10]],
  // galaxies to visit and look at, built when the camera comes near (distances: comoving, size: visual radius)
  ['m51', 'Galaktyka Wir (M51)', 13.4979, 47.1952, 27e6, 'galaxy', 43000, 'Klasyczna spirala z dwoma wyraźnymi ramionami; na końcu jednego z nich wisi mniejsza galaktyka NGC 5195, która ją zaburza.', null],
  ['m101', 'Galaktyka Wiatraczek (M101)', 14.0535, 54.3489, 20.9e6, 'galaxy', 85000, 'Ogromna spirala widziana prawie z góry, prawie dwa razy większa od Drogi Mlecznej.', null],
  ['m104', 'Galaktyka Sombrero (M104)', 12.6664, -11.6231, 31.1e6, 'galaxy', 25000, 'Jasne, wielkie zgrubienie centralne i ostry pierścień pyłu widziany prawie z boku. W centrum czarna dziura ok. 1 mld mas Słońca.', null, 'm104'],
  ['m87g', 'M87 (Virgo A)', 12.5137, 12.3911, 53.5e6, 'galaxy', 60000, 'Olbrzymia galaktyka eliptyczna w sercu Gromady w Pannie, z dżetem na 5000 lat świetlnych i ok. 12 000 gromad kulistych. Jej czarną dziurę M87* sfotografowano w 2019 r.', null, 'm87'],
  ['cenag', 'Centaurus A (NGC 5128)', 13.4247, -43.0192, 12e6, 'galaxy', 30000, 'Galaktyka eliptyczna po połknięciu spirali: przecina ją ciemny pas pyłu, a z centrum biją dżety ciągnące się na setki tysięcy lat świetlnych.', null, 'cena'],
  ['m82', 'Galaktyka Cygaro (M82)', 9.931, 69.6797, 12e6, 'galaxy', 18500, 'Galaktyka z wybuchem gwiazdotwórczym: gwiazdy rodzą się 10 razy szybciej niż w Drodze Mlecznej, a czerwone wiatry wodoru wylatują z jej dysku.', null],
  ['m81g', 'Galaktyka Bodego (M81)', 9.9259, 69.0653, 11.8e6, 'galaxy', 45000, 'Piękna spirala w Wielkiej Niedźwiedzicy, sąsiadka Galaktyki Cygaro.', null],
  ['m64', 'Galaktyka Czarne Oko (M64)', 12.9454, 21.6829, 17.3e6, 'galaxy', 27000, 'Ciemny pas pyłu przed jasnym centrum wygląda jak podbite oko. Gaz w zewnętrznej części kręci się w przeciwną stronę niż gwiazdy w środku.', null],
  ['m63', 'Galaktyka Słonecznik (M63)', 13.2637, 42.0293, 29e6, 'galaxy', 49000, 'Spirala kłaczkowata: zamiast dwóch długich ramion ma dziesiątki krótkich odcinków.', null],
  ['ngc1300', 'NGC 1300', 3.3274, -19.4111, 61e6, 'galaxy', 55000, 'Wzorcowa galaktyka spiralna z poprzeczką.', null],
  ['ngc1365', 'Wielka Spirala z Poprzeczką (NGC 1365)', 3.5631, -36.1406, 56e6, 'galaxy', 100000, 'Jedna z największych znanych galaktyk z poprzeczką, ok. 200 000 lat św. średnicy.', null],
  ['m83', 'Południowy Wiatraczek (M83)', 13.617, -29.8658, 15.2e6, 'galaxy', 27500, 'Jasna spirala z poprzeczką, rekordzistka w liczbie zaobserwowanych supernowych.', null],
  ['m74', 'Galaktyka Fantom (M74)', 1.6113, 15.7836, 32e6, 'galaxy', 47500, 'Idealna spirala z dwoma ramionami, widziana dokładnie z góry.', null],
  ['ngc253g', 'Galaktyka Rzeźbiarza (NGC 253)', 0.7925, -25.2883, 11.4e6, 'galaxy', 45000, 'Zakurzona spirala z wybuchem gwiazdotwórczym, widziana prawie z boku.', null],
  ['antennae', 'Galaktyki Czułki (NGC 4038/4039)', 12.0294, -18.8753, 45e6, 'galaxy', 60000, 'Dwie zderzające się spirale. Z każdej wyrwane grawitacyjnie długie ogony gwiazd wyglądają jak czułki owada. Tak może kiedyś wyglądać zderzenie Drogi Mlecznej z Andromedą.', null],
  ['cartwheel', 'Galaktyka Koło Wozu', 0.6273, -33.7161, 4.3e8, 'galaxy', 72000, 'Galaktyka pierścieniowa: mniejsza galaktyka przeleciała przez jej środek i wywołała falę rodzących się gwiazd, która rozchodzi się jak kręgi na wodzie.', null],
  ['hoag', 'Obiekt Hoaga', 15.2939, 21.5856, 6.09e8, 'galaxy', 50000, 'Zagadkowa galaktyka: żółte, kuliste jądro otoczone niemal idealnym pierścieniem niebieskich gwiazd. Nie wiadomo na pewno, jak powstała.', null],
  ['ngc4889', 'NGC 4889', 13.0049, 27.9772, 3.08e8, 'bcg', 120000, 'Olbrzymia galaktyka eliptyczna w Gromadzie w Warkoczu. Czarna dziura ok. 21 mld mas Słońca.', null, 'ngc4889'],
  ['holm15a', 'Holm 15A', 0.697, -9.3036, 7.84e8, 'bcg', 150000, 'Centralna galaktyka gromady Abell 85, o wyjątkowo rozmytym jądrze. Czarna dziura ok. 40 mld mas Słońca, jedna z największych zmierzonych bezpośrednio.', null, 'holm15a'],
  ['ic1101', 'IC 1101', 15.1765, 5.7445, 1.1e9, 'bcg', 300000, 'Jedna z największych znanych galaktyk, w centrum gromady Abell 2029; jej rozmyta otoczka ciągnie się na miliony lat świetlnych. Masa czarnej dziury niepewna (szacunki do kilkudziesięciu mld mas Słońca).', null, 'ic1101'],
  ['phoenixa', 'Phoenix A (gromada Feniks)', 23.7455, -42.72, 7.38e9, 'bcg', 200000, 'Galaktyka w centrum gromady Feniksa z jedną z największych znanych czarnych dziur (szacunek ok. 100 mld mas Słońca). Wokół niej z ochładzającego się gazu rodzi się ok. 500 gwiazd rocznie. Światło leciało do nas 5,7 mld lat; dziś jest ok. 7,4 mld lat św. stąd.', null, 'phoenixa'],
  ['q3c273', 'Kwazar 3C 273', 12.4852, 2.0524, 2.2e9, 'quasar', 80000, 'Pierwszy rozpoznany kwazar (1963) i najjaśniejszy na niebie: centrum galaktyki świeci jak 4 biliony Słońc. Dżet ma 200 000 lat św.', null, 'quasar3c273'],
  ['ton618', 'TON 618', 12.4736, 31.4772, 1.83e10, 'quasar', 150000, 'Kwazar z jedną z najmasywniejszych znanych czarnych dziur (ok. 66 mld mas Słońca), otoczony olbrzymią świecącą mgławicą gazu. Światło leciało do nas 10,8 mld lat; dziś, przez rozszerzanie się Wszechświata, jest ok. 18 mld lat św. stąd.', null, 'ton618'],
  ['s50014', 'S5 0014+81', 0.2843, 81.5856, 2.23e10, 'quasar', 60000, 'Jeden z najjaśniejszych kwazarów we Wszechświecie, z czarną dziurą ok. 40 mld mas Słońca. Światło leciało do nas ok. 12 mld lat.', null, 's50014'],
  // nebulae inside the Milky Way
  ['catseye', 'Mgławica Kocie Oko (NGC 6543)', 17.9758, 66.6331, 3300, 'nebula', 1.5, 'Mgławica planetarna, nie galaktyka: umierająca gwiazda podobna do Słońca odrzuca kolejne powłoki gazu. Jedna z najbardziej skomplikowanych znanych mgławic, z koncentrycznymi pierścieniami starszych wyrzutów.', null],
  ['m57', 'Mgławica Pierścień (M57)', 18.8932, 33.0292, 2283, 'nebula', 0.65, 'Mgławica planetarna w Lutni: świecący pierścień gazu wokół gorącego białego karła.', null],
  ['helix', 'Mgławica Ślimak (NGC 7293)', 22.4936, -20.8372, 655, 'nebula', 1.4, 'Najbliższa jasna mgławica planetarna, nazywana Okiem Boga. Na jej wewnętrznej krawędzi tysiące gazowych „komet”.', null],
  ['crabneb', 'Mgławica Krab (M1)', 5.5755, 22.0145, 6500, 'nebula', 5.5, 'Szczątki supernowej, którą obserwowali chińscy astronomowie w 1054 r. W środku wiruje pulsar, 30 obrotów na sekundę.', null, 'crab'],
  ['m42', 'Mgławica Oriona (M42)', 5.5881, -5.3911, 1344, 'nebula', 12, 'Najbliższa wielka wylęgarnia gwiazd, widoczna gołym okiem w mieczu Oriona. W środku gromada Trapez.', null],
  ['m16', 'Mgławica Orzeł (M16), Filary Stworzenia', 18.3135, -13.8167, 5700, 'nebula', 35, 'Obłok gazu, w którym rodzą się gwiazdy, z słynnymi Filarami Stworzenia sfotografowanymi przez Hubble’a i Webba.', null],
  // superclusters, walls and voids of the large-scale structure (comoving distance of the centre, radius)
  ['virgosc', 'Supergromada w Pannie (Lokalna)', 12.5136, 12.3911, 5.35e7, 'super', 5.5e7, 'Nasza „dawna” supergromada: Gromada w Pannie, Grupa Lokalna i ok. 100 innych grup. Dziś uważa się ją za jedną z gałęzi Laniakei.', null],
  ['persei', 'Supergromada Perseusza–Ryb', 2.2, 35, 2.5e8, 'super', 1.3e8, 'Jedna z największych struktur w pobliżu: łańcuch gromad długi na 250 mln lat św., oddzielony od Laniakei Pustką Taurusa.', null],
  ['comasc', 'Supergromada w Warkoczu', 12.5, 26, 3.2e8, 'super', 1e8, 'Gromady w Warkoczu i w Lwie połączone mostem galaktyk; pierwsza odkryta wielka ściana (CfA2).', null],
  ['herculessc', 'Supergromada w Herkulesie', 16.1, 17, 5e8, 'super', 1.2e8, 'Gromady Abell 2147, 2151 i 2152 w gwiazdozbiorze Herkulesa.', null],
  ['shapleysc', 'Supergromada Shapleya', 13.4667, -31.5, 6.5e8, 'super', 1.2e8, 'Najmasywniejsza supergromada w okolicy, ok. 10¹⁶ mas Słońca. Grawitacyjnie przyciąga Laniakeę i Drogę Mleczną.', null],
  ['horolsc', 'Supergromada Zegara–Sieci', 3.3, -50, 8.5e8, 'super', 2.7e8, 'Ogromna supergromada na południowym niebie, ok. 550 mln lat św. długości.', null],
  ['piscetus', 'Kompleks Ryb–Wieloryba', 0.5, -10, 6e8, 'super', 5e8, 'Włókno supergromad długie na ok. miliard lat św. Laniakea jest jego częścią.', null],
  ['sloanwall', 'Wielka Ściana Sloana', 12.5, 3, 1.05e9, 'super', 7e8, 'Ściana galaktyk długa na 1,4 mld lat św., odkryta w przeglądzie nieba SDSS (2003).', null],
  ['saraswati', 'Supergromada Saraswati', 23.6, 0.5, 3.6e9, 'super', 3.3e8, 'Jedna z największych znanych supergromad, 650 mln lat św. średnicy, masa ok. 2·10¹⁶ mas Słońca. Odkryta w 2017 r. przez indyjskich astronomów. Światło leciało do nas 4 mld lat.', null],
  ['hercbw', 'Wielka Ściana Herkulesa–Korony Północnej', 16.1, 30, 1.6e10, 'super', 4.5e9, 'Największa znana struktura we Wszechświecie: skupisko rozbłysków gamma długie na ok. 10 mld lat św. Jej istnienie wciąż jest dyskutowane.', null],
  ['bootesvoid', 'Pustka w Wolarzu', 14.333, 26, 7e8, 'void', 1.65e8, 'Wielka Pustka: kula o średnicy 330 mln lat św., w której jest tylko ok. 60 galaktyk zamiast kilku tysięcy.', null],
  // the farthest things we have seen (comoving distance today; the light left them 13 billion years ago)
  ['momz14', 'MoM-z14 (najdalsza znana galaktyka)', 10.0062, 2.2731, 3.38e10, 'galaxy', 1200, 'Rekordzistka od 2025 r. (z = 14,44, JWST): widzimy ją 280 mln lat po Wielkim Wybuchu. Światło leciało 13,5 mld lat, a dziś jest ok. 33,8 mld lat św. stąd. Ma tylko ok. 500 lat św. średnicy.', null],
  ['jadesz14', 'JADES-GS-z14-0', 3.5389, -27.8556, 3.37e10, 'galaxy', 1800, 'Poprzednia rekordzistka (z = 14,32, JWST 2024), widziana 290 mln lat po Wielkim Wybuchu. Zaskakująco jasna i już zawiera tlen.', null],
  ['gnz11', 'GN-z11', 12.6071, 62.2421, 3.2e10, 'galaxy', 2000, 'Galaktyka z z = 10,6, widziana 430 mln lat po Wielkim Wybuchu. Ma najdalszą znaną aktywną czarną dziurę (ok. 1,6 mln mas Słońca).', null, 'gnz11'],
  ['j0313', 'Kwazar J0313−1806', 3.2289, -18.1101, 2.97e10, 'quasar', 30000, 'Najdalszy znany kwazar z potwierdzonym widmem (z = 7,64), widziany 670 mln lat po Wielkim Wybuchu. Czarna dziura ma już 1,6 mld mas Słońca.', null, 'j0313'],
  ['earendel', 'Earendel (najdalsza znana gwiazda)', 1.6231, -8.4645, 2.75e10, 'galaxy', 3000, 'Pojedyncza gwiazda widziana 900 mln lat po Wielkim Wybuchu (z ≈ 6,2), powiększona tysiące razy przez soczewkę grawitacyjną gromady WHL0137-08. Prawdopodobnie ponad 50 razy masywniejsza od Słońca.', null],
  ['obs', 'Obserwowalny Wszechświat', 0, 90, 0, 'universe', 4.65e10, 'Kula o promieniu 46,5 mld lat św.: dalej sięga światło, które zdążyło do nas dotrzeć od Wielkiego Wybuchu. Na jej skraju jest mikrofalowe promieniowanie tła.', [6e10, 1e12]],
];

COSMIC.splice(COSMIC.length - 1, 0, ...EXTRA.rows); // keep 'obs' (the whole universe) last

export function cosmicPos(c) {
  if (c[0] === 'obs' || c[0] === 'here') return [0, 0, 0];
  return eqPosKm(c[2], c[3], c[4]);
}

// ---------------------------------------------------------------- the universe in motion
// Simulation time moves everything: the Milky Way and every disk galaxy turns (one turn of the Milky Way takes
// ~220 million years), objects inside the Milky Way orbit its centre, Andromeda and Triangulum fall toward us,
// galaxies near Laniakea drift toward the Great Attractor (~400 km/s), and beyond the Local Group space expands
// with the scale factor of a flat Lambda-CDM universe (H0 67.4, Omega_m 0.315), so going back billions of years
// the universe shrinks and going forward it grows. Positions stay heliocentric.
const KMS_LY_YR = 3.3356e-6; // 1 km/s in light years per year
const H0_YR = 67.4 / 3.0857e19 * 3.15576e7, OM = 0.315, OL = 0.685;
const aOf = (tYr) => Math.cbrt(OM / OL) * Math.pow(Math.sinh(1.5 * Math.sqrt(OL) * H0_YR * tYr), 2 / 3);
const AGE = Math.asinh(Math.sqrt(OL / OM)) / (1.5 * Math.sqrt(OL) * H0_YR); // 13.8 billion years
export const MW_C = galDirSim([1, 0, 0]).map((x) => x * 26670 * LY); // Galactic centre from the Sun (km)
export const MW_POLE = galDirSim([0, 0, 1]);
const MW_VC = 230; // km/s, flat rotation curve
const GA = eqPosKm(16.2333, -60.9, 2.2e8); // Great Attractor (Norma cluster)
let T = 0, aRatio = 1, sunAng = 0;
export const cosmicTime = { get years() { return T; }, get scale() { return aRatio; }, get age() { return AGE + T; } };
export function setCosmicTime(years) {
  T = years;
  aRatio = Math.max(0.02, aOf(Math.max(AGE * 1e-4, AGE + T)) / aOf(AGE));
  sunAng = -MW_VC * KMS_LY_YR * T / 26670; // the Milky Way turns clockwise seen from its north pole
}
// rotate v about a unit axis by angle a (Rodrigues)
function rotAxis(v, k, a) {
  const c = Math.cos(a), s = Math.sin(a), d = k[0] * v[0] + k[1] * v[1] + k[2] * v[2];
  return [0, 1, 2].map((i) => v[i] * c + (k[(i + 1) % 3] * v[(i + 2) % 3] - k[(i + 2) % 3] * v[(i + 1) % 3]) * s + k[i] * d * (1 - c));
}
// where a point that belongs to the Milky Way (km from the Sun) is after T years: it orbits the centre at the
// flat rotation speed, and so does the Sun, from whose place we look
export function mwPointAt(p, own = true) {
  const q = [p[0] - MW_C[0], p[1] - MW_C[1], p[2] - MW_C[2]];
  const zc = q[0] * MW_POLE[0] + q[1] * MW_POLE[1] + q[2] * MW_POLE[2];
  const r = Math.max(2000, Math.hypot(q[0] - zc * MW_POLE[0], q[1] - zc * MW_POLE[1], q[2] - zc * MW_POLE[2]) / LY);
  const a = own ? -MW_VC * KMS_LY_YR * T / r : sunAng;
  const qr = rotAxis(q, MW_POLE, a), c = rotAxis(MW_C, MW_POLE, sunAng);
  return [qr[0] + c[0], qr[1] + c[1], qr[2] + c[2]];
}
const LOCAL = 5e6 * LY; // inside this the Local Group is bound: no expansion
const FALLING = { m31: 110, m32: 110, m110: 110, m33: 90 }; // km/s toward us (Andromeda meets the Milky Way in ~4.5 billion years)
export function movePos(p, id) {
  if (!T) return p;
  const d = Math.hypot(p[0], p[1], p[2]);
  if (d < 1.5e5 * LY) return mwPointAt(p); // in the Milky Way
  const lg = LG_PARENT[id] || id;
  if (T > 0 && LG_IDS.includes(lg) && lg !== 'mw') { // the collision: the centre's own path, satellites carried along
    const a = lgHelio(lg, T), b = lgHelio(lg, 0);
    return [p[0] + a[0] - b[0], p[1] + a[1] - b[1], p[2] + a[2] - b[2]];
  }
  if (d < LOCAL) {
    const v = FALLING[id] || 0; if (!v) return p;
    const k = Math.max(0.002, 1 - v * KMS_LY_YR * T * LY / d); // straight in (stops at the centre)
    return p.map((x) => x * k);
  }
  const out = p.map((x) => x * aRatio);
  const g = [GA[0] - p[0], GA[1] - p[1], GA[2] - p[2]], gd = Math.hypot(...g);
  if (d < 6e8 * LY && gd > 1e7 * LY) { // drift toward the Great Attractor, weaker far from it
    const v = 400 * Math.min(1, 2e8 * LY / gd), m = Math.min(gd * 0.9, v * KMS_LY_YR * Math.abs(T) * LY) * Math.sign(T);
    for (let i = 0; i < 3; i++) out[i] += g[i] / gd * m * aRatio;
  }
  return out;
}
// ---- the Local Group collides: centres move by gravity + dynamical friction (collide.js); used for T > 0
// today's state: Andromeda 110 km/s toward us with ~30 km/s sideways (van der Marel et al. 2012, 2019, within the
// errors), Triangulum on a bound orbit about Andromeda, the Magellanic Clouds with their measured galactocentric
// velocities (Kallivayalil et al. 2013); halo masses 1.2e12 (Milky Way), 1.3e12, 2e11, 1.5e11, 2e10 solar masses
const LG_IDS = ['mw', 'm31', 'm33', 'lmc', 'smc'];
const LG_PARENT = { m32: 'm31', m110: 'm31' };
let LGT = null;
function lgTable() {
  if (LGT) return LGT;
  const kpc = (km) => km.map((x) => x / KPC_KM);
  const P = { mw: kpc(MW_C) };
  for (const id of LG_IDS.slice(1)) P[id] = kpc(cosmicPos(COSMIC.find((c) => c[0] === id)));
  const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const sub = (a, b) => a.map((x, i) => x - b[i]);
  const r31 = unit(sub(P.m31, P.mw)), t31 = unit(cross(r31, MW_POLE));
  const v31 = r31.map((x, i) => -110 * x + 30 * t31[i]);
  const r33 = sub(P.m33, P.m31), d33 = Math.hypot(...r33), u33 = unit(r33), t33 = unit(cross(u33, MW_POLE));
  const vc33 = Math.sqrt(4.30091e-6 * 1.3e12 * d33) / (d33 + 25);
  const v33 = v31.map((x, i) => x - 40 * u33[i] + 0.85 * vc33 * t33[i]);
  const gal = (v) => galDirSim(v); // galactocentric (X toward the centre from the Sun, Y with rotation, Z north) -> ecliptic, km/s
  const cores = [
    { id: 'mw', M: 1.2e12, a: 20, rc: 20.6, p: P.mw, v: [0, 0, 0] },
    { id: 'm31', M: 1.3e12, a: 25, rc: 37.8, p: P.m31, v: v31 },
    { id: 'm33', M: 2.0e11, a: 12, rc: 12, p: P.m33, v: v33 },
    { id: 'lmc', M: 1.5e11, a: 10, rc: 6.4, p: P.lmc, v: gal([-57, -226, 221]) },
    { id: 'smc', M: 2.0e10, a: 4, rc: 3.6, p: P.smc, v: gal([19, -153, 153]) },
  ];
  LGT = { cores, ...coreTable(cores) };
  return LGT;
}
const _c0 = [0, 0, 0], _c1 = [0, 0, 0];
// heliocentric place (km) of a Local Group galaxy's centre after T years (T >= 0), with the Milky Way's centre where the Sun's orbit puts it
function lgHelio(id, years) {
  const t = lgTable(), i = LG_IDS.indexOf(id), myr = years / 1e6;
  const mwc = rotAxis(MW_C, MW_POLE, -MW_VC * KMS_LY_YR * years / 26670);
  t.at(i, myr, _c0); t.at(0, myr, _c1);
  return [0, 1, 2].map((k) => mwc[k] + (_c0[k] - _c1[k]) * KPC_KM);
}
export const cosmicPosAt = (c) => movePos(cosmicPos(c), c[0]);
// spin of a disk galaxy (radians after T years), its own pattern: one turn every ~200-300 million years
export const spinAngle = (radiusLy, sign = -1) => sign * MW_VC * KMS_LY_YR * T / Math.max(2000, 0.45 * radiusLy);

// ---------------------------------------------------------------- building the layers
export function buildCosmos(labelsEl, onLabelClick) {
  const root = new THREE.Group(); root.renderOrder = -5;
  const layers = {};
  const mk = (name, stars, dust, opts) => {
    const g = new THREE.Group(); g.add(cloud(stars, opts)); if (dust && dust.length) g.add(cloud(dust, { dust: true, floor: opts?.floor }));
    let ext = 0, ps = 0; const n = stars.length / 7;
    for (let i = 0; i < stars.length; i += 7 * 37) { ext = Math.max(ext, Math.hypot(stars[i], stars[i + 1], stars[i + 2])); ps += stars[i + 6]; }
    g.userData.n = n; g.userData.ps = ps / Math.ceil(n / 37); g.userData.ext = ext;
    root.add(g); layers[name] = g; return g;
  };
  // basis that maps a local frame (x, y, z) into three.js space
  const orient = (g, X, Z) => { const x = toT(X).normalize(), z = toT(Z).normalize(), y = new THREE.Vector3().crossVectors(z, x).normalize(); x.crossVectors(y, z); g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)); };

  // Milky Way in galactic coordinates (x toward the centre, z toward the north galactic pole), Sun at the origin
  const R0 = 26670, barA = Math.PI - 27 * Math.PI / 180; // bar 27 degrees from the Sun-centre line, near end at positive longitude
  const mw = spiral({ seed: 7, n: 200000, radius: 52000, arms: 4, pitch: 12.5 * Math.PI / 180, r0: 9000, phase: barA, hand: 1, armFrac: 0.62, thick: 900, bar: 0.32, barAngle: barA, globulars: 160 });
  for (const arr of [mw.stars, mw.dust]) for (let i = 0; i < arr.length; i += 7) arr[i] += R0; // centre at (R0, 0, 0)
  const gMW = mk('mw', mw.stars, mw.dust, { floor: 0.002 });
  orient(gMW, galDirSim([1, 0, 0]), galDirSim([0, 0, 1]));
  gMW.userData.q0 = gMW.quaternion.clone(); gMW.userData.mw = true;

  // Local Group galaxies: orientation from inclination and position angle on the sky
  const skyBasis = (raH, decD) => { // line of sight, north and east on the sky (equatorial)
    const d = eqDir(raH, decD), nP = [0, 0, 1];
    const e = [nP[1] * d[2] - nP[2] * d[1], nP[2] * d[0] - nP[0] * d[2], nP[0] * d[1] - nP[1] * d[0]]; const le = Math.hypot(...e); e.forEach((v, i) => { e[i] = v / le; });
    const n = [d[1] * e[2] - d[2] * e[1], d[2] * e[0] - d[0] * e[2], d[0] * e[1] - d[1] * e[0]];
    return { d, n, e };
  };
  const skyOrient = (g, ent, incl, pa) => {
    const { d, n, e } = skyBasis(ent[2], ent[3]);
    const i = incl * Math.PI / 180, p = pa * Math.PI / 180;
    const maj = [0, 1, 2].map((k) => Math.cos(p) * n[k] + Math.sin(p) * e[k]);
    const mnr = [0, 1, 2].map((k) => -Math.sin(p) * n[k] + Math.cos(p) * e[k]);
    const nrm = [0, 1, 2].map((k) => Math.cos(i) * d[k] + Math.sin(i) * mnr[k]);
    orient(g, eqToEcl(maj), eqToEcl(nrm));
  };
  const place = (name, c, build, incl, pa) => {
    const ent = COSMIC.find((x) => x[0] === c);
    const gal = build();
    const g = mk(name, gal.stars, gal.dust, { floor: 0.004 });
    skyOrient(g, ent, incl, pa);
    g.userData.pos = g.userData.base = cosmicPos(ent); g.userData.q0 = g.quaternion.clone(); g.userData.id = c; g.userData.spinR = ent[6];
    return g;
  };
  place('m31', 'm31', () => spiral({ seed: 31, n: 90000, radius: 95000, arms: 2, pitch: 9 * Math.PI / 180, r0: 15000, phase: 0.6, hand: 1, armFrac: 0.45, thick: 1200, bar: 0.18, barAngle: 0.6, globulars: 250 }), 77, 38);
  place('m33', 'm33', () => spiral({ seed: 33, n: 30000, radius: 30000, arms: 2, pitch: 22 * Math.PI / 180, r0: 3000, phase: 0.2, hand: -1, armFrac: 0.55, thick: 500, bar: 0.03 }), 55, 23);
  place('lmc', 'lmc', () => blob({ seed: 50, n: 22000, radius: 16000, flat: 0.75, bar: true, irregular: true, k: 0.8 }), 35, 170);
  place('smc', 'smc', () => blob({ seed: 51, n: 9000, radius: 9000, flat: 0.6, irregular: true, k: 0.7 }), 60, 45);
  for (const c of COSMIC.filter((x) => x[5] === 'dwarf' && !EXTRA.specs[x[0]])) place('d_' + c[0], c[0], () => blob({ seed: c[0].length * 97 + c[4] % 997, n: c[0] === 'sgrdsph' ? 4000 : 1600, radius: c[6], flat: 0.7, irregular: c[0] === 'ngc6822' || c[0] === 'ic1613', k: 0.6 }), 40, 30);
  // M32 and M110 beside Andromeda
  for (const [id, ra, dec, r] of [['m32', 0.7116, 40.8653, 3500], ['m110', 0.6731, 41.6853, 8000]]) {
    const g = mk('d_' + id, blob({ seed: id.length * 31 + r, n: 2500, radius: r, flat: 0.8, k: 0.8 }).stars, null, { floor: 0.004 });
    g.userData.pos = g.userData.base = eqPosKm(ra, dec, id === 'm32' ? 2490000 : 2690000); g.userData.id = id;
  }

  // galaxies, quasars and nebulae you can fly to: each is built the first time the camera comes near (one per frame, nearest first)
  const dg = Math.PI / 180;
  const SPEC = {
    m51: [() => withCompanion({ seed: 51, n: 60000, radius: 43000, arms: 2, pitch: 18 * dg, r0: 4000, phase: 0.3, hand: 1, armFrac: 0.62, thick: 500, bar: 0.03, globulars: 100 }), 22, 163],
    m101: [() => spiral({ seed: 101, n: 70000, radius: 85000, arms: 4, pitch: 24 * dg, r0: 7000, phase: 1.1, hand: 1, armFrac: 0.55, thick: 700, bar: 0.02, globulars: 150 }), 18, 39],
    m104: [() => sombrero({ seed: 104, n: 60000, radius: 25000, arms: 2, pitch: 6 * dg, r0: 5000, phase: 0, hand: 1, thick: 350 }), 84, 90],
    m87g: [() => elliptical({ seed: 87, n: 70000, radius: 60000, q: 0.93, c: 0.9, k: 0.8, globulars: 4000, jet: { len: 5000, n: 1800, one: true, col: [0.6, 0.75, 1.0] } }), 60, 200],
    cenag: [() => elliptical({ seed: 5128, n: 60000, radius: 30000, q: 0.9, c: 0.85, k: 0.75, globulars: 700, lane: true, jet: { len: 90000, n: 2500, lobes: true, open: 2 } }), 75, 115],
    m82: [() => starburst({ seed: 82, n: 40000, radius: 18500, arms: 2, pitch: 0.3, r0: 2000, phase: 0, hand: 1, armFrac: 0.3, thick: 600, bar: 0.1 }), 81, 65],
    m81g: [() => spiral({ seed: 81, n: 60000, radius: 45000, arms: 2, pitch: 14 * dg, r0: 5000, phase: 0.4, hand: 1, armFrac: 0.5, thick: 600, bar: 0.05, globulars: 150 }), 59, 157],
    m64: [() => spiral({ seed: 64, n: 40000, radius: 27000, arms: 2, pitch: 8 * dg, r0: 4000, phase: 0.2, hand: 1, armFrac: 0.3, thick: 500, bar: 0.04 }), 60, 115],
    m63: [() => spiral({ seed: 63, n: 50000, radius: 49000, arms: 9, pitch: 17 * dg, r0: 4000, phase: 0.7, hand: 1, armFrac: 0.5, thick: 600, bar: 0.03 }), 56, 105],
    ngc1300: [() => spiral({ seed: 1300, n: 50000, radius: 55000, arms: 2, pitch: 16 * dg, r0: 16000, phase: 0.5, hand: 1, armFrac: 0.6, thick: 600, bar: 0.5, barAngle: 0.5 }), 50, 106],
    ngc1365: [() => spiral({ seed: 1365, n: 60000, radius: 100000, arms: 2, pitch: 18 * dg, r0: 28000, phase: 1.2, hand: 1, armFrac: 0.6, thick: 900, bar: 0.5, barAngle: 1.2 }), 57, 32],
    m83: [() => spiral({ seed: 83, n: 50000, radius: 27500, arms: 3, pitch: 17 * dg, r0: 4000, phase: 0.8, hand: 1, armFrac: 0.6, thick: 400, bar: 0.25, barAngle: 0.8 }), 24, 45],
    m74: [() => spiral({ seed: 74, n: 50000, radius: 47500, arms: 2, pitch: 14 * dg, r0: 4000, phase: 0.1, hand: 1, armFrac: 0.62, thick: 500, bar: 0.02 }), 7, 25],
    ngc253g: [() => spiral({ seed: 253, n: 50000, radius: 45000, arms: 2, pitch: 15 * dg, r0: 6000, phase: 0.3, hand: 1, armFrac: 0.5, thick: 800, bar: 0.2, barAngle: 0.3 }), 76, 52],
    antennae: [() => mergerPair({ seed: 4038, n: 60000, radius: 60000 }), 30, 0],
    cartwheel: [() => ringGalaxy({ seed: 7, n: 40000, radius: 72000, ring: 0.92, inner: 0.3, spokes: 12, core: 0.12, coreR: 0.06 }), 40, 0],
    hoag: [() => ringGalaxy({ seed: 9, n: 40000, radius: 50000, ring: 0.75, core: 0.3, coreR: 0.12 }), 5, 0],
    ngc4889: [() => elliptical({ seed: 4889, n: 60000, radius: 120000, q: 0.7, c: 0.65, k: 0.8, globulars: 3000, cluster: { members: 90, per: 220, galR: 30000, radius: 1.5e6, gas: 0 } }), 50, 80],
    holm15a: [() => elliptical({ seed: 15, n: 60000, radius: 150000, q: 0.85, c: 0.8, k: 0.7, globulars: 3000, cluster: { members: 80, per: 220, galR: 30000, radius: 1.5e6, gas: 0 } }), 40, 40],
    ic1101: [() => elliptical({ seed: 1101, n: 80000, radius: 300000, q: 0.6, c: 0.55, k: 0.7, globulars: 5000, cluster: { members: 100, per: 220, galR: 30000, radius: 2e6, gas: 0 } }), 70, 25],
    phoenixa: [() => elliptical({ seed: 2344, n: 60000, radius: 200000, q: 0.85, c: 0.8, k: 0.75, globulars: 3000, cluster: { members: 100, per: 200, galR: 30000, radius: 2e6, gas: 0, filaments: 60000 } }), 40, 0],
    q3c273: [() => quasar({ seed: 273, n: 30000, radius: 80000, jet: { len: 200000, n: 2500, one: true } }), 70, 132],
    ton618: [() => quasar({ seed: 618, n: 40000, radius: 60000, nebula: 160000 }), 40, 0],
    s50014: [() => quasar({ seed: 14, n: 30000, radius: 60000, jet: { len: 80000, n: 2000, one: true } }), 50, 0],
    catseye: [() => nebula({ seed: 6543, n: 30000, radius: 1.5, type: 'cat' }), 30, 0],
    m57: [() => nebula({ seed: 57, n: 25000, radius: 0.65, type: 'ring' }), 20, 60],
    helix: [() => nebula({ seed: 7293, n: 30000, radius: 1.4, type: 'helix' }), 25, 0],
    crabneb: [() => nebula({ seed: 1054, n: 30000, radius: 5.5, type: 'crab' }), 60, 125],
    m42: [() => nebula({ seed: 42, n: 40000, radius: 12, type: 'orion' }), 10, 0],
    m16: [() => nebula({ seed: 16, n: 40000, radius: 35, type: 'eagle' }), 0, 0],
    virgosc: [() => supercluster({ seed: 301, n: 40000, radius: 5.5e7, nodes: 14, axes: [1, 0.5, 0.3], sheet: true }), 0, 30],
    persei: [() => supercluster({ seed: 302, n: 40000, radius: 1.3e8, nodes: 12, axes: [1, 0.25, 0.2], chain: true }), 80, 60],
    comasc: [() => supercluster({ seed: 303, n: 35000, radius: 1e8, nodes: 9, axes: [1, 0.4, 0.25], sheet: true }), 70, 10],
    herculessc: [() => supercluster({ seed: 304, n: 30000, radius: 1.2e8, nodes: 10, axes: [1, 0.6, 0.4] }), 40, 100],
    shapleysc: [() => supercluster({ seed: 305, n: 45000, radius: 1.2e8, nodes: 25, axes: [1, 0.7, 0.5] }), 30, 70],
    horolsc: [() => supercluster({ seed: 306, n: 45000, radius: 2.7e8, nodes: 22, axes: [1, 0.45, 0.35] }), 60, 20],
    piscetus: [() => supercluster({ seed: 307, n: 50000, radius: 5e8, nodes: 18, axes: [1, 0.2, 0.15], chain: true }), 70, 150],
    sloanwall: [() => supercluster({ seed: 308, n: 50000, radius: 7e8, nodes: 20, axes: [1, 0.15, 0.08], chain: true, sheet: true }), 90, 90],
    saraswati: [() => supercluster({ seed: 309, n: 45000, radius: 3.3e8, nodes: 18, axes: [1, 0.7, 0.55] }), 40, 0],
    hercbw: [() => supercluster({ seed: 310, n: 50000, radius: 4.5e9, nodes: 30, axes: [1, 0.5, 0.2], chain: true }), 60, 20],
    bootesvoid: [() => supercluster({ seed: 311, n: 30000, radius: 1.65e8, void: true }), 0, 0],
    momz14: [() => earlyGalaxy({ seed: 1444, n: 6000, radius: 1200, clumps: 3 }), 30, 40],
    jadesz14: [() => earlyGalaxy({ seed: 1432, n: 7000, radius: 1800, clumps: 2 }), 60, 10],
    gnz11: [() => earlyGalaxy({ seed: 1106, n: 9000, radius: 2000, clumps: 5, core: true }), 40, 80],
    j0313: [() => quasar({ seed: 764, n: 16000, radius: 30000 }), 50, 0],
    earendel: [() => earlyGalaxy({ seed: 620, n: 9000, radius: 3000, clumps: 6, star: true }), 70, 120],
  };
  { // Laniakea around the Great Attractor, with its real member clusters as knots
    const lan = COSMIC.find((c) => c[0] === 'laniakea'), c0 = cosmicPos(lan), rel = (id, w, r) => { const c = COSMIC.find((x) => x[0] === id); if (!c) return null; const p = cosmicPos(c); return [(p[0] - c0[0]) / LY, (p[2] - c0[2]) / LY, -(p[1] - c0[1]) / LY, w, r]; };
    const nodes = [rel('norma', 6, 1.2e7), rel('centaurus', 3, 9e6), rel('hydra', 2.5, 8e6), rel('virgo', 2.2, 7e6), rel('fornax', 1, 4e6), rel('pavo2', 1.6, 6e6), rel('hydracen', 1.5, 1.5e7), rel('pavoindus', 1.4, 1.5e7),
      [-c0[0] / LY, -c0[2] / LY, c0[1] / LY, 0.5, 2e6]].filter(Boolean); // the Local Group, at the far edge
    SPEC.laniakea = [() => laniakea({ seed: 2014, radius: 2.6e8, axes: [1.15, 0.8, 1.0], nodes, lines: 900, knot: 1400, skin: 16000 }), 0, 0, true];
  }
  for (const c of COSMIC) {
    if (SPEC[c[0]]) continue;
    const sp = EXTRA.specs[c[0]] || (c[5] === 'cluster' && !['virgo', 'fornax', 'coma', 'shapley'].includes(c[0]) ? { kind: 'cluster', rich: Math.min(3, Math.max(1, c[6] / 3e6)) } : null);
    if (sp) SPEC[c[0]] = autoSpec(c[0], sp, sp.kind === 'cluster' && !EXTRA.specs[c[0]] ? [...c.slice(0, 6), Math.max(c[6], 3e6)] : c);
  }
  // shuffle whole points so that drawing only the first part gives a fair thinned-out sample
  const shuffle7 = (a, R) => { const n = a.length / 7; for (let i = n - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); for (let k = 0; k < 7; k++) { const t = a[i * 7 + k]; a[i * 7 + k] = a[j * 7 + k]; a[j * 7 + k] = t; } } };
  const shows = COSMIC.filter((c) => SPEC[c[0]]).map((c) => ({ c, spec: SPEC[c[0]], g: null, pos: cosmicPos(c), size: c[5] === 'cluster' ? Math.max(c[6], 3e6) : c[6], neb: c[5] === 'nebula' || c[5] === 'starcluster', big: c[5] === 'super' || c[5] === 'void', clu: c[5] === 'cluster', a: 0, dist: Infinity, spins: ['galaxy', 'dwarf'].includes(c[5]) }));
  for (const s of shows) s.base = s.pos;
  const buildShow = (s) => {
    const gal = s.spec[0](), R = rnd(17);
    shuffle7(gal.stars, R); shuffle7(gal.dust, R);
    const g = new THREE.Group(); g.add(cloud(gal.stars, s.big ? { floor: 0.004, near: 6 } : s.clu ? { floor: 0.02, near: 24 } : { floor: 0.004 })); if (gal.dust.length) g.add(cloud(gal.dust, { dust: true, floor: 0.004 }));
    let ext = 0, ps = 0; const n = gal.stars.length / 7;
    for (let i = 0; i < gal.stars.length; i += 7 * 37) { ext = Math.max(ext, Math.hypot(gal.stars[i], gal.stars[i + 1], gal.stars[i + 2])); ps += gal.stars[i + 6]; }
    Object.assign(g.userData, { n, nd: gal.dust.length / 7, ps: ps / Math.ceil(n / 37), ext });
    if (!s.spec[3]) skyOrient(g, s.c, s.spec[1], s.spec[2]); // spec[3]: points are already in the sim frame
    g.userData.q0 = g.quaternion.clone();
    g.visible = false; root.add(g); s.g = g;
  };

  // the cosmic web of the nearby universe (to ~1.5 billion ly): real clusters as nodes, filaments between them
  const web = (seed, Rmax, nNodes, named, perFil, exclude, sizeLy) => {
    const R = rnd(seed), nodes = [];
    for (const [p, w] of named) nodes.push({ p, w });
    for (let i = 0; i < nNodes; i++) {
      const r = Rmax * Math.cbrt(R()), t = R() * 2 * Math.PI, u = 2 * R() - 1, s = Math.sqrt(1 - u * u);
      nodes.push({ p: [r * s * Math.cos(t), r * s * Math.sin(t), r * u], w: 0.2 + Math.pow(R(), 3) * 1.5 });
    }
    const L = [], warm = [1, 0.86, 0.7], cool = [0.75, 0.82, 1];
    const add = (x, y, z, k, s) => { if (Math.hypot(x, y, z) < exclude) return; for (const [c, r] of voids) if (Math.hypot(x - c[0], y - c[1], z - c[2]) < r && R() < 0.97) return; const c = R() < 0.6 ? warm : cool; L.push(x, y, z, c[0] * k, c[1] * k, c[2] * k, s); };
    const scaleN = Rmax / Math.cbrt(nNodes); // typical node spacing
    for (const nd of nodes) {
      const m = Math.round(60 * nd.w * perFil), sg = scaleN * 0.04 * (0.6 + nd.w);
      for (let k = 0; k < m; k++) add(nd.p[0] + gauss(R) * sg, nd.p[1] + gauss(R) * sg, nd.p[2] + gauss(R) * sg, 0.9, sizeLy);
    }
    // filaments: each node to its nearest neighbours
    // nearest neighbours through a grid of cells about one node spacing wide (a search over all pairs took seconds at start)
    const cs = scaleN, key = (x, y, z) => x + ',' + y + ',' + z, grid = new Map();
    nodes.forEach((n, j) => { const k = key(Math.floor(n.p[0] / cs), Math.floor(n.p[1] / cs), Math.floor(n.p[2] / cs)); let c = grid.get(k); if (!c) grid.set(k, c = []); c.push(j); });
    const maxRing = Math.ceil(2 * Rmax / cs) + 2;
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i], near = [], gx = Math.floor(a.p[0] / cs), gy = Math.floor(a.p[1] / cs), gz = Math.floor(a.p[2] / cs);
      for (let ring = 0; ring <= maxRing; ring++) {
        if (near.length >= 3 && near[2][0] < (ring - 1) * cs) break; // nothing in farther rings can be nearer
        for (let dx = -ring; dx <= ring; dx++) for (let dy = -ring; dy <= ring; dy++) for (let dz = -ring; dz <= ring; dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== ring) continue;
          const c = grid.get(key(gx + dx, gy + dy, gz + dz)); if (!c) continue;
          for (const j of c) if (j !== i) { const d = Math.hypot(a.p[0] - nodes[j].p[0], a.p[1] - nodes[j].p[1], a.p[2] - nodes[j].p[2]); if (near.length < 3 || d < near[2][0]) { near.push([d, j]); near.sort((x, y) => x[0] - y[0]); near.length = Math.min(near.length, 3); } }
        }
        if (ring > 6 && near.length >= 3) break;
      }
      for (const [d, j] of near) {
        if (j < i && near.length > 1 && R() < 0.5) continue;
        const b = nodes[j], m = Math.round(d / scaleN * 40 * perFil * Math.min(a.w, b.w) + 4), bend = [gauss(R), gauss(R), gauss(R)].map((v) => v * d * 0.12);
        for (let k = 0; k < m; k++) {
          const t = R(), q = 4 * t * (1 - t), w = scaleN * 0.012;
          add(a.p[0] + (b.p[0] - a.p[0]) * t + bend[0] * q + gauss(R) * w, a.p[1] + (b.p[1] - a.p[1]) * t + bend[1] * q + gauss(R) * w, a.p[2] + (b.p[2] - a.p[2]) * t + bend[2] * q + gauss(R) * w, 0.55, sizeLy);
        }
      }
    }
    // field galaxies in the voids
    for (let i = 0; i < nNodes * 6; i++) { const r = Rmax * Math.cbrt(R()), t = R() * 2 * Math.PI, u = 2 * R() - 1, s = Math.sqrt(1 - u * u); add(r * s * Math.cos(t), r * s * Math.sin(t), r * u, 0.3, sizeLy); }
    return L;
  };
  const toLy = (km) => km.map((x) => x / LY);
  const named = COSMIC.filter((c) => (['cluster', 'group'].includes(c[5]) || c[5] === 'super') && c[4] < 1.4e9).map((c) => [toLy(cosmicPos(c)), c[5] === 'cluster' ? 1.2 + Math.log10(c[6] / 1e6) : c[5] === 'super' ? 2.2 : 0.4]);
  const voids = COSMIC.filter((c) => c[5] === 'void').map((c) => [toLy(cosmicPos(c)), c[6] * 0.85]);
  // the farther universe, denser than before: a middle layer to 14 billion ly whose nodes include the real far
  // clusters and superclusters, and an outer layer to the edge
  const namedMid = COSMIC.filter((c) => (c[5] === 'cluster' || c[5] === 'super') && c[4] >= 1.4e9 && c[4] < 1.4e10).map((c) => [toLy(cosmicPos(c)), c[5] === 'super' ? 2.4 : 1.4]);
  const webL = web(11, 1.5e9, 2600, named, 1, 4e6, 60000);
  const gWeb = new THREE.Group(); gWeb.add(cloud(webL, { floor: 0.35, near: 10 })); root.add(gWeb); layers.web = gWeb;
  // tens of thousands of individual galaxies along the same filaments: shapes appear as the camera flies among them
  const gGal = new THREE.Group(); gGal.add(fieldGalaxies(webL, 21, Math.max(1, Math.floor(webL.length / 7 / 45000)))); root.add(gGal); layers.gal = gGal;
  // the far layers are built a little after start (or at once if the camera already needs them), one step per frame,
  // so the app opens without waiting for them
  let midL = null, farL = null;
  const lazy = [
    () => { midL = web(13, 1.4e10, 9000, namedMid, 0.8, 1.4e9, 7e5); },
    () => { const g = new THREE.Group(); g.add(cloud(midL, { floor: 0.35, near: 10 })); root.add(g); layers.mid = g; },
    () => { const g = new THREE.Group(); g.add(fieldGalaxies(midL, 23, Math.max(1, Math.floor(midL.length / 7 / 45000)))); root.add(g); layers.galmid = g; },
    () => { farL = web(12, 4.6e10, 16000, [], 0.5, 1.3e10, 3.5e6); },
    () => { const g = new THREE.Group(); g.add(cloud(farL, { floor: 0.35, near: 10 })); root.add(g); layers.far = g; },
    () => { const g = new THREE.Group(); g.add(fieldGalaxies(farL, 22, Math.max(1, Math.floor(farL.length / 7 / 25000)))); root.add(g); layers.galfar = g; midL = farL = null; },
  ];
  const t0 = performance.now();

  // the cosmic microwave background as the edge of the observable universe: a shell of light at 46.5 billion ly,
  // coloured by its temperature fluctuations (Planck-style palette: cold blue to warm red)
  {
    const R = rnd(99), L = [], Rc = 4.65e10;
    const waves = Array.from({ length: 48 }, () => { const u = 2 * R() - 1, t = R() * 2 * Math.PI, s = Math.sqrt(1 - u * u); return [s * Math.cos(t), s * Math.sin(t), u, 2 + R() * 22, R() * 6.28]; });
    const field = (x, y, z) => { let v = 0; for (const [a, b, c, k, ph] of waves) v += Math.sin((a * x + b * y + c * z) * k + ph) / Math.sqrt(k); return v * 0.32; };
    for (let i = 0; i < 120000; i++) {
      const u = 2 * R() - 1, t = R() * 2 * Math.PI, sq = Math.sqrt(1 - u * u), x = sq * Math.cos(t), y = sq * Math.sin(t), z = u;
      const f = Math.max(-1, Math.min(1, field(x, y, z)));
      const c = f < 0 ? [0.25 + 0.35 * (1 + f), 0.45 + 0.4 * (1 + f), 1.0] : [1.0, 0.75 - 0.45 * f, 0.35 - 0.3 * f];
      L.push(x * Rc, y * Rc, z * Rc, c[0] * 0.085, c[1] * 0.085, c[2] * 0.085, 7e8);
    }
    const g = new THREE.Group(); g.add(cloud(L, { floor: 0.5 })); root.add(g); layers.cmb = g;
  }

  // labels
  const labels = COSMIC.map((c) => {
    const el = document.createElement('div');
    el.className = 'label cosmic ' + c[5];
    el.innerHTML = `<span></span>`; el.querySelector('span').textContent = c[1];
    el.style.display = 'none';
    el.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); if (e.ctrlKey || e.metaKey) { document.getElementById('view')?.dispatchEvent(new PointerEvent('pointerdown', e)); return; } onLabelClick?.(c[0]); }); // Ctrl: start turning the view even on a label
    labelsEl.appendChild(el);
    const p0 = cosmicPos(c);
    return { c, el, pos: p0, base: p0, show: shows.find((s) => s.c === c) };
  });

  const _p = new THREE.Vector3();
  let frameN = 0;
  // camAbs: camera position in km (sim frame); origin: the current floating origin (km)
  const _zq = new THREE.Quaternion(), _zA = new THREE.Vector3(0, 0, 1), _cl = new THREE.Vector3();
  let lastT = NaN;
  // ---- Local Group collision on the GPU (built the first time time runs forward past today)
  let collider = null, colliderFail = false, rendererRef = null;
  function lgCollider() {
    if (collider || colliderFail || !rendererRef) return collider;
    try {
      if (!colliderSupported(rendererRef)) { colliderFail = true; return null; }
      const t = lgTable(), LYK = LY / KPC_KM;
      const C = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1); // three.js axes -> ecliptic
      const SPECS = { mw: [52000, 230], m31: [95000, 250], m33: [30000, 120], lmc: [16000, 90], smc: [9000, 60] }; // radius (ly), flat rotation (km/s)
      const gals = LG_IDS.map((id, i) => {
        const g = layers[id], [R, vflat] = SPECS[id], q0 = g.userData.q0, cx = id === 'mw' ? 26670 : 0;
        const toSim = C.clone().multiply(new THREE.Matrix4().makeRotationFromQuaternion(q0)).multiply(new THREE.Matrix4().makeScale(LYK, LYK, LYK)).multiply(new THREE.Matrix4().makeTranslation(-cx, 0, 0));
        const ax = new THREE.Vector3(0, 0, 1).applyQuaternion(q0), axisV = new THREE.Vector3(ax.x, -ax.z, ax.y);
        // the same rigid turning as the sky shows (the Milky Way exactly as the Sun goes round), in rad/Myr
        const omega = id === 'mw' ? -MW_VC * KMS_LY_YR / 26670 * 1e6 : -vflat * KMS_LY_YR / (0.6 * R) * 1e6;
        const c = t.cores[i];
        return { id, core: i, parts: g.children.filter((o) => o.isPoints), toSim, axisV, omega, Rc: 1.3 * R * LYK, a: c.a, M: c.M, vflat };
      });
      collider = new GalaxyCollider(rendererRef, t, gals, statePointsMaterial);
      root.add(collider.root);
    } catch (e) { console.error('galaxy collisions off:', e); colliderFail = true; }
    return collider;
  }
  function update(camera, origin, camAbs, focalPx, pixelRatio, W, H) {
    if (T !== lastT) { // the universe moved: new places for everything
      lastT = T;
      for (const s of shows) s.pos = movePos(s.base, s.c[0]);
      for (const l of labels) l.pos = movePos(l.base, l.c[0]);
      for (const g of Object.values(layers)) if (g.userData.base) g.userData.pos = movePos(g.userData.base, g.userData.id);
    }
    const D = Math.hypot(...camAbs) / LY; // camera distance from the Sun, light years
    const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (Math.log(x) - Math.log(a)) / (Math.log(b) - Math.log(a)))); return t * t * (3 - 2 * t); };
    const vis = {
      mw: ss(900, 8000, D) * (1 - ss(1e8, 1e9, D)),
      lg: ss(1500, 12000, D) * (1 - ss(3e8, 3e9, D)),
      web: ss(3e6, 3e7, D) * (1 - ss(3e10, 1.5e11, D)),
      far: ss(8e8, 8e9, D),
      cmb: ss(5e10, 1.2e11, D) * 0.8,
    };
    vis.gal = ss(1.5e6, 1e7, D) * (1 - ss(5e9, 5e10, D));
    vis.galfar = ss(8e8, 8e9, D) * (1 - ss(1e11, 3e11, D));
    vis.mid = ss(2e8, 2e9, D) * (1 - 0.75 * ss(1.4e10, 5e10, D)) * (1 - ss(6e10, 2e11, D)); // seen from far outside it would stand out as a bright ball
    vis.galmid = ss(2e8, 2e9, D) * (1 - ss(2e10, 8e10, D));
    if (lazy.length && (performance.now() - t0 > 4000 || D > 2e8)) lazy.shift()();
    // objects to visit: own fade by the camera's distance from each, in units of its size
    let want = null, anyShow = false;
    for (const s of shows) {
      s.dist = Math.hypot(s.pos[0] - camAbs[0], s.pos[1] - camAbs[1], s.pos[2] - camAbs[2]) / LY;
      const z = s.size;
      s.a = s.neb ? ss(30, 300, D) * (1 - ss(z * 150, z * 1500, s.dist))
        : s.clu ? ss(1e6, 1e7, D) * (1 - ss(z * 25, z * 250, s.dist))
        : s.big ? ss(2e6, 2e7, D) * (1 - ss(z * 8, z * 60, s.dist)) * (0.6 + 0.4 * (1 - ss(z * 0.6, z * 3, s.dist)))
        : ss(1500, 12000, D) * Math.max(vis.lg, 1 - ss(z * 60, z * 600, s.dist)) * (1 - ss(z * 300, z * 3000, s.dist)); // never from inside the Milky Way: the sky map shows them there
      if (s.a > 0.002) { anyShow = true; if (!s.g && (!want || s.dist / z < want.dist / want.size)) want = s; }
      else if (s.g) s.g.visible = false;
    }
    if (want) buildShow(want);
    // close to a galaxy, the superclusters and the web around it step back so the galaxy itself stands out
    let nearGal = Infinity;
    for (const s of shows) if (!s.big && !s.clu && !s.neb && s.a > 0.01) nearGal = Math.min(nearGal, s.dist / s.size);
    const backdrop = 0.12 + 0.88 * ss(4, 80, nearGal);
    // with hundreds of objects, keep at most ~60 built: free the ones far out of sight (rebuilt if you come back)
    if (frameN++ % 30 === 0) {
      const built = shows.filter((s) => s.g);
      if (built.length > 60) {
        built.filter((s) => s.a <= 0.002).sort((p, q) => q.dist / q.size - p.dist / p.size).slice(0, built.length - 60).forEach((s) => {
          root.remove(s.g); s.g.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); s.g = null;
        });
      }
    }
    root.visible = vis.mw + vis.lg + vis.web + vis.far + vis.mid > 0.001 || anyShow;
    if (!root.visible) { for (const l of labels) if (l.vis !== false) { l.el.style.display = 'none'; l.vis = false; } return { D, sky: 1 }; }
    const at = (obj, km) => { obj.position.set(km[0] - origin[0], km[2] - origin[2], -(km[1] - origin[1])); };
    const coll = T > 0 ? lgCollider() : null;
    if (collider) collider.root.visible = false;
    if (coll) { coll.advance(T / 1e6); for (const x of coll.parts) x.pts.material.uniforms.uAlpha.value = 0; }
    for (const [name, g] of Object.entries(layers)) {
      const a = (vis[name] ?? vis.lg) * (['web', 'gal', 'mid', 'galmid'].includes(name) ? backdrop : 1);
      g.visible = a > 0.002;
      if (!g.visible) continue;
      at(g, g.userData.pos || [0, 0, 0]);
      const expands = ['web', 'gal', 'mid', 'galmid', 'far', 'galfar'].includes(name);
      g.scale.setScalar(LY * (expands ? aRatio : 1));
      if (g.userData.mw) { // the Milky Way turns about its centre, with the Sun riding along
        g.quaternion.copy(g.userData.q0).multiply(_zq.setFromAxisAngle(_zA, sunAng));
        const c = rotAxis(MW_C, MW_POLE, sunAng);
        at(g, c); _cl.set(26670 * LY, 0, 0).applyQuaternion(g.quaternion); g.position.sub(_cl);
      } else if (g.userData.q0 && g.userData.spinR) g.quaternion.copy(g.userData.q0).multiply(_zq.setFromAxisAngle(_zA, spinAngle(g.userData.spinR)));
      const gain = EXPOSE * (name === 'mw' ? 0.42 : name === 'web' || name === 'far' || name === 'mid' ? 0.9 : name === 'gal' || name === 'galfar' || name === 'galmid' ? 0.8 : name === 'cmb' ? 1 / EXPOSE : 0.6);
      // an unresolved galaxy must not add up to a blinding square: keep its total light about what its size on screen allows
      let k = 1;
      if (g.userData.n) {
        const dist = Math.max(1, g.position.distanceTo(camera.position)) / LY, f = focalPx / pixelRatio;
        const rpx = g.userData.ext * f / dist, ppx = g.userData.ps * f / dist;
        const sum = g.userData.n * Math.min(1, Math.max(name === 'mw' ? 0.002 : 0.004, ppx * ppx)) * 0.5 * gain;
        k = Math.min(1, (GLARE + GLARE_A * rpx * rpx) / Math.max(sum, 1e-9));
      }
      g.traverse((o) => { const u = o.material?.uniforms; if (!u) return; u.uAlpha.value = a * k * (o.material.blending === THREE.CustomBlending ? 1.6 : gain); if (u.uFocal) { u.uFocal.value = focalPx; u.uPR.value = pixelRatio; } });
      if (coll && LG_IDS.includes(name)) { // its stars are drawn by the collision instead, with the same brightness
        for (const x of coll.parts) if (x.g.id === name) { const u = x.pts.material.uniforms, v = x.src.material.uniforms; u.uAlpha.value = v.uAlpha.value; u.uFocal.value = v.uFocal.value; u.uPR.value = v.uPR.value; }
        g.visible = false;
      }
    }
    if (coll) {
      coll.root.visible = true;
      at(coll.root, rotAxis(MW_C, MW_POLE, sunAng)); // drawn about the Milky Way's centre, where the Sun's orbit has it
      const off = lgTable().at(0, coll.t); // the stars' own moment (they may still be catching up after a jump)
      for (const x of coll.parts) x.pts.material.uniforms.uOff.value.set(off[0], off[1], off[2]);
    }
    for (const s of shows) {
      const g = s.g; if (!g || s.a <= 0.002) continue;
      g.visible = true; at(g, s.pos); g.scale.setScalar(LY);
      if (s.spins) g.quaternion.copy(g.userData.q0).multiply(_zq.setFromAxisAngle(_zA, spinAngle(s.c[6])));
      const gain = EXPOSE * (s.neb ? 0.8 : 0.6), f = focalPx / pixelRatio, dist = Math.max(1e-6, s.dist);
      const rpx = g.userData.ext * f / dist, ppx = g.userData.ps * f / dist;
      // far away a galaxy is a few pixels: draw a thinned-out sample of its points
      const frac = Math.min(1, Math.max(0.05, (rpx / 150) ** 2)), cnt = Math.ceil(g.userData.n * frac);
      g.children[0].geometry.setDrawRange(0, cnt);
      if (g.children[1]) g.children[1].geometry.setDrawRange(0, Math.ceil(g.userData.nd * frac));
      const sum = cnt * Math.min(1, Math.max(0.004, ppx * ppx)) * 0.5 * gain;
      const k = s.big || s.clu ? backdrop * 0.7 : Math.min(1, (GLARE + GLARE_A * rpx * rpx) / Math.max(sum, 1e-9)); // a supercluster is spread out: no glare to limit
      for (const o of g.children) { const u = o.material.uniforms; u.uAlpha.value = s.a * k * (o.material.blending === THREE.CustomBlending ? 1.6 : gain); u.uFocal.value = focalPx; u.uPR.value = pixelRatio; }
    }
    // labels
    // labels: nearest (relative to their size) first; one that would overlap an earlier one waits until there is room
    const cand = [];
    for (const l of labels) {
      let show, pri = 1;
      if (l.c[8]) { const [lo, hi] = l.c[8]; show = D > lo && D < hi; pri = 0.5; }
      else {
        const s = l.show, lim = s?.neb ? 800 : s?.big ? 60 : s?.clu ? 150 : 1200;
        show = !!s && s.a > 0.05 && s.dist > s.size * 1.3 && s.dist < s.size * lim;
        if (show) pri = s.dist / s.size / lim;
      }
      if (show) {
        // in front of the camera by the view-space depth: projected z rounds to 1 at these distances
        _p.set(l.pos[0] - origin[0], l.pos[2] - origin[2], -(l.pos[1] - origin[1])).applyMatrix4(camera.matrixWorldInverse);
        const front = _p.z < 0;
        _p.applyMatrix4(camera.projectionMatrix);
        const x = (_p.x + 1) / 2 * W, y = (1 - _p.y) / 2 * H;
        if (front && x > -40 && x < W + 40 && y > -20 && y < H + 20) { cand.push({ l, x, y, pri }); continue; }
      }
      if (l.vis !== false) { l.el.style.display = 'none'; l.vis = false; }
    }
    cand.sort((p, q) => p.pri - q.pri);
    const placed = [];
    for (const c of cand) {
      const big = c.l.c[5] === 'super' || c.l.c[5] === 'void' || c.l.c[5] === 'universe';
      const w = c.l.c[1].length * (big ? 11 : 6.6) + 10, h = big ? 19 : 15, r = [c.x, c.y - h / 2, c.x + w, c.y + h / 2];
      const free = placed.length < 60 && !placed.some((q) => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1]);
      if (free) { placed.push(r); c.l.el.style.transform = `translate(${c.x.toFixed(1)}px, ${c.y.toFixed(1)}px)`; }
      if (c.l.vis !== free) { c.l.el.style.display = free ? '' : 'none'; c.l.vis = free; }
    }
    return { D, sky: 1 - ss(2500, 30000, D) };
  }
  return { root, update, layers, shows, setRenderer: (r) => { rendererRef = r; }, get colliding() { return !!collider?.root.visible; }, get collider() { return collider; } };
}

// a word for the scale the camera is at
export function scaleName(D) {
  if (D < 0.02) return null;
  if (D < 30) return 'Sąsiedztwo Słońca';
  if (D < 3000) return 'Ramię Oriona Drogi Mlecznej';
  if (D < 4e5) return 'Droga Mleczna (średnica ok. 100 000 lat św.)';
  if (D < 2e7) return 'Grupa Lokalna (ok. 10 mln lat św.)';
  if (D < 3e8) return 'Lokalna Supergromada (Panny)';
  if (D < 4e9) return 'Laniakea (520 mln lat św.)';
  if (D < 6e10) return 'Wielkoskalowa struktura Wszechświata';
  return 'Obserwowalny Wszechświat (średnica 93 mld lat św.)';
}
