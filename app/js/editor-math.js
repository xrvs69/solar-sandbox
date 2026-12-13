// Pure maths behind the object property editor: orbital elements <-> state vectors in a chosen reference
// frame, composition -> density, rotation axes. Units: km, s, GM in km^3/s^2, angles in degrees.
import { add, sub, scale, cross, norm, len, dot } from './vec.js';

const DEG = Math.PI / 180, TAU = 2 * Math.PI;
const wrap360 = (x) => ((x % 360) + 360) % 360;

// reference frame: P = pole (z), Q = reference direction (x), R = P x Q (y)
export const ECLIPTIC = { P: [0, 0, 1], Q: [1, 0, 0], R: [0, 1, 0] };
export function frameFromPole(P) {
  P = norm(P);
  let Q = cross([0, 0, 1], P); // ascending node of the equator on the ecliptic
  if (len(Q) < 1e-9) Q = [1, 0, 0];
  Q = norm(Q);
  return { P, Q, R: cross(P, Q) };
}
const toF = (f, v) => [dot(v, f.Q), dot(v, f.R), dot(v, f.P)];
const fromF = (f, v) => add(add(scale(f.Q, v[0]), scale(f.R, v[1])), scale(f.P, v[2]));

// Classical elements of a relative state. Degenerate angles (circular or equatorial orbit) come out as 0 and the
// position is carried by the remaining angle, so elementsToState(stateToElements(x)) returns x.
export function stateToElements(r0, v0, mu, f = ECLIPTIC) {
  const r = toF(f, r0), v = toF(f, v0);
  const rl = len(r), v2 = dot(v, v);
  const h = cross(r, v), hl = len(h);
  if (!(hl > 0) || !(mu > 0)) return null;
  const ev = scale(sub(scale(r, v2 - mu / rl), scale(v, dot(r, v))), 1 / mu);
  const e = len(ev);
  const energy = v2 / 2 - mu / rl;
  const a = -mu / (2 * energy);
  const inc = Math.acos(Math.max(-1, Math.min(1, h[2] / hl)));
  const nv = [-h[1], h[0], 0], nl = len(nv);
  const node = nl > 1e-12 * hl ? Math.atan2(nv[1], nv[0]) : 0;
  const nodeDir = [Math.cos(node), Math.sin(node), 0];
  const hn = scale(h, 1 / hl), inPlane = cross(hn, nodeDir); // 90 deg ahead of the node in the orbital plane
  const ang = (u) => Math.atan2(dot(u, inPlane), dot(u, nodeDir));
  const lat = ang(r); // argument of latitude
  let peri = 0, nu = lat;
  if (e > 1e-9) { peri = ang(ev); nu = lat - peri; }
  let M;
  if (e < 1) {
    const E = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(nu / 2), Math.sqrt(1 + e) * Math.cos(nu / 2));
    M = E - e * Math.sin(E);
  } else {
    const H = 2 * Math.atanh(Math.sqrt((e - 1) / (e + 1)) * Math.tan(nu / 2));
    M = e * Math.sinh(H) - H;
  }
  const period = energy < 0 ? TAU * Math.sqrt(a ** 3 / mu) : Infinity;
  return { a, e, i: inc / DEG, node: wrap360(node / DEG), peri: wrap360(peri / DEG), M: e < 1 ? wrap360(M / DEG) : M / DEG, period,
    rp: a * (1 - e), ra: e < 1 ? a * (1 + e) : Infinity };
}

export function elementsToState(el, mu, f = ECLIPTIC) {
  const { a, e } = el;
  const i = el.i * DEG, O = el.node * DEG, w = el.peri * DEG, M = el.M * DEG;
  let xp, yp, vxp, vyp;
  if (e < 1) {
    let E = e > 0.8 ? Math.PI : M;
    for (let k = 0; k < 60; k++) { const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E)); E -= d; if (Math.abs(d) < 1e-14) break; }
    const c = Math.cos(E), s = Math.sin(E), n = Math.sqrt(mu / (a * a * a)), q = Math.sqrt(1 - e * e), den = 1 - e * c;
    xp = a * (c - e); yp = a * q * s; vxp = -a * n * s / den; vyp = a * n * q * c / den;
  } else { // hyperbola: a < 0
    let H = Math.asinh(M / e);
    for (let k = 0; k < 60; k++) { const d = (e * Math.sinh(H) - H - M) / (e * Math.cosh(H) - 1); H -= d; if (Math.abs(d) < 1e-14) break; }
    const A = -a, c = Math.cosh(H), s = Math.sinh(H), n = Math.sqrt(mu / (A * A * A)), q = Math.sqrt(e * e - 1), den = e * c - 1;
    xp = A * (e - c); yp = A * q * s; vxp = -A * n * s / den; vyp = A * n * q * c / den;
  }
  const cO = Math.cos(O), sO = Math.sin(O), ci = Math.cos(i), si = Math.sin(i), cw = Math.cos(w), sw = Math.sin(w);
  const m11 = cO * cw - sO * sw * ci, m12 = -cO * sw - sO * cw * ci;
  const m21 = sO * cw + cO * sw * ci, m22 = -sO * sw + cO * cw * ci;
  const m31 = sw * si, m32 = cw * si;
  const loc = (x, y) => [m11 * x + m12 * y, m21 * x + m22 * y, m31 * x + m32 * y];
  return { pos: fromF(f, loc(xp, yp)), vel: fromF(f, loc(vxp, vyp)) };
}

// ---- composition: mass fractions of four material groups and their (uncompressed) densities in g/cm^3
export const COMP = [
  { k: 'fe', name: 'Żelazo i nikiel', rho: 7.9, c: '#b8a99a' },
  { k: 'si', name: 'Skały krzemianowe', rho: 3.3, c: '#c0794a' },
  { k: 'ice', name: 'Woda i lody', rho: 0.95, c: '#8fd0ff' },
  { k: 'gas', name: 'Wodór i hel', rho: 0.25, c: '#f2d48a' },
];
// literature estimates of bulk composition (heavy-element fractions of the giants after Guillot 2005, Helled 2020)
const KNOWN = {
  mercury: { fe: 0.68, si: 0.32 }, venus: { fe: 0.31, si: 0.69 }, earth: { fe: 0.32, si: 0.67, ice: 0.01 }, mars: { fe: 0.24, si: 0.76 },
  moon: { fe: 0.02, si: 0.98 }, io: { fe: 0.2, si: 0.8 }, europa: { fe: 0.1, si: 0.82, ice: 0.08 }, ganymede: { fe: 0.08, si: 0.46, ice: 0.46 },
  callisto: { fe: 0.05, si: 0.45, ice: 0.5 }, titan: { fe: 0.05, si: 0.5, ice: 0.45 }, enceladus: { si: 0.6, ice: 0.4 }, triton: { si: 0.7, ice: 0.3 },
  pluto: { si: 0.66, ice: 0.34 }, charon: { si: 0.6, ice: 0.4 }, ceres: { si: 0.73, ice: 0.27 }, mimas: { si: 0.3, ice: 0.7 }, tethys: { si: 0.06, ice: 0.94 },
  dione: { si: 0.46, ice: 0.54 }, rhea: { si: 0.35, ice: 0.65 }, iapetus: { si: 0.2, ice: 0.8 },
  jupiter: { si: 0.03, ice: 0.06, gas: 0.91 }, saturn: { si: 0.06, ice: 0.12, gas: 0.82 }, uranus: { si: 0.25, ice: 0.6, gas: 0.15 }, neptune: { si: 0.25, ice: 0.62, gas: 0.13 },
};
export function defaultComp(b, rho) {
  const k = KNOWN[b.def?.id];
  if (k) return { known: true, ...fillComp(k) };
  if (b.def?.type === 'comet') return fillComp({ si: 0.25, ice: 0.75 });
  if (rho > 5) return fillComp({ fe: 0.4, si: 0.6 });
  if (rho > 2.6) return fillComp({ fe: 0.15, si: 0.85 });
  if (rho > 1.4) return fillComp({ si: 0.55, ice: 0.45 });
  return fillComp({ si: 0.05, ice: 0.15, gas: 0.8 });
}
function fillComp(o) { const r = {}; for (const c of COMP) r[c.k] = o[c.k] || 0; return r; }
// mixture density (mass fractions add as specific volumes)
export function mixRho(comp) { let v = 0, m = 0; for (const c of COMP) { v += (comp[c.k] || 0) / c.rho; m += comp[c.k] || 0; } return m > 0 ? m / v : 1; }
// change one fraction and rescale the others so everything still adds to 1
export function setFraction(comp, key, val) {
  val = Math.max(0, Math.min(1, val));
  const rest = COMP.filter((c) => c.k !== key), sum = rest.reduce((s, c) => s + (comp[c.k] || 0), 0);
  const out = { ...comp, [key]: val };
  for (const c of rest) out[c.k] = sum > 1e-9 ? (comp[c.k] || 0) / sum * (1 - val) : (1 - val) / rest.length;
  return out;
}

// spin axis tilted by `tilt` degrees from the normal N, keeping the azimuth of the current axis around N
export function tiltAxis(N, P, tilt) {
  N = norm(N);
  let u = sub(P, scale(N, dot(P, N)));
  if (len(u) < 1e-9) { u = cross(N, [1, 0, 0]); if (len(u) < 1e-9) u = cross(N, [0, 1, 0]); }
  u = norm(u);
  const t = tilt * DEG;
  return norm(add(scale(N, Math.cos(t)), scale(u, Math.sin(t))));
}
export function spinBasis(P) {
  let Q = cross([0, 0, 1], P);
  if (len(Q) < 1e-9) Q = [1, 0, 0];
  Q = norm(Q);
  return { Q, R: cross(P, Q) };
}
export const angleDeg = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(norm(a), norm(b))))) / DEG;
