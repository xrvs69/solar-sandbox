// Gravitating particle swarms (asteroid belt, Trojans, Kuiper belt, Oort cloud) on the GPU.
//
// Every particle is a massless test body around a host (the Sun). While nothing disturbs it, it moves on its exact
// Kepler orbit, solved analytically each frame, so the undisturbed belts stay exactly as accurate as before.
// When a mass comes close enough to matter (a black hole, another star, a planet thrown through the belt, a planet's
// Hill sphere) the particle switches to direct integration (adaptive leapfrog) under the host and up to 15 attractors.
// Once the intruder is gone and the particle is again bound to the host, its new osculating orbit is written back and
// it returns to the cheap analytic path. Particles that hit a body or a black hole's capture zone are removed.
//
// State lives in four RGBA32F textures (ping-pong, one fragment pass per frame, multiple render targets):
//   0 pos: x, y, z (AU, relative to the host, J2000 ecliptic), state (0 Kepler, 1 integrated, 2 gone)
//   1 vel: vx, vy, vz (AU/day), 0
//   2 el:  a (AU), e, i (rad), size
//   3 an:  node, periapsis argument, mean anomaly at the swarm epoch (rad), 0
// Units AU and days keep r^3 inside float32 range out to the Oort cloud.
import * as THREE from 'three';

export const AU = 149597870.7;
const DAY = 86400;
export const GM_UNIT = AU * AU * AU / (DAY * DAY); // km^3/s^2 per AU^3/day^2
export const MAXA = 15;
const W = 128;

const quadVS = /* glsl */`
in vec3 position;
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const stepFS = /* glsl */`
precision highp float;
precision highp int;
uniform sampler2D tPos, tVel, tEl, tAn;
uniform int uCount, uNA, uMaxSub, uForce;
uniform float uT0, uT1, uRebase, uGMH0, uGMH, uEpsOn, uEpsOff, uEta, uRKill;
uniform vec3 uShift, uShiftV;
uniform vec4 uA0[${MAXA}]; // xyz position at the start of the frame (AU, rel. host), w GM (AU^3/d^2)
uniform vec4 uA1[${MAXA}]; // xyz position at the end of the frame, w capture radius (AU)
uniform vec2 uAX[${MAXA}]; // x: 0 = global attractor (full force + indirect term), >0 = local body: its Hill radius (AU); y: 1 = black hole
layout(location = 0) out vec4 oPos;
layout(location = 1) out vec4 oVel;
layout(location = 2) out vec4 oEl;
layout(location = 3) out vec4 oAn;
const float TAU = 6.283185307;

// Kepler orbit -> state relative to the host
void kepler(vec4 el, vec4 an, float t, float gm, out vec3 p, out vec3 v) {
  float a = el.x, e = el.y, inc = el.z;
  float n = sqrt(gm / (a * a * a));
  float M = mod(an.z + n * t, TAU);
  float E = e > 0.8 ? 3.14159265 : M;
  for (int k = 0; k < 12; k++) E -= (E - e * sin(E) - M) / (1.0 - e * cos(E));
  float cE = cos(E), sE = sin(E), b = sqrt(max(1.0 - e * e, 0.0));
  float x = a * (cE - e), y = a * b * sE;
  float r = a * (1.0 - e * cE), kv = sqrt(gm * a) / r;
  float vx = -kv * sE, vy = kv * b * cE;
  float cO = cos(an.x), sO = sin(an.x), ci = cos(inc), si = sin(inc), cw = cos(an.y), sw = sin(an.y);
  vec3 P = vec3(cO * cw - sO * sw * ci, sO * cw + cO * sw * ci, sw * si);
  vec3 Q = vec3(-cO * sw - sO * cw * ci, -sO * sw + cO * cw * ci, cw * si);
  p = P * x + Q * y; v = P * vx + Q * vy;
}

// gravitational acceleration at p, attractors interpolated to fraction f of the frame; returns the shortest
// dynamical time-scale in w; sets hit when p lies inside a capture radius
vec4 accel(vec3 p, float f, inout bool hit) {
  float r2 = dot(p, p), r = sqrt(r2);
  vec3 acc = -uGMH * p / (r2 * r);
  float tau2 = r2 * r / uGMH;
  for (int k = 0; k < ${MAXA}; k++) {
    if (k >= uNA) break;
    vec3 D = mix(uA0[k].xyz, uA1[k].xyz, f);
    float gm = uA0[k].w, cap = uA1[k].w;
    vec3 d = D - p;
    float q2 = dot(d, d);
    if (q2 < cap * cap) hit = true;
    q2 = max(q2, cap * cap);
    float q = sqrt(q2);
    float w = 1.0;
    if (uAX[k].x > 0.0) w = 1.0 - smoothstep(2.5 * uAX[k].x, 4.0 * uAX[k].x, q); // a planet bound to the host pulls only near itself
    else { float D2 = dot(D, D); acc -= gm * D / (D2 * sqrt(D2)); } // the host itself is pulled too (heliocentric frame)
    acc += w * gm * d / (q2 * q);
    if (w > 0.0) tau2 = min(tau2, q2 * q / gm);
  }
  return vec4(acc, tau2);
}

// does any attractor disturb a particle at p enough to leave its Kepler orbit? (on: the activation threshold)
bool disturbed(vec3 p, bool on, inout bool hit) {
  float r2 = dot(p, p);
  float aH = uGMH / r2, eps = on ? uEpsOn : uEpsOff;
  for (int k = 0; k < ${MAXA}; k++) {
    if (k >= uNA) break;
    vec3 D0 = uA0[k].xyz, D1 = uA1[k].xyz;
    float gm = uA0[k].w, cap = uA1[k].w;
    // closest point of the attractor's path during this frame, so that a fast intruder cannot skip over the belt
    vec3 s = D1 - D0;
    float h = clamp(dot(p - D0, s) / max(dot(s, s), 1e-30), 0.0, 1.0);
    vec3 D = D0 + s * h, d = D - p;
    float q2 = dot(d, d);
    if (q2 < cap * cap) { hit = true; return true; }
    if (uAX[k].x > 0.0) { float R = (on ? 2.5 : 4.0) * uAX[k].x; if (q2 < R * R) return true; continue; }
    // tide (direct pull minus the pull on the host) for an intruder outside the orbit; for one deep inside, the direct pull
    // alone (it only adds to the central mass), so the moons of the giant planets do not unsettle the Oort cloud
    float D2 = dot(D, D);
    vec3 dir = gm * d / (q2 * sqrt(q2)), ap = dir - gm * D / (D2 * sqrt(D2));
    if (min(dot(ap, ap), dot(dir, dir)) > eps * eps * aH * aH) return true;
  }
  return false;
}

// did the particle's path a->b during this substep pass through a capture zone? (fast infall must not tunnel through)
bool swept(vec3 a, vec3 b, float f) {
  vec3 s = b - a;
  for (int k = 0; k < ${MAXA}; k++) {
    if (k >= uNA) break;
    vec3 D = mix(uA0[k].xyz, uA1[k].xyz, f);
    float cap = uA1[k].w, h = clamp(dot(D - a, s) / max(dot(s, s), 1e-30), 0.0, 1.0);
    vec3 d = a + s * h - D;
    if (dot(d, d) < cap * cap) return true;
  }
  return false;
}
// glow of matter falling into a black hole: how deep it is in the hole's potential, as the escape speed there
// (AU/day; 0.17 = 300 km/s, 1.7 = 3000 km/s), so it lights up near the hole, not merely when everything falls toward it
float infallHeat(vec3 p) {
  float heat = 0.0;
  for (int k = 0; k < ${MAXA}; k++) {
    if (k >= uNA) break;
    if (uAX[k].y < 0.5) continue;
    float u = sqrt(2.0 * uA0[k].w / max(length(uA1[k].xyz - p), 1e-12));
    heat = max(heat, smoothstep(0.17, 1.7, u) * (1.0 + smoothstep(1.7, 17.0, u)));
  }
  return heat;
}

void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  int idx = c.y * ${W} + c.x;
  vec4 P = texelFetch(tPos, c, 0), V = texelFetch(tVel, c, 0), el = texelFetch(tEl, c, 0), an = texelFetch(tAn, c, 0);
  oEl = el; oAn = an; oVel = V; oPos = P;
  if (idx >= uCount || P.w > 1.5) { oPos.w = 2.0; return; }
  float n0 = sqrt(uGMH0 / (el.x * el.x * el.x));
  vec3 x, v;
  bool hit = false;
  if (P.w < 0.5) {
    kepler(el, an, uT1, uGMH0, x, v);
    if (uForce == 0 && !disturbed(x, true, hit)) {
      oPos = vec4(x, 0.0); oVel = vec4(v, 0.0);
      oAn.z = mod(an.z + n0 * uRebase, TAU);
      return;
    }
    if (hit) { oPos = vec4(x, 2.0); return; }
    kepler(el, an, uT0, uGMH0, x, v); // integrate the whole frame from where it was at the start
    x += uShift; v += uShiftV;
  } else {
    x = P.xyz + uShift; v = V.xyz + uShiftV;
  }
  // adaptive kick-drift-kick leapfrog through the frame
  float T = uT1 - uT0, sg = T < 0.0 ? -1.0 : 1.0, rem = abs(T), t = 0.0;
  vec4 A = accel(x, 0.0, hit);
  for (int it = 0; it < 128; it++) {
    if (it >= uMaxSub || rem <= 0.0 || hit) break;
    float h = min(rem, max(uEta * sqrt(A.w), rem / float(uMaxSub - it)));
    v += A.xyz * (0.5 * h * sg);
    vec3 xo = x;
    x += v * (h * sg);
    t += h; rem -= h;
    if (swept(xo, x, abs(T) > 0.0 ? t / abs(T) : 1.0)) { hit = true; break; }
    A = accel(x, abs(T) > 0.0 ? t / abs(T) : 1.0, hit);
    v += A.xyz * (0.5 * h * sg);
  }
  if (hit || dot(x, x) > uRKill * uRKill || any(isnan(x))) { oPos = vec4(x, 2.0); return; }
  oPos = vec4(x, 1.0); oVel = vec4(v, infallHeat(x));
  // back to an analytic orbit once undisturbed and bound
  float r = length(x), v2 = dot(v, v), En = 0.5 * v2 - uGMH / r;
  if (En >= 0.0 || disturbed(x, false, hit)) return;
  vec3 hv = cross(x, v); float hl = length(hv);
  vec3 ev = cross(v, hv) / uGMH - x / r; float e = length(ev);
  if (e > 0.97 || hl <= 0.0) return;
  float a = -uGMH / (2.0 * En);
  vec3 hn = hv / hl;
  float inc = acos(clamp(hn.z, -1.0, 1.0));
  vec2 nn = vec2(-hv.y, hv.x);
  float node = length(nn) > 1e-9 * hl ? atan(nn.y, nn.x) : 0.0;
  vec3 Pn = vec3(cos(node), sin(node), 0.0), Qn = cross(hn, Pn);
  float w = e > 1e-6 ? atan(dot(ev, Qn), dot(ev, Pn)) : 0.0;
  vec3 pd = cos(w) * Pn + sin(w) * Qn, qd = cross(hn, pd);
  float nu = atan(dot(x, qd), dot(x, pd));
  float E = atan(sqrt(1.0 - e * e) * sin(nu), e + cos(nu));
  float M = E - e * sin(E);
  float n = sqrt(uGMH / (a * a * a));
  oEl = vec4(a, e, inc, el.w);
  oAn = vec4(mod(node, TAU), mod(w, TAU), mod(M - n * (uT1 - uRebase), TAU), 0.0);
  oPos.w = 0.0;
}`;

const drawVS = /* glsl */`
attribute float idx; attribute vec3 color;
uniform sampler2D tPos, tEl, tVel;
uniform float uScale, uPx, uDim; varying vec3 vC; varying float vA;
#include <common>
#include <logdepthbuf_pars_vertex>
void main() {
  ivec2 c = ivec2(int(mod(idx, ${W}.0)), int(idx / ${W}.0));
  vec4 P = texelFetch(tPos, c, 0);
  if (P.w > 1.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  vec3 p = P.xyz * uScale;
  vec4 mv = modelViewMatrix * vec4(p.x, p.z, -p.y, 1.0);
  gl_Position = projectionMatrix * mv;
  float d = -mv.z / uScale; // distance in AU
  float heat = P.w > 0.5 ? texelFetch(tVel, c, 0).w : 0.0; // infall into a black hole: orange, then white-hot
  gl_PointSize = clamp(texelFetch(tEl, c, 0).w * uPx * 4.0 / sqrt(max(d, 1.0)), 1.6 * uPx, 3.4 * uPx) * (1.0 + 0.5 * min(heat, 1.0));
  vC = mix(color, heat < 1.0 ? vec3(2.2, 1.0, 0.35) : vec3(2.6, 2.2, 1.7), min(heat, 1.0));
  vA = max(clamp(2.5 / sqrt(max(d, 1.0)), uDim, 1.0), min(heat, 1.0));
  #include <logdepthbuf_vertex>
}`;
const drawFS = /* glsl */`
uniform float uAlpha; varying vec3 vC; varying float vA;
#include <logdepthbuf_pars_fragment>
void main() {
  #include <logdepthbuf_fragment>
  vec2 q = gl_PointCoord - 0.5; float r = dot(q, q);
  if (r > 0.25) discard;
  gl_FragColor = vec4(vC * 0.9, uAlpha * vA * (1.0 - r * 3.2));
}`;

let quad = null;
function quadScene() {
  if (quad) return quad;
  const scene = new THREE.Scene();
  quad = { scene, camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), mesh: new THREE.Mesh(new THREE.PlaneGeometry(2, 2)) };
  quad.mesh.frustumCulled = false;
  scene.add(quad.mesh);
  return quad;
}

export function swarmSupported(renderer) {
  return renderer.capabilities.isWebGL2 && renderer.extensions.has('EXT_color_buffer_float') && renderer.capabilities.maxVertexTextures > 1;
}

export class Swarm {
  // el, an: Float32Array(count*4) as in buildBelt (an.z = mean anomaly at J2000), col: Float32Array(count*3)
  constructor(renderer, { el, an, col, alpha = 0.75, dim = 0.45, rMax = 50 }) {
    this.renderer = renderer;
    this.count = el.length / 4;
    this.rMax = rMax; // outer edge of the undisturbed swarm (AU), for the CPU-side "is anything near" test
    const H = Math.ceil(this.count / W);
    const tex = (src, n) => {
      const d = new Float32Array(W * H * 4);
      if (src) d.set(src.subarray(0, Math.min(src.length, n * 4)));
      const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat, THREE.FloatType);
      t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true;
      return t;
    };
    this.init = [tex(null, 0), tex(null, 0), tex(el, this.count), tex(an, this.count)];
    const rt = () => new THREE.WebGLRenderTarget(W, H, { count: 4, type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, stencilBuffer: false });
    this.rt = [rt(), rt()];
    this.cur = -1; // -1: the initial data textures hold the state
    const A0 = [], A1 = [], AX = [];
    for (let k = 0; k < MAXA; k++) { A0.push(new THREE.Vector4()); A1.push(new THREE.Vector4()); AX.push(new THREE.Vector2()); }
    this.mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: quadVS, fragmentShader: stepFS, depthTest: false, depthWrite: false,
      uniforms: {
        tPos: { value: null }, tVel: { value: null }, tEl: { value: null }, tAn: { value: null },
        uCount: { value: this.count }, uNA: { value: 0 }, uMaxSub: { value: 64 }, uForce: { value: 0 },
        uT0: { value: 0 }, uT1: { value: 0 }, uRebase: { value: 0 }, uGMH0: { value: 2.9591220828e-4 }, uGMH: { value: 2.9591220828e-4 },
        uEpsOn: { value: 1e-3 }, uEpsOff: { value: 4e-4 }, uEta: { value: 0.03 }, uRKill: { value: 2e6 },
        uShift: { value: new THREE.Vector3() }, uShiftV: { value: new THREE.Vector3() },
        uA0: { value: A0 }, uA1: { value: A1 }, uAX: { value: AX },
      },
    });
    const geo = new THREE.BufferGeometry();
    const idx = new Float32Array(this.count); for (let k = 0; k < this.count; k++) idx[k] = k;
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.count * 3), 3));
    geo.setAttribute('idx', new THREE.BufferAttribute(idx, 1));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.drawMat = new THREE.ShaderMaterial({
      uniforms: { tPos: { value: null }, tEl: { value: null }, tVel: { value: null }, uScale: { value: AU }, uPx: { value: 1 }, uAlpha: { value: alpha }, uDim: { value: dim } },
      vertexShader: drawVS, fragmentShader: drawFS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geo, this.drawMat);
    this.points.frustumCulled = false;
    this.reset();
  }

  // back to the pristine belt (all particles on their original J2000 orbits)
  reset() { this.cur = -1; this.epoch = 0; this.disturbed = false; this.fresh = true; this._bind(); }

  get textures() { return this.cur < 0 ? this.init : this.rt[this.cur].textures; }
  _bind() { const t = this.textures; this.drawMat.uniforms.tPos.value = t[0]; this.drawMat.uniforms.tVel.value = t[1]; this.drawMat.uniforms.tEl.value = t[2]; }

  // Advance from day0 to day1 (days since J2000). gmHost in AU^3/day^2. attractors: [{ p0, p1 (AU, rel. host), gm, cap (AU), hill (AU, 0 = global) }]
  // opts.shift/shiftV: move every particle (AU, AU/day) and opts.force: integrate all (after the host changed)
  step(day0, day1, gmHost, attractors, opts = {}) {
    const u = this.mat.uniforms;
    let t0 = day0 - this.epoch, t1 = day1 - this.epoch;
    const rebase = Math.abs(t1) > 2000 ? t1 : 0;
    u.uT0.value = t0; u.uT1.value = t1; u.uRebase.value = rebase;
    u.uGMH0.value = opts.gmHost0 || gmHost; u.uGMH.value = gmHost;
    const na = Math.min(MAXA, attractors.length);
    u.uNA.value = na;
    for (let k = 0; k < na; k++) {
      const a = attractors[k];
      u.uA0.value[k].set(a.p0[0], a.p0[1], a.p0[2], a.gm);
      u.uA1.value[k].set(a.p1[0], a.p1[1], a.p1[2], a.cap);
      u.uAX.value[k].set(a.hill || 0, a.bh ? 1 : 0);
    }
    u.uForce.value = opts.force ? 1 : 0;
    u.uShift.value.fromArray(opts.shift || [0, 0, 0]); u.uShiftV.value.fromArray(opts.shiftV || [0, 0, 0]);
    u.uMaxSub.value = opts.maxSub || 64;
    const src = this.textures;
    u.tPos.value = src[0]; u.tVel.value = src[1]; u.tEl.value = src[2]; u.tAn.value = src[3];
    const next = this.cur === 0 ? 1 : 0;
    const q = quadScene(), r = this.renderer;
    q.mesh.material = this.mat;
    const prevRT = r.getRenderTarget(), prevAuto = r.autoClear, prevXr = r.xr.enabled;
    r.autoClear = false; r.xr.enabled = false;
    r.setRenderTarget(this.rt[next]);
    r.render(q.scene, q.camera);
    r.setRenderTarget(prevRT); r.autoClear = prevAuto; r.xr.enabled = prevXr;
    this.cur = next; this.fresh = false;
    if (rebase) this.epoch += rebase;
    this._bind();
  }

  // read the state back (tests and statistics only: synchronous and slow). Leaves the default framebuffer bound.
  read() {
    if (this.cur < 0) return null;
    const gl = this.renderer.getContext(), H = Math.ceil(this.count / W), out = {};
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.renderer.properties.get(this.rt[this.cur]).__webglFramebuffer);
    ['pos', 'vel', 'el', 'an'].forEach((k, i) => {
      out[k] = new Float32Array(W * H * 4);
      gl.readBuffer(gl.COLOR_ATTACHMENT0 + i);
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.FLOAT, out[k]);
    });
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return out;
  }

  dispose() { this.rt.forEach((x) => x.dispose()); this.init.forEach((x) => x.dispose()); this.mat.dispose(); this.drawMat.dispose(); this.points.geometry.dispose(); }
}
