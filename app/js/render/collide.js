// Galaxy collisions (Local Group): the galaxies' centres move under their mutual gravity with dynamical friction,
// and every star of every galaxy is integrated on the GPU in the fields of all of them, so tidal tails, bridges,
// repeated passages and the final merger come out of the motion itself rather than from a canned animation.
//
// Centres ("cores"): Hernquist halos (real masses), equal-and-opposite pair forces, Chandrasekhar dynamical friction
// of the lighter halo ploughing through the heavier one. Integrated once (leapfrog, 1 Myr) for 12 billion years;
// with today's positions and velocities (van der Marel et al. 2012/2019, Kallivayalil et al. 2013) Andromeda's
// first close passage comes after ~4.5 billion years, the two fall back together and merge into one elliptical
// galaxy after ~7-8 billion years; the Magellanic Clouds and Triangulum are swallowed earlier.
//
// Stars: restricted N-body (Toomre & Toomre 1972). Each star feels its own galaxy as a rigidly rotating disk (the
// same rigid turning the sky has always shown, so spiral arms do not wind up) and every other galaxy as its halo.
// When a galaxy is torn up (accumulated tidal shock) its own field softens and its stars get random kicks, the way
// violent relaxation turns two disks into one round, hot remnant.
//
// Units: kpc, Myr, solar masses; axes: the simulation's ecliptic J2000 (heliocentric frame translated).
import * as THREE from 'three';

export const KPC_KM = 3.0857e16;
const G_KMS = 4.30091e-6; // kpc (km/s)^2 / Msun
const KMS = 1.0227e-3; // kpc/Myr per km/s
const G = G_KMS * KMS * KMS; // kpc^3 / (Msun Myr^2)
const STEP = 1; // Myr
export const SPAN = 12000; // Myr
const erf = (x) => { const t = 1 / (1 + 0.3275911 * x); return 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); };

// cores: [{ id, M (Msun), a (kpc), p [kpc], v [km/s] }] -> table of positions every 1 Myr, momentum-neutral frame
export function coreTable(cores, { dfK = 0.3, lnL = 3 } = {}) {
  const n = cores.length, P = cores.map((c) => [...c.p]);
  const Mt = cores.reduce((s, c) => s + c.M, 0), vc = [0, 1, 2].map((k) => cores.reduce((s, c) => s + c.M * c.v[k], 0) / Mt);
  const V = cores.map((c) => c.v.map((x, k) => (x - vc[k]) * KMS)); // kpc/Myr
  const steps = Math.round(SPAN / STEP), pos = new Float32Array((steps + 1) * n * 3);
  const acc = () => {
    const A = cores.map(() => [0, 0, 0]);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const d = [P[j][0] - P[i][0], P[j][1] - P[i][1], P[j][2] - P[i][2]], r = Math.max(0.05, Math.hypot(...d));
      const ci = cores[i], cj = cores[j];
      const sft = Math.hypot(ci.a, cj.a), q = G / ((r + sft) * (r + sft)); // overlapping halos; point masses far apart
      for (let k = 0; k < 3; k++) { A[i][k] += q * cj.M * d[k] / r; A[j][k] -= q * ci.M * d[k] / r; }
      const [s, h] = ci.M <= cj.M ? [i, j] : [j, i], cs = cores[s], ch = cores[h];
      const dv = [V[s][0] - V[h][0], V[s][1] - V[h][1], V[s][2] - V[h][2]], vr = Math.hypot(...dv);
      if (vr < 1e-9) continue;
      const v = Math.max(5 * KMS, vr);
      const menc = ch.M * r * r / ((r + ch.a) * (r + ch.a)), rho = ch.M * ch.a / (2 * Math.PI * r * Math.pow(r + ch.a, 3));
      const sig = Math.max(20 * KMS, Math.sqrt(G * menc / r) / Math.SQRT2), X = v / (Math.SQRT2 * sig);
      let f = 4 * Math.PI * G * G * cs.M * lnL * rho * (erf(X) - 2 * X / Math.sqrt(Math.PI) * Math.exp(-X * X)) / (v * v) * dfK;
      f = Math.min(f, 0.4 * vr / STEP * ch.M / (cs.M + ch.M)); // never reverses the relative motion within a step
      for (let k = 0; k < 3; k++) { A[s][k] -= f * dv[k] / vr; A[h][k] += f * dv[k] / vr * cs.M / ch.M; }
    }
    return A;
  };
  let A = acc();
  for (let s = 0; s <= steps; s++) {
    for (let i = 0; i < n; i++) pos.set(P[i], (s * n + i) * 3);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { V[i][k] += 0.5 * STEP * A[i][k]; P[i][k] += STEP * V[i][k]; }
    A = acc();
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) V[i][k] += 0.5 * STEP * A[i][k];
  }
  const at = (i, t, out = [0, 0, 0]) => { // position of core i at t Myr (clamped to the table)
    const x = Math.min(steps, Math.max(0, t / STEP)), s0 = Math.min(steps - 1, Math.floor(x)), f = x - s0;
    for (let k = 0; k < 3; k++) out[k] = pos[(s0 * n + i) * 3 + k] * (1 - f) + pos[((s0 + 1) * n + i) * 3 + k] * f;
    return out;
  };
  const vel = (i, t) => { const a = at(i, Math.max(0, t - 0.5)), b = at(i, t + 0.5); return [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; }; // kpc/Myr
  // how torn up each galaxy is by t: tidal shocks from the others, accumulated (0 calm .. 1 destroyed)
  const dis = new Float32Array((steps + 1) * n);
  for (let i = 0; i < n; i++) {
    let acc2 = 0;
    for (let s = 0; s <= steps; s++) {
      for (let j = 0; j < n; j++) if (j !== i) {
        const r = Math.hypot(pos[(s * n + i) * 3] - pos[(s * n + j) * 3], pos[(s * n + i) * 3 + 1] - pos[(s * n + j) * 3 + 1], pos[(s * n + i) * 3 + 2] - pos[(s * n + j) * 3 + 2]);
        const Rc = cores[i].rc || 10;
        const q = Math.min(1, cores[j].M / cores[i].M); // a small companion barely dents a big disk; an equal partner wrecks it
        acc2 += STEP * q * q * Math.pow(Rc / Math.max(r, 0.6 * Rc), 3) * 0.003;
      }
      dis[s * n + i] = Math.min(1, acc2);
    }
  }
  const disAt = (i, t) => { const s = Math.min(steps, Math.max(0, Math.round(t / STEP))); return dis[s * n + i]; };
  return { n, at, vel, disAt, steps };
}

// ---------------------------------------------------------------- GPU: stars
const MAXG = 6, TW = 1024;
const quadVS = /* glsl */`in vec3 position; void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const stepFS = /* glsl */`
precision highp float; precision highp int;
uniform sampler2D tPos, tVel;
uniform int uN, uNG, uSeed;
uniform float uDt;
uniform vec4 uCore[${MAXG}];  // xyz kpc at mid-step, w real mass (Msun)
uniform vec4 uGal[${MAXG}];   // x Omega^2 (1/Myr^2), y Rc (kpc), z halo scale a (kpc), w disruption 0..1
uniform float uKick[${MAXG}]; // velocity kick (kpc/Myr, 1 sigma) this step
uniform float uG;
layout(location = 0) out vec4 oPos;
layout(location = 1) out vec4 oVel;
float hash(uvec3 v) { v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return float(v.x & 0xffffffu) / 16777216.0; }
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  int id = c.y * ${TW} + c.x;
  vec4 P = texelFetch(tPos, c, 0), V = texelFetch(tVel, c, 0);
  if (id >= uN || P.w < 0.0) { oPos = P; oVel = V; return; }
  int own = int(P.w + 0.5);
  vec3 x = P.xyz + V.xyz * (0.5 * uDt), a = vec3(0.0);
  for (int g = 0; g < ${MAXG}; g++) {
    if (g >= uNG) break;
    vec3 d = x - uCore[g].xyz; float r = max(length(d), 0.02);
    vec4 q = uGal[g];
    if (g == own) {
      // own galaxy: rigid rotation inside Rc, Kepler outside (same enclosed mass); once torn up, a softer cusp
      float Rc = q.y, M = q.x * Rc * Rc * Rc / uG;
      vec3 rigid = r < Rc ? -q.x * d : -q.x * Rc * Rc * Rc * d / (r * r * r);
      float s = 0.35 * Rc;
      vec3 soft = -uG * M * d / (r * (r + s) * (r + s));
      a += mix(rigid, soft, q.w);
    } else {
      a += -uG * uCore[g].w * d / (r * (r + q.z) * (r + q.z));
    }
  }
  vec3 v = V.xyz + a * uDt;
  float k = uKick[own];
  if (k > 0.0) { // violent relaxation: random kicks while the galaxy is being torn up
    uvec3 h = uvec3(uint(id), uint(uSeed), 77u);
    float u1 = max(hash(h), 1e-6), u2 = hash(h + 13u), u3 = max(hash(h + 29u), 1e-6), u4 = hash(h + 41u);
    float r1 = sqrt(-2.0 * log(u1)), r2 = sqrt(-2.0 * log(u3));
    v += k * vec3(r1 * cos(6.2831853 * u2), r1 * sin(6.2831853 * u2), r2 * cos(6.2831853 * u4));
  }
  x += v * (0.5 * uDt);
  oPos = vec4(x, P.w); oVel = vec4(v, 0.0);
}`;

let quad = null;
function quadScene() {
  if (quad) return quad;
  const scene = new THREE.Scene();
  quad = { scene, camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), mesh: new THREE.Mesh(new THREE.PlaneGeometry(2, 2)) };
  quad.mesh.frustumCulled = false; scene.add(quad.mesh);
  return quad;
}
export const colliderSupported = (r) => r.capabilities.isWebGL2 && r.extensions.has('EXT_color_buffer_float') && r.capabilities.maxVertexTextures > 1;

// gals: [{ core (index in the table), parts: [Points (stars, then dust)], toSim (Matrix4: local ly -> ecliptic kpc rel. the core at t=0),
//          omega (rad/Myr about local z, signed), axis (unit vector of local z in ecliptic), Rc (kpc), a (kpc), M (Msun), vflat (km/s) }]
export class GalaxyCollider {
  constructor(renderer, table, gals, makeMaterial) {
    this.r = renderer; this.table = table; this.gals = gals;
    let n = 0; const ranges = [];
    for (const g of gals) for (const p of g.parts) { const c = p.geometry.attributes.position.count; ranges.push({ g, p, start: n, count: c }); n += c; }
    this.n = n; const H = Math.ceil(n / TW);
    const P = new Float32Array(TW * H * 4), V = new Float32Array(TW * H * 4);
    for (let k = n; k < TW * H; k++) P[k * 4 + 3] = -1;
    const c0 = [0, 0, 0], v = new THREE.Vector3(), w = new THREE.Vector3();
    for (const { g, p, start, count } of ranges) {
      table.at(g.core, 0, c0); const cv = table.vel(g.core, 0), gi = gals.indexOf(g);
      const src = p.geometry.attributes.position.array;
      for (let k = 0; k < count; k++) {
        v.set(src[k * 3], src[k * 3 + 1], src[k * 3 + 2]).applyMatrix4(g.toSim); // kpc rel. the core
        w.copy(g.axisV).cross(v).multiplyScalar(g.omega); // rigid rotation
        const o = (start + k) * 4;
        P[o] = v.x + c0[0]; P[o + 1] = v.y + c0[1]; P[o + 2] = v.z + c0[2]; P[o + 3] = gi;
        V[o] = w.x + cv[0]; V[o + 1] = w.y + cv[1]; V[o + 2] = w.z + cv[2];
      }
    }
    const tex = (d) => { const t = new THREE.DataTexture(d, TW, H, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; };
    this.init = [tex(P), tex(V)];
    const rt = () => new THREE.WebGLRenderTarget(TW, H, { count: 2, type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, stencilBuffer: false });
    this.rt = [rt(), rt()]; this.cur = -1; this.t = 0; this.seed = 1;
    const vec4s = () => Array.from({ length: MAXG }, () => new THREE.Vector4());
    this.mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: quadVS, fragmentShader: stepFS, depthTest: false, depthWrite: false,
      uniforms: { tPos: { value: null }, tVel: { value: null }, uN: { value: n }, uNG: { value: gals.length }, uSeed: { value: 0 }, uDt: { value: STEP },
        uCore: { value: vec4s() }, uGal: { value: vec4s() }, uKick: { value: new Array(MAXG).fill(0) }, uG: { value: G } },
    });
    // drawing: one Points per source part, reading its stars' places from the state texture
    this.root = new THREE.Group(); this.root.visible = false; this.parts = [];
    for (const { g, p, start, count } of ranges) {
      const geo = new THREE.BufferGeometry(), idx = new Float32Array(count);
      for (let k = 0; k < count; k++) idx[k] = start + k;
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
      geo.setAttribute('idx', new THREE.BufferAttribute(idx, 1));
      geo.setAttribute('color', p.geometry.attributes.color); geo.setAttribute('size', p.geometry.attributes.size);
      const m = makeMaterial(p.material);
      const pts = new THREE.Points(geo, m); pts.frustumCulled = false; pts.renderOrder = p.renderOrder;
      this.root.add(pts); this.parts.push({ g, src: p, pts });
    }
    this._bind();
  }
  get textures() { return this.cur < 0 ? this.init : this.rt[this.cur].textures; }
  _bind() { const t = this.textures[0]; for (const x of this.parts) x.pts.material.uniforms.tState.value = t; }
  reset() { this.cur = -1; this.t = 0; this._bind(); }
  // advance the stars toward tMyr; at most maxSteps GPU passes this frame. Returns true while catching up.
  advance(tMyr, maxSteps = 240) {
    if (tMyr < this.t - 1e-6) this.reset();
    let k = 0;
    const u = this.mat.uniforms, q = quadScene(), r = this.r, mid = [0, 0, 0];
    const prevRT = r.getRenderTarget(), prevAuto = r.autoClear, prevXr = r.xr.enabled;
    r.autoClear = false; r.xr.enabled = false; q.mesh.material = this.mat;
    while (this.t < tMyr - 1e-6 && k < maxSteps) {
      const dt = Math.min(STEP, tMyr - this.t), tm = this.t + dt / 2;
      this.gals.forEach((g, i) => {
        this.table.at(g.core, tm, mid); u.uCore.value[i].set(mid[0], mid[1], mid[2], g.M);
        const d0 = this.table.disAt(g.core, this.t), d1 = this.table.disAt(g.core, this.t + dt), dis = d1;
        u.uGal.value[i].set(g.omega * g.omega, g.Rc, g.a, Math.min(1, dis * 1.2));
        u.uKick.value[i] = d1 > d0 ? 0.55 * g.vflat * KMS * Math.sqrt(d1 - d0) : 0;
      });
      u.uDt.value = dt; u.uSeed.value = this.seed++;
      const src = this.textures; u.tPos.value = src[0]; u.tVel.value = src[1];
      const next = this.cur === 0 ? 1 : 0;
      r.setRenderTarget(this.rt[next]); r.render(q.scene, q.camera);
      this.cur = next; this.t += dt; k++;
    }
    r.setRenderTarget(prevRT); r.autoClear = prevAuto; r.xr.enabled = prevXr;
    this._bind();
    return this.t < tMyr - 1e-6;
  }
  // read some stars back (tests only)
  sampleRow(y) {
    const gl = this.r.getContext(), out = new Float32Array(TW * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.r.properties.get(this.rt[this.cur]).__webglFramebuffer);
    gl.readBuffer(gl.COLOR_ATTACHMENT0); gl.readPixels(0, y, TW, 1, gl.RGBA, gl.FLOAT, out);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    let m = [0, 0, 0], n = 0; for (let k = 0; k < TW; k++) { m[0] += out[k * 4]; m[1] += out[k * 4 + 1]; m[2] += out[k * 4 + 2]; n++; }
    return m.map((x) => +(x / n).toFixed(1));
  }
  sample(k = 4) {
    const gl = this.r.getContext(), out = new Float32Array(TW * 4);
    if (this.cur < 0) return Array.from(this.init[0].image.data.slice(0, k * 4));
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.r.properties.get(this.rt[this.cur]).__webglFramebuffer);
    gl.readBuffer(gl.COLOR_ATTACHMENT0); gl.readPixels(0, 0, TW, 1, gl.RGBA, gl.FLOAT, out);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return Array.from(out.slice(0, k * 4));
  }
  dispose() { this.rt.forEach((x) => x.dispose()); this.init.forEach((x) => x.dispose()); this.mat.dispose(); for (const x of this.parts) { x.pts.geometry.dispose(); x.pts.material.dispose(); } }
}
