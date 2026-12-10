import { initialStates } from '../app/js/ephemeris.js';
import { Simulation } from '../app/js/physics.js';
import { sub, len } from '../app/js/vec.js';
globalThis.performance ??= { now: () => Date.now() };
const d0 = new Date('2026-12-03T00:00:00Z');
const { states } = initialStates(d0);
const sim = new Simulation();
sim.setBodies(states.map(s => ({ id: s.def.id, GM: s.def.GM, radius: s.def.radius, pos: s.pos, vel: s.vel })));
const days = +process.argv[2] || 365;
const t0 = Date.now();
let done = 0; const total = days * 86400;
while (done < total) done += sim.advance(Math.min(86400, total - done), 1e9);
console.log('runtime ms', Date.now() - t0, 'bodies', sim.n);
const end = initialStates(new Date(d0.getTime() + total * 1000)).states;
const S = sim.snapshot();
for (const b of S) {
  const ref = end.find(e => e.def.id === b.id); if (!ref) continue;
  const err = len(sub(b.pos, ref.pos));
  let rel = '';
  const pd = ref.def.parent ? end.find(e => e.def.id === ref.def.parent) : null;
  if (pd) { const sp = S.find(x => x.id === ref.def.parent); rel = ' relErr ' + len(sub(sub(b.pos, sp.pos), sub(ref.pos, pd.pos))).toFixed(0); }
  console.log(b.id.padEnd(10), 'err km', err.toExponential(2), rel);
}
