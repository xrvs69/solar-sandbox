// Fast / Kepler time-warp modes against the ephemeris: node tools/test-fast.mjs [years] [planetsToo]
// Moons ride on Kepler orbits around their planet (fast mode); with planetsToo=1 the planets do too around the Sun
// (the mode used for years per second). Prints the position error of each body after the run.
import { initialStates } from '../app/js/ephemeris.js';
import { Simulation } from '../app/js/physics.js';
import { sub, len } from '../app/js/vec.js';
globalThis.performance ??= { now: () => Date.now() };
const years = +process.argv[2] || 10, planetsToo = process.argv[3] === '1';
const d0 = new Date('2026-12-03T00:00:00Z');
const { states } = initialStates(d0);
const sim = new Simulation();
sim.setBodies(states.map((s) => ({ id: s.def.id, GM: s.def.GM, radius: s.def.radius, pos: s.pos, vel: s.vel, parent: s.def.parent })));
const idx = (id) => sim.bodies.findIndex((b) => b.id === id);
const pairs = [];
for (const b of sim.bodies) {
  if (b.parent && b.parent !== 'sun') pairs.push([b.index, idx(b.parent)]);
  else if (planetsToo && b.id !== 'sun') pairs.push([b.index, idx('sun')]);
}
sim.setKepler(pairs);
const total = years * 365.25 * 86400, frame = total / 600; // like 10 s of 60 fps
const t0 = Date.now();
let done = 0;
while (done < total - 1) done += sim.advance(Math.min(frame, total - done), 1e9);
console.log(`${years} years, ${planetsToo ? 'planets and moons' : 'moons'} on Kepler orbits, runtime ${Date.now() - t0} ms`);
const end = initialStates(new Date(d0.getTime() + total * 1000)).states;
const S = sim.snapshot();
for (const b of S) {
  const ref = end.find((e) => e.def.id === b.id); if (!ref) continue;
  const pd = ref.def.parent && ref.def.parent !== 'sun' ? end.find((e) => e.def.id === ref.def.parent) : end.find((e) => e.def.id === 'sun');
  const sp = S.find((x) => x.id === pd.def.id);
  const rel = b.id === 'sun' ? '' : ` rel. to ${pd.def.id} ${(len(sub(sub(b.pos, sp.pos), sub(ref.pos, pd.pos))) / len(sub(ref.pos, pd.pos)) * 100).toFixed(2)} % of the distance`;
  console.log(b.id.padEnd(10), 'err km', len(sub(b.pos, ref.pos)).toExponential(2), rel);
}
