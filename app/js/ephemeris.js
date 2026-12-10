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
