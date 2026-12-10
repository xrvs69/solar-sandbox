// GPU-generated 4K surfaces for worlds nobody has photographed: gas giants and mini-Neptunes (zonal bands,
// jets, turbulent belt edges, long-lived storm ovals), ocean worlds (continents, deserts, mountains, ice caps,
// cloud systems), lava worlds (cooled crust split by glowing rifts and magma lakes) and stellar photospheres
// (granulation, supergranulation, faculae and sunspots). Every texel comes from its 3D direction on the
// sphere, so there are no seams or stretched poles. Output: an sRGB colour map plus a height map for relief.
import * as THREE from 'three';

const VERT = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const FRAG = `
precision highp float;
varying vec2 vUv;
uniform vec3 uSeed, uBase, uLight, uDark; uniform int uKind, uOut; uniform float uBands, uClouds;
float h31(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
vec3 h33(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float gn(vec3 p) {
  vec3 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  #define G(o) dot(h33(i + o) * 2.0 - 1.0, f - o)
  return mix(mix(mix(G(vec3(0,0,0)), G(vec3(1,0,0)), u.x), mix(G(vec3(0,1,0)), G(vec3(1,1,0)), u.x), u.y),
             mix(mix(G(vec3(0,0,1)), G(vec3(1,0,1)), u.x), mix(G(vec3(0,1,1)), G(vec3(1,1,1)), u.x), u.y), u.z);
}
float fbm(vec3 p, int o) { float a = 0.5, s = 0.0; for (int k = 0; k < 10; k++) { if (k >= o) break; s += a * gn(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
float ridged(vec3 p, int o) { float a = 0.5, s = 0.0; for (int k = 0; k < 8; k++) { if (k >= o) break; s += a * (1.0 - abs(gn(p))); p = p * 2.1 + 9.7; a *= 0.5; } return s; }
vec2 worley(vec3 p) { // distance to the nearest and second nearest cell centre
  vec3 c0 = floor(p); float d1 = 9.0, d2 = 9.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
    vec3 c = c0 + vec3(x, y, z); float d = length(p - c - h33(c));
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return vec2(d1, d2);
}
// rotate p around axis a by angle t
vec3 rot(vec3 p, vec3 a, float t) { return p * cos(t) + cross(a, p) * sin(t) + a * dot(a, p) * (1.0 - cos(t)); }
vec3 dirAt(int i) { vec3 r = h33(uSeed + float(i) * 13.7) * 2.0 - 1.0; r.y *= 0.55; return normalize(r); }

// ------------------------------------------------------------ gas giants
vec4 gas(vec3 n) {
  vec3 q = n;
  // storms: vortices twist the flow around them
  float storm = 0.0; vec3 sc = vec3(0);
  for (int i = 0; i < 7; i++) {
    vec3 c = dirAt(i); float r = 0.04 + 0.1 * h31(uSeed + float(i) * 3.1); if (i == 0) r *= 1.8;
    vec3 d = n - c; d.y *= 1.7; float dd = length(d) / r;
    if (dd < 2.5) { q = rot(q, c, 2.2 * exp(-dd * dd) * (h31(uSeed + float(i)) < 0.5 ? 1.0 : -1.0)); }
    float s = exp(-dd * dd * 1.6); if (s > storm) { storm = s; sc = mix(uLight, uDark, step(0.6, h31(uSeed + float(i) * 7.7))) * (i == 0 ? vec3(1.15, 0.8, 0.7) : vec3(1.0)); }
  }
  float lat = q.y;
  float warp = 0.3 * fbm(q * 2.5 + uSeed, 7) + 0.08 * fbm(vec3(q.x * 8.0, q.y * 40.0, q.z * 8.0) + uSeed, 6);
  float b = lat + warp * uBands * 0.8;
  float k1 = 7.0 + 5.0 * h31(uSeed);
  float t = 0.5 + 0.24 * sin(b * k1 * 3.14159 + uSeed.x) + 0.14 * sin(b * 19.0 + uSeed.y) + 0.08 * sin(b * 43.0 + uSeed.z) + 0.1 * fbm(vec3(q.x * 3.0, q.y * 25.0, q.z * 3.0) + uSeed + 5.0, 5);
  vec3 col = mix(uDark, uLight, smoothstep(0.12, 0.88, t));
  col = mix(uBase, col, 0.45 + 0.3 * uBands);
  // fine streaks stretched along the jets, and eddies
  float st = fbm(vec3(q.x * 5.0, q.y * 110.0, q.z * 5.0) + uSeed, 6);
  col *= 0.92 + 0.16 * st;
  float edge = abs(sin(b * k1 * 3.14159 + uSeed.x));
  col = mix(col, mix(uLight, uBase, 0.4), (1.0 - smoothstep(0.0, 0.3, edge)) * 0.3 * (0.5 + fbm(q * 22.0 + uSeed, 5)));
  col = mix(col, sc, storm * 0.75);
  float pole = smoothstep(0.75, 0.98, abs(n.y)); col = mix(col, uDark * 0.8, pole * 0.5); // darker polar hoods
  return vec4(clamp(col, 0.0, 1.0), 0.5);
}

// ------------------------------------------------------------ ocean worlds
vec4 ocean(vec3 n) {
  vec3 p = n * 1.6 + uSeed;
  vec3 w = vec3(fbm(p * 1.3, 4), fbm(p * 1.3 + 5.2, 4), fbm(p * 1.3 + 9.1, 4));
  float h = fbm(p + w * 0.6, 9) + 0.25 * ridged(p * 3.0, 6) - 0.32;
  float sea = 0.02;
  float lat = abs(n.y);
  vec3 col; float height = 0.0;
  if (h < sea) {
    float dep = clamp((sea - h) * 4.0, 0.0, 1.0);
    col = mix(vec3(0.10, 0.36, 0.52), vec3(0.02, 0.09, 0.24), dep); // shallow shelves to deep ocean
  } else {
    float e = h - sea;
    float dry = smoothstep(0.1, 0.35, 0.5 * fbm(n * 5.0 + uSeed + 3.0, 5) + 0.5 - abs(lat - 0.4) * 1.4); // deserts in the subtropics
    vec3 green = uLight * 0.75, desert = vec3(0.70, 0.58, 0.40), rock = vec3(0.42, 0.37, 0.32);
    col = mix(green, desert, dry);
    col = mix(col, rock, smoothstep(0.12, 0.3, e));
    col = mix(col, vec3(0.95), smoothstep(0.3, 0.42, e + lat * 0.25)); // snow on high ground
    col *= 0.85 + 0.3 * fbm(n * 40.0 + uSeed, 4);
    height = e;
  }
  float ice = smoothstep(0.78, 0.86, lat + 0.06 * fbm(n * 8.0 + uSeed, 5));
  col = mix(col, vec3(0.93, 0.96, 1.0), ice);
  // weather: cyclones and frontal cloud bands
  vec3 cq = n;
  for (int i = 0; i < 5; i++) { vec3 c = dirAt(i + 10); float d = length(n - c) / 0.18; if (d < 2.0) cq = rot(cq, c, 3.0 * exp(-d * d) * sign(c.y)); }
  float cl = fbm(vec3(cq.x * 3.0, cq.y * 7.0, cq.z * 3.0) + uSeed + 40.0, 8);
  float itcz = exp(-pow(n.y / 0.08, 2.0)) * 0.25;
  float cover = smoothstep(0.05, 0.35, cl + itcz) * uClouds;
  col = mix(col, vec3(1.0), cover * 0.85);
  return vec4(col, height);
}

// ------------------------------------------------------------ lava worlds
vec4 lava(vec3 n) {
  vec3 p = n * 3.0 + uSeed;
  float crust = fbm(p + 0.5 * fbm(p * 1.7, 4), 8);
  float rift = pow(clamp(ridged(p * 1.3 + fbm(p * 2.0, 3), 6) - 0.3, 0.0, 1.0), 7.0);
  vec2 w = worley(n * 9.0 + uSeed + fbm(n * 6.0, 3) * 0.6);
  float crack = (1.0 - smoothstep(0.0, 0.035, w.y - w.x)) * smoothstep(0.1, 0.4, fbm(n * 4.0 + uSeed + 3.0, 4) + 0.3);
  float lake = smoothstep(0.06, -0.04, crust + 0.2);
  vec3 col = mix(uDark, uBase, 0.55 + crust) * (0.75 + 0.5 * fbm(n * 70.0, 4));
  float heat = clamp(rift * 1.4 + crack * 0.6 + lake, 0.0, 1.0);
  vec3 glow = mix(vec3(0.55, 0.08, 0.02), mix(uLight, vec3(1.0, 0.75, 0.3), 0.5), heat);
  col = mix(col, glow, smoothstep(0.0, 0.6, heat));
  return vec4(col, 0.5 + crust * 0.5);
}

// ------------------------------------------------------------ stellar photosphere (luminance map)
vec4 star(vec3 n) {
  vec2 g = worley(n * 95.0 + uSeed);
  float gran = smoothstep(0.0, 0.9, g.y - g.x);             // bright granule centres, dark lanes
  vec2 s = worley(n * 11.0 + uSeed + 7.0);
  float sup = smoothstep(0.0, 0.25, s.y - s.x);             // supergranulation network
  float fac = pow(fbm(n * 30.0 + uSeed, 5) * 0.5 + 0.5, 3.0);
  float l = 0.46 + 0.32 * gran + 0.08 * sup + 0.12 * fac;
  for (int i = 0; i < 9; i++) { // sunspot groups in the activity belts
    vec3 c = dirAt(i + 20); c.y = sign(c.y + 1e-3) * (0.12 + 0.4 * abs(c.y)); c = normalize(c);
    float r = 0.012 + 0.03 * h31(uSeed + float(i) * 5.3);
    float d = length(n - c) / r;
    l *= mix(1.0, 0.18, 1.0 - smoothstep(0.45, 0.6, d)) * mix(1.0, 0.65, (1.0 - smoothstep(0.9, 1.15, d)) * step(0.5, d));
  }
  return vec4(vec3(l), l);
}

void main() {
  float phi = vUv.x * 6.28318530718, th = (1.0 - vUv.y) * 3.14159265359;
  vec3 n = vec3(-cos(phi) * sin(th), cos(th), sin(phi) * sin(th));
  vec4 r = uKind == 0 ? gas(n) : uKind == 1 ? ocean(n) : uKind == 2 ? lava(n) : star(n);
  gl_FragColor = uOut == 0 ? vec4(r.rgb, 1.0) : vec4(vec3(r.a), 1.0);
}`;

let renderer = null, quad = null, mat = null;
const scene = new THREE.Scene(), cam = new THREE.Camera();
let softGL = false; // software rendering (no usable GPU): generated maps are kept small, or every frame would crawl
export function setExoRenderer(r) {
  renderer = r;
  try { const gl = r.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info'); softGL = /swiftshader|llvmpipe|software|basic render/i.test(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : ''); } catch (e) { softGL = false; }
}
export const exoGPU = () => !!renderer;
const hex = (c) => new THREE.Color(c);
const seedVec = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); const r = () => ((h = Math.imul(h ^ (h >>> 13), 1274126177)) >>> 0) / 4294967296; return new THREE.Vector3(r() * 200 - 100, r() * 200 - 100, r() * 200 - 100); };
function setup() {
  if (mat) return;
  mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false,
    uniforms: Object.fromEntries(['uSeed', 'uBase', 'uLight', 'uDark', 'uKind', 'uOut', 'uBands', 'uClouds'].map((k) => [k, { value: null }])) });
  quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); quad.frustumCulled = false; scene.add(quad);
}
function target(w, h, srgb) {
  const rt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping });
  rt.texture.wrapS = THREE.RepeatWrapping; rt.texture.anisotropy = 8;
  if (srgb) rt.texture.colorSpace = THREE.SRGBColorSpace;
  return rt;
}
// the palette's kind: gas giant / mini-Neptune / hot Jupiter use bands, ocean worlds continents, lava worlds rifts
export const exoKind = (p) => p.lava ? 2 : p.ocean ? 1 : p.bands ? 0 : -1;
// GPU work is split in horizontal strips. A big map is filled a few strips per frame (pumpExo), so generating
// a 4K surface never freezes the picture; the caller keeps its placeholder until the map is ready.
const jobs = [];
function setUniforms(u) {
  const U = mat.uniforms;
  U.uSeed.value = u.seed; U.uKind.value = u.kind; U.uBase.value = u.base; U.uLight.value = u.light; U.uDark.value = u.dark;
  U.uBands.value = u.bands; U.uClouds.value = u.clouds;
}
function renderStrips(rt, outMode, from, to, strips) {
  mat.uniforms.uOut.value = outMode;
  renderer.setRenderTarget(rt);
  const H = rt.height;
  for (let k = from; k < to; k++) {
    rt.scissor.set(0, Math.floor(k * H / strips), rt.width, Math.ceil(H / strips)); rt.scissorTest = true;
    if (k === strips - 1) rt.texture.generateMipmaps = true; // mipmaps once, after the last strip
    renderer.render(scene, cam);
  }
  rt.scissorTest = false;
}
function withState(fn) {
  const prevRT = renderer.getRenderTarget(), prevTM = renderer.toneMapping, prevAC = renderer.autoClear;
  renderer.toneMapping = THREE.NoToneMapping; renderer.autoClear = true;
  fn();
  renderer.setRenderTarget(prevRT); renderer.toneMapping = prevTM; renderer.autoClear = prevAC;
}
// call once per frame: renders up to `budget` strips of the queued maps
export function pumpExo(budget = 3) {
  if (!jobs.length || !renderer) return;
  withState(() => {
    while (budget > 0 && jobs.length) {
      const j = jobs[0], part = j.parts[0];
      setUniforms(j.u);
      const n = Math.min(budget, part.strips - part.next);
      renderStrips(part.rt, part.out, part.next, part.next + n, part.strips);
      part.next += n; budget -= n;
      if (part.next >= part.strips) j.parts.shift();
      if (!j.parts.length) { jobs.shift(); j.done(); }
    }
  });
}
export function renderExo(kind, p, seed, size = 4096, progressive = false) {
  setup();
  if (softGL) size = Math.min(size, 512);
  const u = { seed: seedVec(seed), kind, base: hex(p.base || '#888'), light: hex(p.light || '#bbb'), dark: hex(p.dark || '#444'), bands: p.bands ?? 1, clouds: p.clouds ? 1 : 0.35 };
  const colRT = target(size, size / 2, true), hRT = target(size / 2, size / 4, false);
  colRT.texture.generateMipmaps = hRT.texture.generateMipmaps = false;
  // strips of about 64 rows of a 4K map: a few milliseconds each
  const parts = [{ rt: colRT, out: 0, strips: Math.max(1, Math.round(colRT.height / 64)), next: 0 }, { rt: hRT, out: 1, strips: Math.max(1, Math.round(hRT.height / 64)), next: 0 }];
  const res = { map: colRT.texture, bump: hRT.texture, ready: false, dispose() { const i = jobs.indexOf(job); if (i >= 0) jobs.splice(i, 1); colRT.dispose(); hRT.dispose(); } };
  colRT.texture.userData.ready = false;
  const job = { u, parts, done() { res.ready = true; colRT.texture.userData.ready = true; res.onReady?.(); } };
  if (progressive) jobs.push(job);
  else withState(() => { setUniforms(u); for (const pt of parts) renderStrips(pt.rt, pt.out, 0, pt.strips, pt.strips); job.done(); });
  return res;
}
// one shared 4K photosphere for every star without its own map (the star shader tints it by temperature).
// A 512 px version is made at once; the 4K one is built over a few frames and handed to `onReady` callbacks.
let starSmall = null, starBig = null;
const starWait = [];
export function starSurface(onReady) {
  if (!renderer) return null;
  if (starBig?.ready) return starBig.map;
  if (!starSmall) starSmall = renderExo(3, {}, 'photosphere', 512).map;
  if (!starBig) { starBig = renderExo(3, {}, 'photosphere', 4096, true); starBig.onReady = () => { for (const f of starWait.splice(0)) f(starBig.map); }; }
  if (onReady) starWait.push(onReady);
  return starSmall;
}
