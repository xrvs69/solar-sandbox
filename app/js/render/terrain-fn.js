// The shape of the ground on the Moon, Mercury, Venus and Mars, from the global scale down to pebbles.
//
// Large scale: the real elevation maps (LRO LOLA, MESSENGER, Magellan, MGS MOLA), sampled bicubically, so every
// mountain, crater, volcano and canyon you see in the colour map is also there in 3D, in the same place.
// Below the resolution of the data (a few km) the surface is continued with fractal relief, craters that follow
// the measured size-frequency law, boulders and sand ripples, steered by the surface class maps (crater density,
// dust, sand, fresh ejecta, ice) derived from the same mission data.
//
// The very same functions exist in GLSL (terrain.js, DETAIL_GLSL): the geometry carries the octaves larger than the
// mesh spacing, the fragment shader the smaller ones, so nothing changes shape when the mesh gets finer.
// Everything is a deterministic function of the position on the sphere (metres, body-fixed). Octave wavelengths are
// powers of two; octaves up to FINE_MAX use lattices that repeat every PERIOD metres so the GPU can evaluate them with
// small, precise coordinates relative to an origin snapped to a multiple of PERIOD.
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const PERIOD = 16384; // m
export const FINE_MAX = 64; // m: octaves at or below this wavelength use the periodic lattice

// per-body constants: kMax = log2 of the longest procedural wavelength (just below the map resolution),
// rough = fractal relief, crat = crater density, rock = boulders, ripple = sand ripples, ridge = sharp ridges
export const BODY = {
  moon: { kMax: 10, rough: 0.8, crat: 1.0, rock: 0.5, ripple: 0, ridge: 0.15, seed: 11 },
  mercury: { kMax: 10, rough: 0.85, crat: 0.95, rock: 0.45, ripple: 0, ridge: 0.2, seed: 23 },
  mars: { kMax: 11, rough: 0.7, crat: 0.55, rock: 0.75, ripple: 1, ridge: 0.3, seed: 37 },
  venus: { kMax: 12, rough: 0.55, crat: 0, // the thick atmosphere stops impactors that would make craters under ~2 km: none at the generated scales
    rock: 0, ripple: 0, ridge: 0.6, seed: 53 }, // Venera panoramas: flat plates and fine soil, no rounded boulders
};
// cube faces: normal, u axis, v axis (body frame: x -> lat 0 / lon 0, y -> north pole, lon 90E -> -z)
export const FACES = [
  [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
];
export function faceDir(f, s, t, out) { // s, t in -1..1 -> unit direction
  const F = FACES[f], a = Math.tan(s * Math.PI / 4), b = Math.tan(t * Math.PI / 4);
  const x = F[0][0] + F[1][0] * a + F[2][0] * b, y = F[0][1] + F[1][1] * a + F[2][1] * b, z = F[0][2] + F[1][2] * a + F[2][2] * b;
  const l = Math.hypot(x, y, z); out[0] = x / l; out[1] = y / l; out[2] = z / l; return out;
}
export const K_MIN = -4; // 6 cm: the finest octave the shader draws
export const K_ROCK = 2; // boulders exist at wavelengths of 4 m and below
export const K_CRATER_MIN = 0; // craters down to 1 m cells

// ---------------------------------------------------------------- hashing and noise (mirrored in GLSL)
export function hash(ix, iy, iz, s) {
  let h = Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iy, 0x165667b1) ^ Math.imul(iz, 0x9e3779b1) ^ Math.imul(s, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); h ^= h >>> 15;
  return h >>> 0;
}
const U = 1 / 4294967296;
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
// gradient noise in lattice units; m = lattice mask (period - 1) or -1 (no wrap)
function grad(ix, iy, iz, s, m, fx, fy, fz) {
  const h = hash(ix & m, iy & m, iz & m, s);
  return ((h & 1023) / 511.5 - 1) * fx + (((h >>> 10) & 1023) / 511.5 - 1) * fy + (((h >>> 20) & 1023) / 511.5 - 1) * fz;
}
export function gnoise(x, y, z, s, m) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), fx = x - ix, fy = y - iy, fz = z - iz;
  const u = fade(fx), v = fade(fy), w = fade(fz);
  const a = grad(ix, iy, iz, s, m, fx, fy, fz), b = grad(ix + 1, iy, iz, s, m, fx - 1, fy, fz);
  const c = grad(ix, iy + 1, iz, s, m, fx, fy - 1, fz), d = grad(ix + 1, iy + 1, iz, s, m, fx - 1, fy - 1, fz);
  const e = grad(ix, iy, iz + 1, s, m, fx, fy, fz - 1), f = grad(ix + 1, iy, iz + 1, s, m, fx - 1, fy, fz - 1);
  const g = grad(ix, iy + 1, iz + 1, s, m, fx, fy - 1, fz - 1), hh = grad(ix + 1, iy + 1, iz + 1, s, m, fx - 1, fy - 1, fz - 1);
  const x1 = a + (b - a) * u, x2 = c + (d - c) * u, x3 = e + (f - e) * u, x4 = g + (hh - g) * u;
  const y1 = x1 + (x2 - x1) * v, y2 = x3 + (x4 - x3) * v;
  return y1 + (y2 - y1) * w;
}

// ---------------------------------------------------------------- one octave of relief
// p: lattice coordinates (position / wavelength); returns metres for wavelength lam.
// cls: [crater density, c1, c2, c3] surface classes 0..1; B: body constants; k: octave (lam = 2^k m)
const _o = { h: 0, fresh: 0, rock: 0 };
export function octave(px, py, pz, k, lam, m, cls, B, body) {
  const s = B.seed * 131 + k * 7 + 1000;
  // fractal relief: rms slope grows slowly toward small scales, as measured by laser altimeters
  let amp = B.rough * 0.045 * lam * Math.pow(lam / 64, -0.12);
  let tex = 1;
  if (body === 'mars') tex = 1 - 0.55 * cls[1]; // dust mantles smooth the small-scale relief
  else if (body === 'moon' || body === 'mercury') tex = 1 - 0.15 * cls[1];
  else if (body === 'venus') tex = 0.7 + 0.9 * cls[2] + 0.4 * cls[1]; // tessera and rough flows
  let n = gnoise(px, py, pz, s, m);
  const rg = B.ridge * (body === 'venus' ? 0.4 + cls[2] : 1);
  if (rg > 0) { const r = 1 - Math.abs(gnoise(px, py, pz, s + 1, m)); n = n * (1 - rg) + (r * r - 0.45) * rg; }
  let h = amp * tex * n;
  _o.fresh = 0; _o.rock = 0;
  // craters: at most one per cell, centre jittered, radius up to a third of the cell
  if (k >= K_CRATER_MIN && k <= B.kMax) {
    const dens = B.crat * cls[0] * (k > 6 ? 0.55 : 0.45 + 0.02 * k);
    if (dens > 0.001) h += craters(px, py, pz, s + 3, m, dens, lam);
  }
  // boulders: rounded blocks, densest on fresh ejecta and bare rock, buried under dust and sand
  if (k <= K_ROCK && k >= -2) {
    let rd = B.rock;
    if (body === 'mars') rd *= (1 - 0.8 * cls[1]) * (1 - 0.6 * cls[2]) * (1 - cls[3]);
    else if (body === 'moon' || body === 'mercury') rd *= 0.35 + 2.0 * cls[2];
    else if (body === 'venus') rd *= 0.6 + 0.6 * cls[1];
    rd += _o.fresh * 1.5; // blocks around fresh craters
    if (rd > 0.001) h += rocks(px, py, pz, s + 5, m, Math.min(0.85, rd * (0.35 + 0.08 * (2 - k))), lam);
  }
  return h;
}

// returns height in metres; sets _o.fresh (0..1 fresh-ejecta strength at this point)
function craters(px, py, pz, s, m, dens, lam) {
  const bx = Math.floor(px - 0.25), by = Math.floor(py - 0.25), bz = Math.floor(pz - 0.25);
  let h = 0;
  for (let dz = -1; dz <= 0; dz++) for (let dy = -1; dy <= 0; dy++) for (let dx = -1; dx <= 0; dx++) {
    const cx = bx + 1 + dx, cy = by + 1 + dy, cz = bz + 1 + dz;
    const hh = hash(cx & m, cy & m, cz & m, s);
    const wv = (dens - (hh & 65535) / 65536) / 0.04; if (wv <= 0) continue; const w = wv < 1 ? wv * wv * (3 - 2 * wv) : 1; // fades in as the density rises: no seams along the class map
    const h2 = hash(cx & m, cy & m, cz & m, s + 17);
    const ox = cx + 0.25 + 0.5 * ((h2 & 1023) / 1024), oy = cy + 0.25 + 0.5 * (((h2 >>> 10) & 1023) / 1024), oz = cz + 0.25 + 0.5 * (((h2 >>> 20) & 1023) / 1024);
    const r = 0.1 + 0.15 * ((hh >>> 16) & 255) / 256; // radius in cells
    const d = Math.sqrt((px - ox) ** 2 + (py - oy) ** 2 + (pz - oz) ** 2) / r;
    if (d > 2.0) continue;
    const age = ((hh >>> 24) & 255) / 256; // 0 fresh .. 1 degraded
    const depth = r * lam * 2 * (0.2 - 0.15 * age); // d/D 0.2 fresh .. 0.05 old
    // bowl with zero slope at the rim and ejecta that start and end smoothly: no creases for the shading to catch
    const u = d < 1 ? 1 - d * d : 0;
    const p = -u * u * (1 - 0.5 * age);
    const fo = 1 - sstep(1.6, 2.0, d);
    const rim = (0.22 - 0.16 * age) * Math.exp(-(((d - 1) / (0.25 + 0.3 * age)) ** 2)) * fo;
    const ej = (0.06 - 0.05 * age) * Math.exp(-Math.abs(d - 1) * 2.5) * sstep(0.85, 1.15, d) * (1 - sstep(1.6, 2.0, d));
    h += w * depth * (p + rim + ej);
    if (age < 0.25) _o.fresh = Math.max(_o.fresh, w * (1 - age * 4) * (d < 1.2 ? 1 : Math.exp(-(d - 1.2) * 2)) * fo);
  }
  return h;
}

function rocks(px, py, pz, s, m, dens, lam) {
  const bx = Math.floor(px - 0.25), by = Math.floor(py - 0.25), bz = Math.floor(pz - 0.25);
  let h = 0;
  for (let dz = -1; dz <= 0; dz++) for (let dy = -1; dy <= 0; dy++) for (let dx = -1; dx <= 0; dx++) {
    const cx = bx + 1 + dx, cy = by + 1 + dy, cz = bz + 1 + dz;
    const hh = hash(cx & m, cy & m, cz & m, s);
    const wv = (dens - (hh & 65535) / 65536) / 0.04; if (wv <= 0) continue; const w = wv < 1 ? wv * wv * (3 - 2 * wv) : 1; // fades in as the density rises: no seams along the class map
    const h2 = hash(cx & m, cy & m, cz & m, s + 29);
    const ox = cx + 0.25 + 0.5 * ((h2 & 1023) / 1024), oy = cy + 0.25 + 0.5 * (((h2 >>> 10) & 1023) / 1024), oz = cz + 0.25 + 0.5 * (((h2 >>> 20) & 1023) / 1024);
    const r = 0.08 + 0.17 * ((hh >>> 16) & 255) / 256;
    const ex = (px - ox) / r, ey = (py - oy) / r, ez = (pz - oz) / r;
    // slightly angular: the distance is warped by the rock's own hash
    const q = ex * ex + ey * ey + ez * ez + 0.25 * (((hh >>> 24) & 255) / 256 - 0.5) * (ex * ey - ey * ez);
    if (q >= 1) continue;
    const top = r * lam * (0.55 + 0.4 * (((h2 >>> 30) & 3) / 3));
    h = Math.max(h, w * top * Math.sqrt(1 - q) * sstep(1, 0.85, q));
  }
  return h;
}

// ---------------------------------------------------------------- whole-surface sampling
export class TerrainFn {
  // dem: { w, h, lo, step, data: Uint16Array }, aux: { w, h, data: Uint8Array RGBA }
  constructor(body, R, dem, aux) {
    this.body = body; this.R = R; this.dem = dem; this.aux = aux; this.B = BODY[body]; this.exag = 1;
    this.cls = [0, 0, 0, 0];
  }
  // bicubic (Catmull-Rom) elevation in km at longitude/latitude (radians)
  demKm(lat, lon) {
    const D = this.dem, w = D.w, h = D.h, q = D.data;
    const fx = (lon / (2 * Math.PI) + 0.5) * w - 0.5, fy = (0.5 - lat / Math.PI) * h - 0.5;
    const ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
    const wx = cr(tx), wy = cr(ty);
    let s = 0;
    for (let j = 0; j < 4; j++) {
      const y = Math.min(h - 1, Math.max(0, iy - 1 + j)), r = y * w;
      let row = 0;
      for (let i = 0; i < 4; i++) row += wx[i] * q[r + (((ix - 1 + i) % w) + w) % w];
      s += wy[j] * row;
    }
    return D.lo + s * D.step;
  }
  classesAt(lat, lon, out = this.cls) {
    const A = this.aux, w = A.w, h = A.h, d = A.data;
    const fx = (lon / (2 * Math.PI) + 0.5) * w - 0.5, fy = Math.min(h - 1.001, Math.max(0, (0.5 - lat / Math.PI) * h - 0.5));
    const ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
    const x0 = ((ix % w) + w) % w, x1 = (x0 + 1) % w, y1 = Math.min(h - 1, iy + 1);
    for (let c = 0; c < 4; c++) {
      const a = d[(iy * w + x0) * 4 + c], b = d[(iy * w + x1) * 4 + c], e = d[(y1 * w + x0) * 4 + c], f = d[(y1 * w + x1) * 4 + c];
      out[c] = ((a * (1 - tx) + b * tx) * (1 - ty) + (e * (1 - tx) + f * tx) * ty) / 255;
    }
    return out;
  }
  // procedural relief in metres at a point on the sphere (metres, body-fixed) for octaves kMin..kMax
  detail(x, y, z, kMin, cls) {
    const B = this.B;
    let h = 0; this.lastFine = 0;
    for (let k = B.kMax; k >= kMin; k--) {
      const lam = 2 ** k, fine = lam <= FINE_MAX, m = fine ? Math.round(PERIOD / lam) - 1 : -1;
      const o = octave(x / lam, y / lam, z / lam, k, lam, m, cls, B, this.body);
      h += o; if (k === kMin) this.lastFine = o; // the finest octave alone: chunks fade it in with distance (no popping)
    }
    if (this.body === 'mars' && kMin <= 3 && cls[2] > 0.02) h += ripples(x, y, z, cls[2], Math.max(kMin, -1));
    return h;
  }
  // total height (km above the reference sphere) at a unit direction; kMin = finest octave included
  heightKm(dx, dy, dz, kMin) {
    const lat = Math.asin(Math.max(-1, Math.min(1, dy))), lon = Math.atan2(-dz, dx);
    const cls = this.classesAt(lat, lon);
    const Rm = this.R * 1000;
    return this.demKm(lat, lon) * this.exag + this.detail(dx * Rm, dy * Rm, dz * Rm, kMin, cls) / 1000;
  }
}
function cr(t) { // Catmull-Rom weights
  const t2 = t * t, t3 = t2 * t;
  return [-0.5 * t3 + t2 - 0.5 * t, 1.5 * t3 - 2.5 * t2 + 1, -1.5 * t3 + 2 * t2 + 0.5 * t, 0.5 * t3 - 0.5 * t2];
}
// wind ripples and small dunes in dark sand (Mars): crests run roughly north-south, warped by noise.
// Two sets of planar waves along the body x and z axes, weighted by how east-west each axis is here, keep the
// pattern periodic on the lattice (see PERIOD) so the GPU draws exactly the same ripples.
export function ripples(x, y, z, sand, kMin) {
  const hz = Math.hypot(x, z) || 1, ex = -z / hz, ez = x / hz, wx = ex * ex, wz = ez * ez;
  let h = 0;
  for (let k = 3; k >= kMin; k--) {
    const lam = 2 ** k, L = lam * 4, m = Math.round(PERIOD / L) - 1;
    const w = gnoise(x / L, y / L, z / L, 77 + k, m) * 5;
    const c1 = 0.5 + 0.5 * Math.sin(x / lam * 2 * Math.PI + w), c2 = 0.5 + 0.5 * Math.sin(z / lam * 2 * Math.PI + w);
    const c = wx * c1 * c1 + wz * c2 * c2;
    h += sand * lam * 0.06 * (c - 0.33) * (k === 3 ? 0.7 : 1);
  }
  return h;
}
