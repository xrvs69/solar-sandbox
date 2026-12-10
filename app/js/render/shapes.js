// Irregular shapes for small bodies (asteroids, comet nuclei, collision fragments).
// Bodies smaller than a few hundred km are not pulled round by their own gravity, so they are drawn
// as star-shaped meshes: a union of ellipsoidal lobes (contact binaries such as Arrokoth, 67P,
// Itokawa), an optional equatorial ridge (spinning tops such as Bennu, Ryugu, Didymos), large basins
// (Vesta's Rheasilvia), impact craters and fractal noise. The mesh is normalised to unit mean radius,
// so the body radius used by the physics stays the volume-equivalent radius.
import * as THREE from 'three';

// Shapes of the well-imaged bodies. ax: lobe semi-axes, d: lobe centre offset along x (radius units).
export const SHAPES = {
  arrokoth: { lobes: [[-0.62, 1.0, 0.92, 0.45], [0.78, 0.72, 0.7, 0.5]], noise: 0.04, craters: 3 },
  cg67p: { lobes: [[-0.45, 0.95, 0.8, 0.7], [0.72, 0.62, 0.55, 0.55]], noise: 0.1, craters: 4 },
  itokawa: { lobes: [[-0.45, 0.95, 0.62, 0.52], [0.6, 0.55, 0.5, 0.45]], noise: 0.07, craters: 0, boulders: true },
  eros: { lobes: [[0, 1.75, 0.62, 0.6]], bend: 0.35, noise: 0.06, craters: 18 },
  halley: { lobes: [[-0.35, 1.0, 0.62, 0.6], [0.55, 0.7, 0.55, 0.55]], noise: 0.12, craters: 2 },
  bennu: { top: 0.14, noise: 0.05, craters: 6, boulders: true },
  ryugu: { top: 0.16, noise: 0.05, craters: 6, boulders: true },
  didymos: { top: 0.12, noise: 0.04, craters: 4, boulders: true },
  apophis: { lobes: [[-0.3, 0.95, 0.72, 0.7], [0.45, 0.72, 0.65, 0.62]], noise: 0.06, craters: 4 },
  vesta: { lobes: [[0, 1.06, 1.03, 0.84]], basin: [[0, 0, -1], 0.75, 0.13], noise: 0.025, craters: 25 },
  psyche: { lobes: [[0, 1.2, 1.02, 0.74]], noise: 0.05, craters: 12 },
  pallas: { lobes: [[0, 1.05, 1.0, 0.9]], noise: 0.03, craters: 20 },
  hygiea: { lobes: [[0, 1.0, 1.0, 0.98]], noise: 0.015, craters: 14 },
  ida: { lobes: [[-0.4, 1.2, 0.55, 0.5], [0.6, 0.8, 0.55, 0.5]], bend: 0.2, noise: 0.08, craters: 22 },
  gaspra: { lobes: [[0, 1.6, 0.75, 0.6]], bend: 0.3, noise: 0.09, craters: 14 },
  mathilde: { lobes: [[0, 1.1, 1.0, 0.85]], basin: [[1, 0, 0.2], 0.7, 0.25], noise: 0.05, craters: 10 },
  lutetia: { lobes: [[0, 1.2, 1.0, 0.7]], noise: 0.06, craters: 18 },
  toutatis: { lobes: [[-0.5, 0.9, 0.6, 0.55], [0.7, 0.62, 0.55, 0.5]], noise: 0.07, craters: 4 },
  hektor: { lobes: [[-0.55, 0.85, 0.72, 0.6], [0.6, 0.8, 0.7, 0.6]], noise: 0.05, craters: 8 },
  haumea: { lobes: [[0, 1.45, 1.1, 0.62]], noise: 0.004, craters: 0 },
  tempel1: { lobes: [[0, 1.25, 0.95, 0.85]], noise: 0.08, craters: 6 },
  wild2: { lobes: [[0, 1.1, 0.95, 0.85]], basin: [[0.3, 1, 0.2], 0.5, 0.2], noise: 0.07, craters: 8 },
  hartley2: { lobes: [[-0.6, 0.85, 0.5, 0.5], [0.65, 0.7, 0.55, 0.55]], noise: 0.06, craters: 0 },
  phaethon: { top: 0.08, noise: 0.05, craters: 6 },
};

// ---------------------------------------------------------------- noise
function hash3(x, y, z) { let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
  const s = (t) => t * t * (3 - 2 * t), u = s(xf), v = s(yf), w = s(zf);
  const L = (a, b, t) => a + (b - a) * t;
  const c = (dx, dy, dz) => hash3(xi + dx, yi + dy, zi + dz);
  return L(L(L(c(0, 0, 0), c(1, 0, 0), u), L(c(0, 1, 0), c(1, 1, 0), u), v), L(L(c(0, 0, 1), c(1, 0, 1), u), L(c(0, 1, 1), c(1, 1, 1), u), v), w) * 2 - 1;
}
function fbm(x, y, z, oct = 5) { let a = 0.5, f = 1, s = 0; for (let k = 0; k < oct; k++) { s += a * vnoise(x * f, y * f, z * f); f *= 2.03; a *= 0.5; } return s; }
function rng(seed) { let h = 2166136261; for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; }; }

// distance from the origin to the far surface of an ellipsoid (centre c on x, semi-axes a,b,cc) along n
function lobeHit(n, cx, a, b, c) {
  const ox = -cx / a, dx = n.x / a, dy = n.y / b, dz = n.z / c;
  const A = dx * dx + dy * dy + dz * dz, B = 2 * ox * dx, C = ox * ox - 1;
  const D = B * B - 4 * A * C;
  return D <= 0 ? 0 : (-B + Math.sqrt(D)) / (2 * A);
}

// a procedural spec for bodies without a published shape: elongated, lumpy, cratered
export function randomShape(seed, kind = 'rock') {
  const R = rng(seed);
  const e = kind === 'fragment' ? 0.35 + R() * 0.5 : 0.15 + R() * 0.45; // elongation
  const spec = { lobes: [[0, 1 + e * 0.6, 1 - e * 0.15 + R() * 0.1, 1 - e * 0.35 + R() * 0.1]], noise: kind === 'comet' ? 0.12 : kind === 'fragment' ? 0.16 : 0.08, craters: kind === 'fragment' ? 2 : 6 + (R() * 10 | 0) };
  if (kind === 'comet' && R() < 0.5) spec.lobes = [[-0.4, 0.95, 0.7, 0.65], [0.6, 0.7, 0.6, 0.55]];
  if (kind === 'fragment') { spec.facets = 5 + (R() * 6 | 0); spec.res = [64, 40]; }
  return spec;
}

const CACHE = new Map();
export function shapeGeometry(spec, seed) {
  const key = seed + JSON.stringify(spec);
  if (CACHE.has(key)) return CACHE.get(key);
  const R = rng(seed);
  const [ws, hs] = spec.res || [160, 100];
  const geo = new THREE.SphereGeometry(1, ws, hs);
  const pos = geo.attributes.position, n = new THREE.Vector3();
  const lobes = spec.lobes || [[0, 1, 1, 1]];
  const craters = [];
  for (let k = 0; k < (spec.craters || 0); k++) {
    const d = new THREE.Vector3(R() * 2 - 1, R() * 2 - 1, R() * 2 - 1).normalize();
    craters.push([d, 0.08 + Math.pow(R(), 2.2) * 0.38, 0.25 + R() * 0.2]); // direction, angular radius, depth/diameter-ish
  }
  const facets = [];
  for (let k = 0; k < (spec.facets || 0); k++) facets.push([new THREE.Vector3(R() * 2 - 1, R() * 2 - 1, R() * 2 - 1).normalize(), 0.75 + R() * 0.2]); // fracture planes
  const off = [R() * 100, R() * 100, R() * 100];
  const r = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    n.set(pos.getX(i), pos.getY(i), pos.getZ(i)).normalize();
    let d = 0;
    for (const [cx, a, b, c] of lobes) d = Math.max(d, lobeHit(n, cx, a, b, c));
    if (spec.bend) d *= 1 - spec.bend * 0.25 * (n.y > 0 ? n.x * n.x : 0); // banana / saddle
    if (spec.top) d *= 1 + spec.top * Math.exp(-Math.pow(n.y / 0.22, 2)) - spec.top * 0.45 * Math.abs(n.y); // equatorial ridge
    if (spec.basin) {
      const [dir, size, depth] = spec.basin, bd = new THREE.Vector3(...dir).normalize();
      const t = Math.acos(Math.min(1, n.dot(bd))) / size;
      if (t < 1.25) d *= 1 - depth * (t < 1 ? 1 - t * t : 0) + depth * 0.35 * Math.exp(-Math.pow((t - 1.05) / 0.12, 2));
    }
    for (const [cd, ar, dp] of craters) {
      const t = Math.acos(Math.min(1, n.dot(cd))) / ar;
      if (t < 1.4) d *= 1 - ar * dp * (t < 1 ? 1 - t * t : 0) + ar * dp * 0.4 * Math.exp(-Math.pow((t - 1) / 0.18, 2)); // bowl + raised rim
    }
    for (const [fd, h] of facets) { const c = n.dot(fd); if (c > 0 && d * c > h) d = h / c; } // flat fracture faces on fragments
    const amp = spec.noise ?? 0.06;
    d *= 1 + amp * fbm(n.x * 2.2 + off[0], n.y * 2.2 + off[1], n.z * 2.2 + off[2]) + amp * 0.35 * fbm(n.x * 9 + off[1], n.y * 9 + off[2], n.z * 9 + off[0], 3);
    if (spec.boulders) d *= 1 + 0.025 * Math.max(0, vnoise(n.x * 28 + off[2], n.y * 28, n.z * 28) - 0.35) * 3;
    r[i] = d;
  }
  // normalise to unit volume-equivalent radius: V ∝ mean(r³)
  let m3 = 0; for (let i = 0; i < r.length; i++) m3 += r[i] ** 3;
  const k = 1 / Math.cbrt(m3 / r.length);
  for (let i = 0; i < pos.count; i++) { n.set(pos.getX(i), pos.getY(i), pos.getZ(i)).normalize().multiplyScalar(r[i] * k); pos.setXYZ(i, n.x, n.y, n.z); }
  geo.computeVertexNormals();
  // weld normals across the UV seam and the poles so the mesh shades smoothly
  const map = new Map(), nr = geo.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const key2 = `${pos.getX(i).toFixed(5)},${pos.getY(i).toFixed(5)},${pos.getZ(i).toFixed(5)}`;
    const e = map.get(key2); if (e) e.push(i); else map.set(key2, [i]);
  }
  for (const ids of map.values()) {
    if (ids.length < 2) continue;
    let x = 0, y = 0, z = 0; for (const i of ids) { x += nr.getX(i); y += nr.getY(i); z += nr.getZ(i); }
    const l = Math.hypot(x, y, z) || 1; for (const i of ids) nr.setXYZ(i, x / l, y / l, z / l);
  }
  geo.computeBoundingSphere();
  geo.userData.shared = true;
  CACHE.set(key, geo);
  return geo;
}
