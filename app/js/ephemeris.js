// Initial conditions from real ephemerides (Astronomy Engine, VSOP87 / ELP / L1.2)
// All vectors are in the J2000 ecliptic frame, km and km/s, solar-system-barycentric.
import * as A from '../vendor/astronomy.js';
import { AU, DAY, BODIES } from './data.js';
import { add, sub, scale, cross, norm, len, dot } from './vec.js';

const ROT = A.Rotation_EQJ_ECL();
const KMS = AU / DAY; // AU/day -> km/s

function eqjToEcl(v) {
  const r = ROT.rot;
  return [
    r[0][0] * v[0] + r[1][0] * v[1] + r[2][0] * v[2],
    r[0][1] * v[0] + r[1][1] * v[1] + r[2][1] * v[2],
    r[0][2] * v[0] + r[1][2] * v[1] + r[2][2] * v[2],
  ];
}

function stateToKm(s) {
  return {
    pos: eqjToEcl([s.x * AU, s.y * AU, s.z * AU]),
    vel: eqjToEcl([s.vx * KMS, s.vy * KMS, s.vz * KMS]),
  };
}

const ASTRO_BODY = {
  sun: A.Body.Sun, mercury: A.Body.Mercury, venus: A.Body.Venus, earth: A.Body.Earth, mars: A.Body.Mars,
  jupiter: A.Body.Jupiter, saturn: A.Body.Saturn, uranus: A.Body.Uranus, neptune: A.Body.Neptune,
  pluto: A.Body.Pluto, moon: A.Body.Moon,
};

const DEG = Math.PI / 180;

// Pole frame of a body in ecliptic coordinates: P (north pole), Q (ascending node of equator on ICRF equator)
export function poleFrame(raDec) {
  const ra = raDec[0] * DEG, de = raDec[1] * DEG;
  const Peq = [Math.cos(de) * Math.cos(ra), Math.cos(de) * Math.sin(ra), Math.sin(de)];
  let Qeq = cross([0, 0, 1], Peq);
  if (len(Qeq) < 1e-9) Qeq = [1, 0, 0];
  Qeq = norm(Qeq);
  const P = eqjToEcl(Peq), Q = eqjToEcl(Qeq);
  return { P, Q, R: cross(P, Q) };
}

// Orientation of a rotating body: returns { P, PM } (pole and prime-meridian direction)
export function rotationAt(def, frame, daysSinceJ2000) {
  const W = (def.W0 + def.Wd * daysSinceJ2000) * DEG;
  const c = Math.cos(W), s = Math.sin(W);
  return { P: frame.P, PM: add(scale(frame.Q, c), scale(frame.R, s)) };
}

// The Moon's real orientation (IAU WGCCRE 2009, mean Earth / polar axis): pole 1.5 deg from the ecliptic pole
// with the 18.6-year nodal wobble, prime meridian towards the mean Earth direction. Lit and dark sides,
// sunrise times and the permanently shadowed polar craters depend on it.
export function moonRotationAt(d) {
  const T = d / 36525, r = (x) => x * DEG;
  const E = [0, 125.045 - 0.0529921 * d, 250.089 - 0.1059842 * d, 260.008 + 13.0120009 * d, 176.625 + 13.3407154 * d,
    357.529 + 0.9856003 * d, 311.589 + 26.4057084 * d, 134.963 + 13.0649930 * d, 276.617 + 0.3287146 * d,
    34.226 + 1.7484877 * d, 15.134 - 0.1589763 * d, 119.743 + 0.0036096 * d, 239.961 + 0.1643573 * d, 25.053 + 12.9590088 * d].map(r);
  const S = (k) => Math.sin(E[k]), C = (k) => Math.cos(E[k]);
  const ra = 269.9949 + 0.0031 * T - 3.8787 * S(1) - 0.1204 * S(2) + 0.0700 * S(3) - 0.0172 * S(4) + 0.0072 * S(6) - 0.0052 * S(10) + 0.0043 * S(13);
  const dec = 66.5392 + 0.0130 * T + 1.5419 * C(1) + 0.0239 * C(2) - 0.0278 * C(3) + 0.0068 * C(4) - 0.0029 * C(6) + 0.0009 * C(7) + 0.0008 * C(10) - 0.0009 * C(13);
  const W = 38.3213 + 13.17635815 * d - 1.4e-12 * d * d + 3.5610 * S(1) + 0.1208 * S(2) - 0.0642 * S(3) + 0.0158 * S(4) + 0.0252 * S(5)
    - 0.0066 * S(6) - 0.0047 * S(7) - 0.0046 * S(8) + 0.0028 * S(9) + 0.0052 * S(10) + 0.0040 * S(11) + 0.0019 * S(12) - 0.0044 * S(13);
  return rotationAt({ W0: W, Wd: 0 }, poleFrame([ra, dec]), 0);
}

export function daysSinceJ2000(dateMs) {
  return (dateMs - Date.UTC(2000, 0, 1, 12, 0, 0)) / 86400000;
}

// Kepler elements -> state in the given frame (X along node reference, Z along pole)
function keplerState(el, mu, frame) {
  const { a, e } = el;
  const i = el.i * DEG, O = el.node * DEG, w = el.peri * DEG, M = el.M0 * DEG;
  let E = M;
  for (let k = 0; k < 30; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const cosE = Math.cos(E), sinE = Math.sin(E);
  const r = a * (1 - e * cosE);
  const xp = a * (cosE - e), yp = a * Math.sqrt(1 - e * e) * sinE;
  const n = Math.sqrt(mu / (a * a * a));
  const vxp = -a * n * sinE / (1 - e * cosE);
  const vyp = a * n * Math.sqrt(1 - e * e) * cosE / (1 - e * cosE);
  // rotate perifocal -> frame: Rz(O) Rx(i) Rz(w)
  const cO = Math.cos(O), sO = Math.sin(O), ci = Math.cos(i), si = Math.sin(i), cw = Math.cos(w), sw = Math.sin(w);
  const m11 = cO * cw - sO * sw * ci, m12 = -cO * sw - sO * cw * ci;
  const m21 = sO * cw + cO * sw * ci, m22 = -sO * sw + cO * cw * ci;
  const m31 = sw * si, m32 = cw * si;
  const loc = (x, y) => [m11 * x + m12 * y, m21 * x + m22 * y, m31 * x + m32 * y];
  const pl = loc(xp, yp), vl = loc(vxp, vyp);
  const toF = (v) => add(add(scale(frame.Q, v[0]), scale(frame.R, v[1])), scale(frame.P, v[2]));
  void r;
  return { pos: toF(pl), vel: toF(vl) };
}

// Build the initial list of simulated bodies for a given date.
export function initialStates(date) {
  const t = A.MakeTime(date);
  const out = [];
  const byId = {};
  const frames = {};
  for (const def of BODIES) if (def.pole) frames[def.id] = poleFrame(def.pole);

  for (const def of BODIES) {
    let st;
    if (ASTRO_BODY[def.id] !== undefined) {
      st = stateToKm(A.BaryState(ASTRO_BODY[def.id], t));
    } else if (['io', 'europa', 'ganymede', 'callisto'].includes(def.id)) {
      const jm = A.JupiterMoons(t)[def.id];
      const rel = stateToKm(jm);
      const j = byId.jupiter;
      st = { pos: add(j.pos, rel.pos), vel: add(j.vel, rel.vel) };
    } else if (def.elements) {
      const p = byId[def.parent];
      const pdef = BODIES.find((b) => b.id === def.parent);
      const rel = keplerState(def.elements, pdef.GM + def.GM, frames[def.parent]);
      st = { pos: add(p.pos, rel.pos), vel: add(p.vel, rel.vel) };
    } else continue;
    const b = { def, pos: st.pos, vel: st.vel };
    byId[def.id] = b;
    out.push(b);
  }

  // Remove residual barycentre drift
  let M = 0, P = [0, 0, 0], C = [0, 0, 0];
  for (const b of out) { M += b.def.GM; P = add(P, scale(b.vel, b.def.GM)); C = add(C, scale(b.pos, b.def.GM)); }
  const vcm = scale(P, 1 / M), rcm = scale(C, 1 / M);
  for (const b of out) { b.vel = sub(b.vel, vcm); b.pos = sub(b.pos, rcm); }
  void dot;
  return { states: out, frames };
}

// Heliocentric state of a major body at a given date (J2000 ecliptic, km, km/s)
export function helioAt(id, dateMs) {
  return stateToKm(A.HelioState(ASTRO_BODY[id], A.MakeTime(new Date(dateMs))));
}
