// N-body gravity with a 4th-order symplectic (Yoshida) integrator and adaptive sub-stepping
// for close encounters. Units: km, s, GM in km^3/s^2. Double precision throughout.

const CBRT2 = Math.cbrt(2);
const W1 = 1 / (2 - CBRT2), W0 = -CBRT2 / (2 - CBRT2);
const C = [W1 / 2, (W0 + W1) / 2, (W0 + W1) / 2, W1 / 2];
const D = [W1, W0, W1];

export class Simulation {
  constructor() {
    this.bodies = [];
    this.n = 0;
    this.maxDt = 240;
    this.collisions = true;
    this.onCheck = null; // () => true stops advance() early
    this.onCollision = null; // (big, small, info) => void   (called before merging)
    this.minTau2 = Infinity;
    this._alloc(0);
  }

  _alloc(n) {
    for (const k of ['px', 'py', 'pz', 'vx', 'vy', 'vz', 'ax', 'ay', 'az', 'gm', 'rad', 'crad', 'soft']) this[k] = new Float64Array(n);
    this.ghost = new Uint8Array(n);
    this.bh = new Uint8Array(n);
    this.kep = new Uint8Array(n); this.kepList = []; // fast mode: satellites carried on Kepler orbits around their primary
  }
  // Fast mode for high time warp: each [i, primary] pair moves on an exact two-body (Kepler) orbit relative to its
  // primary instead of being integrated, so the step is set by the planets around the star, not by the fastest moon.
  setKepler(pairs) {
    this.kep.fill(0); this._lN = -1;
    const ok = pairs.filter(([i, p]) => i < this.n && p < this.n && i !== p && !this.ghost[i]);
    for (const [i] of ok) this.kep[i] = 1;
    // primaries before their satellites (a planet of the second star of a binary rides on that star)
    const depth = (i, d = 0) => { const e = ok.find((q) => q[0] === i); return e && d < 8 ? depth(e[1], d + 1) : d; };
    this.kepList = ok.map((q) => [q[0], q[1], depth(q[0])]).sort((a, b) => a[2] - b[2]);
    this.minTau2 = Infinity;
  }

  setBodies(list) {
    this.bodies = list;
    this.n = list.length;
    this._alloc(this.n);
    list.forEach((b, i) => {
      this.px[i] = b.pos[0]; this.py[i] = b.pos[1]; this.pz[i] = b.pos[2];
      this.vx[i] = b.vel[0]; this.vy[i] = b.vel[1]; this.vz[i] = b.vel[2];
      this.gm[i] = b.GM; this.rad[i] = b.radius; b.index = i;
      // collision radius: black holes swallow at the photon sphere/ISCO scale
      // black holes capture whatever comes within 4GM/c^2 = 2 r_s (the periapsis of the marginally bound parabolic orbit)
      this.crad[i] = b.blackHole ? b.radius * 2 : b.tde ? 0 : b.radius; // a star being torn apart is a gas cloud, not a hard sphere
      this.bh[i] = b.blackHole ? 1 : 0;
      // a star is not a point mass: inside it the enclosed mass falls off, so close passes use a softened
      // potential (about half the Sun's mass lies within a quarter of its radius)
      // (and a lighter black hole can fly straight through a planet: inside it only the enclosed mass pulls)
      this.soft[i] = b.blackHole || b.track ? 0 : b.radius * (b.star ? 0.5 : 0.8);
      this.ghost[i] = b.track ? 1 : 0; this.kepList = []; // kinematic (real-trajectory) bodies: no collisions, no step-size limit
    });
  }

  snapshot() {
    return this.bodies.map((b, i) => Object.assign(b, {
      pos: [this.px[i], this.py[i], this.pz[i]],
      vel: [this.vx[i], this.vy[i], this.vz[i]],
      GM: this.gm[i], radius: this.rad[i],
    }));
  }

  addBody(b) { const list = this.snapshot(); list.push(b); this.setBodies(list); }
  addBodies(arr) { const list = this.snapshot(); list.push(...arr); this.setBodies(list); }
  removeBody(b) { this.setBodies(this.snapshot().filter((x) => x !== b)); }
  refresh() { this.setBodies(this.bodies); } // push edited body objects (pos/vel/GM/radius) into the arrays

  pos(i) { return [this.px[i], this.py[i], this.pz[i]]; }
  vel(i) { return [this.vx[i], this.vy[i], this.vz[i]]; }

  // Index lists rebuilt when the body set or the Kepler set changes: `act` feel and exert gravity (everything that is not
  // kinematic or on a Kepler orbit), `mov` are moved by the integrator (everything not on a Kepler orbit). With 120 bodies
  // of which ~90 are probes on real trajectories, looping over the short lists makes a step several times cheaper.
  _lists() {
    if (this._lN === this.n && this._lK === this.kepList) return;
    const act = [], mov = [];
    for (let i = 0; i < this.n; i++) { if (!this.kep[i]) { mov.push(i); if (!this.ghost[i]) act.push(i); } }
    this._act = Int32Array.from(act); this._mov = Int32Array.from(mov); this._lN = this.n; this._lK = this.kepList;
  }

  _accel() {
    const { px, py, pz, ax, ay, az, gm, crad, soft, bh } = this;
    this._lists();
    const A = this._act, m = A.length;
    for (let k = 0; k < m; k++) { const i = A[k]; ax[i] = 0; ay[i] = 0; az[i] = 0; }
    let hit = null, tau2 = Infinity;
    for (let a = 0; a < m; a++) {
      const i = A[a];
      const xi = px[i], yi = py[i], zi = pz[i], gi = gm[i], ri = crad[i], si = soft[i];
      let axi = 0, ayi = 0, azi = 0;
      for (let b = a + 1; b < m; b++) {
        const j = A[b];
        const dx = px[j] - xi, dy = py[j] - yi, dz = pz[j] - zi;
        const r2 = dx * dx + dy * dy + dz * dz;
        const rs = ri + crad[j];
        // a black hole does not "hit" a body larger than its capture zone: it sinks into it and eats it from
        // inside (handled as accretion in the app); only a body small enough to fit inside 2 r_s is swallowed at once
        if (r2 < rs * rs && this.collisions && rs > 0 && !(bh[i] !== bh[j] && (bh[i] ? crad[j] > ri : ri > crad[j]))) (hit ||= []).push([i, j]);
        const r = Math.sqrt(r2);
        const sj = si > soft[j] ? si : soft[j];
        const inv = r < sj ? 1 / (sj * sj * sj) : 1 / (r2 * r); // inside a star's core: uniform-sphere force, exact point mass outside
        const re = r < sj ? sj : r, t2 = re * re * re / (gi + gm[j]);
        if (t2 < tau2) tau2 = t2;
        const fi = gm[j] * inv, fj = gi * inv;
        axi += dx * fi; ayi += dy * fi; azi += dz * fi;
        ax[j] -= dx * fj; ay[j] -= dy * fj; az[j] -= dz * fj;
      }
      ax[i] += axi; ay[i] += ayi; az[i] += azi;
    }
    this.minTau2 = tau2;
    return hit;
  }

  _drift(dt) {
    const { px, py, pz, vx, vy, vz } = this, M = this._mov;
    for (let k = 0; k < M.length; k++) { const i = M[k]; px[i] += vx[i] * dt; py[i] += vy[i] * dt; pz[i] += vz[i] * dt; }
  }

  _kick(dt) {
    const { vx, vy, vz, ax, ay, az } = this, A = this._act;
    for (let k = 0; k < A.length; k++) { const i = A[k]; vx[i] += ax[i] * dt; vy[i] += ay[i] * dt; vz[i] += az[i] * dt; }
  }

  step(dt) {
    let hits = null;
    this._lists();
    this._drift(C[0] * dt);
    for (let k = 0; k < 3; k++) {
      const h = this._accel();
      if (h) hits = h;
      this._kick(D[k] * dt);
      this._drift(C[k + 1] * dt);
    }
    if (hits) this._resolve(hits);
  }

  _resolve(pairs) {
    const removed = new Set();
    for (const [a0, b0] of pairs) {
      if (removed.has(a0) || removed.has(b0)) continue;
      const big = this.gm[a0] >= this.gm[b0] ? a0 : b0;
      const small = big === a0 ? b0 : a0;
      const B = this.bodies[big], S = this.bodies[small];
      const m1 = this.gm[big], m2 = this.gm[small], M = m1 + m2;
      const info = {
        vrel: Math.hypot(this.vx[small] - this.vx[big], this.vy[small] - this.vy[big], this.vz[small] - this.vz[big]),
        point: [(this.px[big] * this.rad[small] + this.px[small] * this.rad[big]) / (this.rad[big] + this.rad[small]),
          (this.py[big] * this.rad[small] + this.py[small] * this.rad[big]) / (this.rad[big] + this.rad[small]),
          (this.pz[big] * this.rad[small] + this.pz[small] * this.rad[big]) / (this.rad[big] + this.rad[small])],
        bigPos: this.pos(big), smallPos: this.pos(small), bigVel: this.vel(big), smallVel: this.vel(small),
        m1, m2, r1: this.rad[big], r2: this.rad[small],
      };
      for (const k of ['p', 'v']) for (const c of ['x', 'y', 'z']) {
        const arr = this[k + c];
        arr[big] = (arr[big] * m1 + arr[small] * m2) / M;
      }
      this.gm[big] = M;
      if (B.blackHole) this.rad[big] = 2 * M / (299792.458 ** 2);
      else if (!B.star) this.rad[big] = Math.cbrt(this.rad[big] ** 3 + this.rad[small] ** 3);
      removed.add(small);
      if (this.onCollision) this.onCollision(B, S, info);
    }
    this.setBodies(this.snapshot().filter((b, i) => !removed.has(i)));
  }

  // Advance by simDelta seconds within a CPU budget. Returns simulated time actually advanced.
  advance(simDelta, budgetMs = 10) {
    if (simDelta === 0 || this.n === 0) return 0;
    const t0 = performance.now();
    const sign = Math.sign(simDelta);
    let remaining = Math.abs(simDelta), done = 0, s = 0;
    const K = this.kepList, H = K.length ? this._hier(K) : null;
    // A body with satellites on Kepler orbits stands in for the barycentre of itself and everything that circles it while
    // the integrator runs, then is put back beside them (so the Sun keeps its wobble around the Solar System barycentre and
    // the Earth-Moon pair goes round the Sun as one)
    if (H) for (const rb of H.roots) this._set(rb.index, H.com.get(rb));
    if (!isFinite(this.minTau2)) this._accel();
    while (remaining > 1e-9) {
      // adaptive: resolve the fastest local dynamical time-scale with ~16 steps; with nothing pulling on anything else
      // (one star whose planets all ride on Kepler orbits) a single step covers the whole frame
      const tau = Math.sqrt(this.minTau2);
      const safe = Math.max(0.05, 0.06 * tau);
      const dt = isFinite(tau) ? Math.min(K.length ? 4 * 86400 : this.maxDt, safe, remaining) : remaining;
      this.step(dt * sign);
      remaining -= dt; done += dt;
      if ((++s & 1) === 0 && this.onCheck && this.onCheck()) break; // e.g. tidal disruption needs handling now
      if ((s & 3) === 0 && performance.now() - t0 > budgetMs) break;
    }
    if (H) this._placeKepler(H, done * sign);
    return done * sign;
  }

  _set(i, st) { this.px[i] = st[0]; this.py[i] = st[1]; this.pz[i] = st[2]; this.vx[i] = st[3]; this.vy[i] = st[4]; this.vz[i] = st[5]; }
  _st(i) { return [this.px[i], this.py[i], this.pz[i], this.vx[i], this.vy[i], this.vz[i]]; }

  // Hierarchy of the Kepler set: for every satellite the barycentre of its own subsystem (planet + moons), its state
  // relative to the primary body, and the total masses. Kept with body objects so a collision that renumbers the
  // arrays in the middle of advance() can still be followed.
  _hier(K) {
    const kids = new Map(), M = new Map(), com = new Map(), B = this.bodies;
    for (const [i, p] of K) { if (!kids.has(p)) kids.set(p, []); kids.get(p).push(i); }
    const visit = (i) => {
      let m = this.gm[i]; const st = this._st(i).map((x) => x * m);
      for (const c of kids.get(i) || []) { visit(c); const mc = M.get(c), cc = com.get(c); m += mc; for (let q = 0; q < 6; q++) st[q] += cc[q] * mc; }
      M.set(i, m); com.set(i, st.map((x) => x / m));
    };
    const roots = [...kids.keys()].filter((p) => !this.kep[p]);
    roots.forEach(visit);
    const rel = new Map();
    for (const [i, p] of K) { const c = com.get(i); if (!c) continue; const q = this._st(p); rel.set(i, c.map((x, k) => x - q[k])); }
    const obj = (m) => new Map([...m].map(([i, v]) => [B[i], v]));
    return { roots: roots.map((r) => B[r]), kids: new Map([...kids].map(([p, cs]) => [B[p], cs.map((c) => B[c])])), M: obj(M), com: new Map(roots.map((r) => [B[r], com.get(r)])), rel: obj(rel) };
  }

  // after the integrator: each satellite subsystem moves along its exact Kepler orbit around its primary, and each primary
  // is placed so that it and its satellites keep the barycentre the integrator moved
  _placeKepler(H, t) {
    const idx = (b) => (b && this.bodies[b.index] === b ? b.index : -1);
    const place = (pb, comNow) => {
      const p = idx(pb), cs = H.kids.get(pb) || [];
      const mp = H.M.get(pb);
      const out = [];
      let shift = [0, 0, 0, 0, 0, 0];
      for (const cb of cs) {
        const mc = H.M.get(cb), r = H.rel.get(cb);
        if (!r || idx(cb) < 0) continue;
        const nr = keplerStep(r, this.gm[p] + mc, t);
        out.push([cb, nr]);
        for (let q = 0; q < 6; q++) shift[q] += nr[q] * mc / mp;
      }
      const pos = comNow.map((x, q) => x - shift[q]);
      this._set(p, pos);
      for (const [cb, nr] of out) place(cb, pos.map((x, q) => x + nr[q]));
    };
    // the roots stood in for their barycentres during the step: their current state is that barycentre
    for (const rb of H.roots) { const r = idx(rb); if (r >= 0) place(rb, this._st(r)); }
  }
}

// Two-body propagation with universal variables (Curtis, Orbital Mechanics, alg. 3.3-3.4): state [x,y,z,vx,vy,vz]
// relative to the primary, mu = G(M+m), any time step, elliptic or hyperbolic.
function stumpC(z) { return z > 1e-8 ? (1 - Math.cos(Math.sqrt(z))) / z : z < -1e-8 ? (Math.cosh(Math.sqrt(-z)) - 1) / -z : 0.5 - z / 24; }
function stumpS(z) { if (z > 1e-8) { const q = Math.sqrt(z); return (q - Math.sin(q)) / (q * q * q); } if (z < -1e-8) { const q = Math.sqrt(-z); return (Math.sinh(q) - q) / (q * q * q); } return 1 / 6 - z / 120; }
export function keplerStep(st, mu, dt) {
  const [x, y, z, vx, vy, vz] = st;
  const r0 = Math.hypot(x, y, z), v0 = Math.hypot(vx, vy, vz);
  if (!(r0 > 0) || !(mu > 0) || dt === 0) return st.slice();
  const vr0 = (x * vx + y * vy + z * vz) / r0, alpha = 2 / r0 - v0 * v0 / mu, sm = Math.sqrt(mu);
  // for a bound orbit only the time within the current revolution matters
  let t = dt;
  if (alpha > 0) { const P = 2 * Math.PI / (sm * alpha ** 1.5); t = dt - Math.trunc(dt / P) * P; }
  let X = alpha > 0 ? sm * Math.abs(alpha) * t : sm * t / r0;
  for (let it = 0; it < 60; it++) {
    const z2 = alpha * X * X, C2 = stumpC(z2), S3 = stumpS(z2);
    const F = r0 * vr0 / sm * X * X * C2 + (1 - alpha * r0) * X * X * X * S3 + r0 * X - sm * t;
    const dF = r0 * vr0 / sm * X * (1 - alpha * X * X * S3) + (1 - alpha * r0) * X * X * C2 + r0;
    const d = F / dF; X -= d;
    if (Math.abs(d) < 1e-9 * (1 + Math.abs(X))) break;
  }
  const z2 = alpha * X * X, C2 = stumpC(z2), S3 = stumpS(z2);
  const f = 1 - X * X / r0 * C2, g = t - X * X * X / sm * S3;
  const nx = f * x + g * vx, ny = f * y + g * vy, nz = f * z + g * vz, r = Math.hypot(nx, ny, nz);
  const fd = sm / (r * r0) * (alpha * X * X * X * S3 - X), gd = 1 - X * X / r * C2;
  return [nx, ny, nz, fd * x + gd * vx, fd * y + gd * vy, fd * z + gd * vz];
}

// Massless debris particles (visual), integrated under gravity of the heaviest nearby bodies.
export class Debris {
  constructor(max = 14000) {
    this.max = max; this.n = 0;
    for (const k of ['px', 'py', 'pz', 'vx', 'vy', 'vz', 'age', 'heat', 'm']) this[k] = new Float64Array(max);
    this.cursor = 0;
    this.capR = null; // optional (bodyIndex) => capture radius (km); default: the body radius
    this.captured = new Map(); // body index -> GM swallowed since the last read
  }
  clear() { this.n = 0; this.cursor = 0; }
  add(p, v, heat = 1, m = 0) {
    let i;
    if (this.n < this.max) i = this.n++;
    else { i = this.cursor; this.cursor = (this.cursor + 1) % this.max; }
    this.px[i] = p[0]; this.py[i] = p[1]; this.pz[i] = p[2];
    this.vx[i] = v[0]; this.vy[i] = v[1]; this.vz[i] = v[2];
    this.age[i] = 0; this.heat[i] = heat; this.m[i] = m;
  }
  _kill(i) {
    const j = --this.n;
    if (i !== j) for (const k of ['px', 'py', 'pz', 'vx', 'vy', 'vz', 'age', 'heat', 'm']) this[k][i] = this[k][j];
  }
  advance(sim, simDelta) {
    if (!this.n || !simDelta) return;
    // attractors: up to 8 heaviest bodies
    const idx = [...Array(sim.n).keys()].sort((a, b) => sim.gm[b] - sim.gm[a]).slice(0, 6);
    // cap the work per frame (particles × attractors × substeps) so big debris clouds never stall the frame
    const sub = Math.max(1, Math.min(12, Math.ceil(Math.abs(simDelta) / 600), Math.floor(120000 / (this.n * idx.length))));
    const dt = simDelta / sub;
    const m = idx.length, AX = new Float64Array(m), AY = new Float64Array(m), AZ = new Float64Array(m), AG = new Float64Array(m), AR = new Float64Array(m);
    for (let k = 0; k < m; k++) { const j = idx[k], cr = this.capR ? this.capR(j) : sim.rad[j]; AX[k] = sim.px[j]; AY[k] = sim.py[j]; AZ[k] = sim.pz[j]; AG[k] = sim.gm[j]; AR[k] = cr * cr * 0.98; }
    const { px, py, pz, vx, vy, vz } = this;
    for (let s = 0; s < sub; s++) {
      for (let i = this.n - 1; i >= 0; i--) {
        let ax = 0, ay = 0, az = 0, dead = false;
        const x = px[i], y = py[i], z = pz[i];
        for (let k = 0; k < m; k++) {
          const dx = AX[k] - x, dy = AY[k] - y, dz = AZ[k] - z;
          const r2 = dx * dx + dy * dy + dz * dz;
          if (r2 < AR[k]) { dead = true; if (this.m[i]) this.captured.set(idx[k], (this.captured.get(idx[k]) || 0) + this.m[i]); break; }
          const inv = AG[k] / (r2 * Math.sqrt(r2));
          ax += dx * inv; ay += dy * inv; az += dz * inv;
        }
        if (dead) { this._kill(i); continue; }
        vx[i] += ax * dt; vy[i] += ay * dt; vz[i] += az * dt;
        px[i] += vx[i] * dt; py[i] += vy[i] * dt; pz[i] += vz[i] * dt;
      }
    }
    for (let i = 0; i < this.n; i++) { this.age[i] += Math.abs(simDelta); this.heat[i] *= Math.exp(-Math.abs(simDelta) / 20000); }
  }
}

// Osculating orbit elements of body relative to primary. Returns null if degenerate.
export function orbitalElements(r, v, mu) {
  const rl = Math.hypot(...r), v2 = v[0] ** 2 + v[1] ** 2 + v[2] ** 2;
  const h = [r[1] * v[2] - r[2] * v[1], r[2] * v[0] - r[0] * v[2], r[0] * v[1] - r[1] * v[0]];
  const hl = Math.hypot(...h);
  if (hl === 0) return null;
  const rv = r[0] * v[0] + r[1] * v[1] + r[2] * v[2];
  const ev = [0, 1, 2].map((k) => ((v2 - mu / rl) * r[k] - rv * v[k]) / mu);
  const e = Math.hypot(...ev);
  const energy = v2 / 2 - mu / rl;
  const a = -mu / (2 * energy);
  const p = hl * hl / mu;
  const period = energy < 0 ? 2 * Math.PI * Math.sqrt(a ** 3 / mu) : Infinity;
  return { a, e, ev, h, p, period, rl, energy };
}
