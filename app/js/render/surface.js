// GPU-generated surface maps for bodies that no spacecraft has mapped (or that only exist in the sandbox).
// Every texel is computed from its 3D direction on the sphere, so there are no seams and no stretched blobs
// at the poles. The look is driven by what is actually known about each body: albedo and colour from
// photometry/spectra (tholin-reddened ices, methane frost, crystalline water ice, carbonaceous or stony
// regolith), impact craters with a power-law size distribution, simple-to-complex crater shapes, degraded old
// craters and bright fresh ones with rays, large basins, and the regional albedo patterns seen on the bodies
// that have been imaged (Pluto, Charon, Ceres, Vesta, Arrokoth, Bennu, Ryugu, comet nuclei).
// Output: an sRGB colour map and a height map used as a bump map, both equirectangular and mipmapped.
import * as THREE from 'three';

const VERT = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const FRAG = `
precision highp float;
varying vec2 vUv;
uniform vec3 uSeed; uniform int uMode;
uniform vec3 uBase, uLight, uDark, uIceCol, uTholCol, uSpotCol;
uniform float uCrater, uRelief, uMottle, uIce, uThol, uFresh, uSmooth, uRidge, uComet, uPolar;
uniform vec4 uBasin, uSpot;
float h31(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
vec3 h33(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float gnoise(vec3 p) { // gradient noise
  vec3 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  #define G(o) dot(h33(i + o) * 2.0 - 1.0, f - o)
  return mix(mix(mix(G(vec3(0,0,0)), G(vec3(1,0,0)), u.x), mix(G(vec3(0,1,0)), G(vec3(1,1,0)), u.x), u.y),
             mix(mix(G(vec3(0,0,1)), G(vec3(1,0,1)), u.x), mix(G(vec3(0,1,1)), G(vec3(1,1,1)), u.x), u.y), u.z);
}
float fbm(vec3 p, int o) { float a = 0.5, s = 0.0; for (int k = 0; k < 8; k++) { if (k >= o) break; s += a * gnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
float ridged(vec3 p, int o) { float a = 0.5, s = 0.0; for (int k = 0; k < 6; k++) { if (k >= o) break; s += a * (1.0 - abs(gnoise(p))); p = p * 2.1 + 9.7; a *= 0.5; } return s; }
// craters: jittered cells over several octaves; returns height and accumulates fresh-ejecta brightness
float craters(vec3 n, out float fresh, out float floorMask) {
  float h = 0.0; fresh = 0.0; floorMask = 0.0;
  for (int o = 0; o < 6; o++) {
    float f = 2.2 * pow(2.0, float(o));
    float dens = uCrater * (0.35 + 0.1 * float(o)); // more small craters than big ones (N ~ D^-2)
    vec3 p = n * f + uSeed + float(o) * 11.3, c0 = floor(p);
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
      vec3 c = c0 + vec3(x, y, z), r3 = h33(c);
      if (h31(c + 7.7) > dens) continue;
      vec3 ctr = c + 0.15 + 0.7 * r3;
      float rad = (0.18 + 0.32 * h31(c + 3.1)) ;
      float d = length(p - ctr) / rad;
      if (d > 2.6) continue;
      float age = h31(c + 5.3); // 0 = fresh, 1 = degraded
      float depth = uRelief * rad / f * (1.0 - 0.75 * age) * (o < 2 ? 0.55 : 1.0); // big craters are shallower (complex)
      float bowl = d < 1.0 ? (d * d - 1.0) : 0.0;
      if (o < 2 && d < 0.35) bowl += 0.35 * (1.0 - d / 0.35); // central peak / flat floor of complex craters
      float rim = 0.28 * exp(-pow((d - 1.0) / (0.22 + 0.25 * age), 2.0));
      float ejecta = d > 1.0 ? 0.08 * exp(-(d - 1.0) * 2.2) : 0.0;
      h += depth * (bowl + rim + ejecta);
      floorMask = max(floorMask, (1.0 - smoothstep(0.6, 1.0, d)) * (1.0 - age));
      if (age < 0.18) { // fresh crater: bright ejecta and rays
        vec3 t = normalize(p - ctr + 1e-4);
        float rays = pow(abs(gnoise(t * 9.0 + c)), 0.5);
        fresh = max(fresh, (1.0 - age / 0.18) * (d < 1.0 ? 0.6 : exp(-(d - 1.0) * 1.4) * (0.35 + 0.65 * rays)));
      }
    }
  }
  return h;
}
void main() {
  float phi = vUv.x * 6.28318530718, th = (1.0 - vUv.y) * 3.14159265359;
  vec3 n = vec3(-cos(phi) * sin(th), cos(th), sin(phi) * sin(th));
  vec3 q = n + uSeed * 0.013;
  float fresh, fl;
  float big = fbm(q * 1.6, 5), mid = fbm(q * 5.0 + 3.0, 5), fine = fbm(q * 22.0, 4);
  float h = 0.06 * uRelief * (big + 0.35 * mid) * (1.0 - uSmooth);
  if (uRidge > 0.0) h += uRidge * 0.05 * (ridged(q * 3.0, 5) - 0.5); // fractured ice / tectonic ridges
  h += craters(n, fresh, fl) * (1.0 - 0.6 * uSmooth);
  if (uBasin.w > 0.0) { // a large impact basin (e.g. Vesta's Rheasilvia)
    float t = acos(clamp(dot(n, normalize(uBasin.xyz)), -1.0, 1.0)) / uBasin.w;
    h += uRelief * 0.12 * (t < 1.0 ? (t * t - 1.0) + 0.4 * exp(-t * t / 0.04) : 0.25 * exp(-pow((t - 1.0) / 0.15, 2.0)));
    if (t < 1.3) h += uRelief * 0.02 * ridged(q * 9.0, 3);
  }
  if (uMode == 1) { gl_FragColor = vec4(vec3(clamp(0.5 + h * 3.0, 0.0, 1.0)), 1.0); return; }
  // albedo: regional units (low frequency) + mottling + fine regolith texture
  float unit = smoothstep(-0.25, 0.25, big + 0.4 * mid);
  vec3 col = mix(uDark, uBase, 0.35 + 0.65 * unit);
  col = mix(col, uLight, uMottle * smoothstep(0.1, 0.5, mid + 0.3 * fine));
  col *= 0.88 + 0.24 * (fine * 0.5 + 0.5);
  // tholins: reddish-brown organic deposits, strongest in old dark terrains (Pluto's Cthulhu, Makemake)
  if (uThol > 0.0) col = mix(col, uTholCol, uThol * smoothstep(0.05, 0.45, -big + 0.3 * mid + 0.2));
  // volatile frost (N2/CH4 on Eris, Makemake, Pluto): bright, smooth, fills low ground and polar regions
  if (uIce > 0.0) {
    float x = 0.45 * big + 0.25 * mid - h * 4.0 + uPolar * (abs(n.y) - 0.5) * 0.5;
    float frost = smoothstep(0.15 - 0.5 * uIce, 0.4 - 0.5 * uIce, x);
    col = mix(col, uIceCol * (0.95 + 0.1 * fine), frost);
  }
  // crater floors in old terrain are a bit darker, fresh ejecta are brighter and bluer (less space-weathered)
  col *= 1.0 - 0.12 * fl;
  col = mix(col, uLight * vec3(0.97, 1.0, 1.05), clamp(fresh * uFresh, 0.0, 0.85));
  // comet nuclei: very dark with smooth dust plains, cliffs and a few bright exposed-ice patches
  if (uComet > 0.0) {
    float ice = smoothstep(0.8, 0.86, gnoise(q * 14.0) * 0.5 + 0.5 + 0.2 * fine);
    col = mix(col, vec3(0.45, 0.47, 0.5), ice * 0.5 * uComet);
  }
  if (uSpot.w > 0.0) { // a dark red spot (Haumea's "Emily" region)
    float t = acos(clamp(dot(n, normalize(uSpot.xyz)), -1.0, 1.0)) / uSpot.w;
    col = mix(col, uSpotCol, (1.0 - smoothstep(0.45, 1.15, t + 0.45 * mid + 0.25 * fine)) * 0.7);
  }
  // shading from slopes is left to the bump map; only gentle cavity darkening is baked in
  col *= 0.92 + 0.5 * clamp(h * 2.0, -0.15, 0.15);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0); // linear: the sRGB target encodes on write
}`;

// recipes: colours are linear-ish albedo tints (hex, sRGB), the rest 0..1
const hex = (h) => new THREE.Color(h);
export const SURFACES = {
  // --- dwarf planets and large KBOs (colour/albedo from photometry and spectroscopy)
  eris: { base: '#d4d0c8', light: '#fbfaf7', dark: '#9c948a', ice: 0.6, iceCol: '#fdfcfa', thol: 0.25, tholCol: '#b0927c', crater: 0.45, relief: 0.6, mottle: 0.4, smooth: 0.4, polar: 0.5 }, // albedo 0.96, methane frost
  makemake: { base: '#bd8a6a', light: '#ecdcd0', dark: '#6e3c28', ice: 0.3, iceCol: '#f1e8e0', thol: 0.7, tholCol: '#84452d', crater: 0.4, relief: 0.6, mottle: 0.55, smooth: 0.35, polar: 0.6 }, // albedo 0.82, CH4 ice, reddish
  haumea: { base: '#d6d8da', light: '#f5f7f9', dark: '#9b9c9e', ice: 0.2, iceCol: '#f7fafc', crater: 0.55, relief: 0.8, mottle: 0.35, spot: [0.6, 0.2, 0.77, 0.4], spotCol: '#7a4a40', fresh: 0.6 }, // crystalline water ice + dark red spot
  gonggong: { base: '#a65d44', light: '#c98a6e', dark: '#5a2c1f', ice: 0.15, iceCol: '#d9b4a0', thol: 0.6, tholCol: '#7b3522', crater: 0.55, relief: 0.8, mottle: 0.35 }, // very red, some methane
  quaoar: { base: '#a87866', light: '#d0a896', dark: '#5f3c30', thol: 0.45, tholCol: '#7f4636', crater: 0.6, relief: 0.9, mottle: 0.35, ice: 0.08, iceCol: '#e1d3cb' },
  sedna: { base: '#b45a3c', light: '#d38a6a', dark: '#6a2c1c', thol: 0.7, tholCol: '#8c3a22', crater: 0.6, relief: 0.8, mottle: 0.3 }, // one of the reddest objects known
  orcus: { base: '#a3a19d', light: '#d7d6d3', dark: '#5f5c58', ice: 0.25, iceCol: '#dfe4ea', crater: 0.6, relief: 0.9, mottle: 0.35, ridge: 0.3 }, // neutral grey, water ice
  salacia: { base: '#6f6b67', light: '#99948f', dark: '#3b3835', crater: 0.65, relief: 1, mottle: 0.3 },
  varuna: { base: '#a37a68', light: '#c9a593', dark: '#5c3d31', thol: 0.4, tholCol: '#7d4432', crater: 0.6, relief: 1, mottle: 0.3 },
  ixion: { base: '#a3735f', light: '#c99f8b', dark: '#5a3a2d', thol: 0.45, tholCol: '#7d4230', crater: 0.6, relief: 1, mottle: 0.3 },
  arrokoth: { base: '#b8694d', light: '#d99a80', dark: '#6e3424', thol: 0.5, tholCol: '#8b3d27', crater: 0.15, relief: 0.6, mottle: 0.45, smooth: 0.5 }, // smooth, mottled, few craters
  // --- centaurs
  chiron: { base: '#7e7f82', light: '#a9aaad', dark: '#48494c', crater: 0.6, relief: 1, mottle: 0.3, comet: 0.4 },
  chariklo: { base: '#5d4c45', light: '#85726a', dark: '#2f2622', crater: 0.65, relief: 1, mottle: 0.3, ice: 0.08, iceCol: '#b8b4b2' },
  pholus: { base: '#9c503a', light: '#c07a60', dark: '#55261a', thol: 0.6, tholCol: '#7a3220', crater: 0.6, relief: 1, mottle: 0.3 },
  // --- asteroids by spectral class
  C: { base: '#4a4743', light: '#6c6862', dark: '#2a2826', crater: 0.85, relief: 1.2, mottle: 0.25, fresh: 0.35 },
  S: { base: '#8c8170', light: '#b8ad99', dark: '#5a5145', crater: 0.9, relief: 1.2, mottle: 0.35, fresh: 0.7 },
  V: { base: '#9e978b', light: '#d6d0c5', dark: '#5c564d', crater: 0.9, relief: 1.2, mottle: 0.55, fresh: 0.8, basin: [0, -1, 0, 0.75] }, // Vesta: Rheasilvia at the south pole
  M: { base: '#9a9893', light: '#c6c4bf', dark: '#5f5d59', crater: 0.85, relief: 1.1, mottle: 0.3, fresh: 0.5 },
  B: { base: '#86888c', light: '#b0b3b8', dark: '#4e5054', crater: 0.85, relief: 1.1, mottle: 0.3, fresh: 0.5 },
  D: { base: '#4d3f37', light: '#6e5d52', dark: '#2a211c', crater: 0.8, relief: 1.1, mottle: 0.25, fresh: 0.25 },
  comet: { base: '#2f2c29', light: '#5d5852', dark: '#151311', crater: 0.25, relief: 1.2, mottle: 0.4, comet: 1, smooth: 0.3, ridge: 0.4 },
};
// which recipe each small body uses
export const SB_SURFACE = {
  eris: 'eris', makemake: 'makemake', haumea: 'haumea', gonggong: 'gonggong', quaoar: 'quaoar', sedna: 'sedna', orcus: 'orcus', salacia: 'salacia',
  varuna: 'varuna', ixion: 'ixion', arrokoth: 'arrokoth', chiron: 'chiron', chariklo: 'chariklo', pholus: 'pholus',
  pallas: 'B', vesta: 'V', hygiea: 'C', juno3: 'S', interamnia: 'C', europa52: 'C', davida: 'C', sylvia: 'D', psyche: 'M', lutetia: 'M', ida: 'S', mathilde: 'C',
  gaspra: 'S', eros: 'S', ganymed: 'S', itokawa: 'S', ryugu: 'C', bennu: 'C', apophis: 'S', didymos: 'S', phaethon: 'B', toutatis: 'S', hektor: 'D', patroclus: 'D', eurybates: 'C',
};

// a generic recipe from an old-style palette {base, light, dark, craters}
export function recipeFromPalette(p) {
  return { base: p.base, light: p.light, dark: p.dark, crater: Math.min(1, (p.craters ?? 0.7) * 1.05), relief: 1, mottle: 0.35, fresh: 0.5 };
}

let renderer = null, quad = null, mat = null;
const scene = new THREE.Scene(), cam = new THREE.Camera();
export function setSurfaceRenderer(r) { renderer = r; }
export const surfaceGPU = () => !!renderer;
function setup() {
  if (mat) return;
  mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false,
    uniforms: Object.fromEntries(['uSeed', 'uMode', 'uBase', 'uLight', 'uDark', 'uIceCol', 'uTholCol', 'uSpotCol', 'uCrater', 'uRelief', 'uMottle', 'uIce', 'uThol', 'uFresh', 'uSmooth', 'uRidge', 'uComet', 'uPolar', 'uBasin', 'uSpot'].map((k) => [k, { value: null }])) });
  quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); quad.frustumCulled = false; scene.add(quad);
}
const seedVec = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); const r = () => ((h = Math.imul(h ^ (h >>> 13), 1274126177)) >>> 0) / 4294967296; return new THREE.Vector3(r() * 200 - 100, r() * 200 - 100, r() * 200 - 100); };
function target(w, h) {
  const rt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping });
  rt.texture.wrapS = THREE.RepeatWrapping; rt.texture.anisotropy = 8;
  return rt;
}
// returns { map, bump, dispose }
export function renderSurface(recipe, seed, size = 2048) {
  setup();
  const R = recipe, U = mat.uniforms;
  U.uSeed.value = seedVec(seed);
  U.uBase.value = hex(R.base); U.uLight.value = hex(R.light); U.uDark.value = hex(R.dark);
  U.uIceCol.value = hex(R.iceCol || R.light); U.uTholCol.value = hex(R.tholCol || R.dark); U.uSpotCol.value = hex(R.spotCol || R.dark);
  for (const [u, k, d] of [['uCrater', 'crater', 0.7], ['uRelief', 'relief', 1], ['uMottle', 'mottle', 0.35], ['uIce', 'ice', 0], ['uThol', 'thol', 0], ['uFresh', 'fresh', 0.5], ['uSmooth', 'smooth', 0], ['uRidge', 'ridge', 0], ['uComet', 'comet', 0], ['uPolar', 'polar', 0]]) U[u].value = R[k] ?? d;
  U.uBasin.value = new THREE.Vector4(...(R.basin || [0, 0, 0, 0]));
  U.uSpot.value = new THREE.Vector4(...(R.spot || [0, 0, 0, 0]));
  const prevRT = renderer.getRenderTarget(), prevTM = renderer.toneMapping, prevAC = renderer.autoClear;
  renderer.toneMapping = THREE.NoToneMapping; renderer.autoClear = true;
  const colRT = target(size, size / 2), hRT = target(size / 2, size / 4);
  colRT.texture.colorSpace = THREE.SRGBColorSpace; // stored as sRGB (8-bit precision where the eye needs it)
  U.uMode.value = 0; renderer.setRenderTarget(colRT); renderer.render(scene, cam);
  U.uMode.value = 1; renderer.setRenderTarget(hRT); renderer.render(scene, cam);
  renderer.setRenderTarget(prevRT); renderer.toneMapping = prevTM; renderer.autoClear = prevAC;
  return { map: colRT.texture, bump: hRT.texture, dispose() { colRT.dispose(); hRT.dispose(); } };
}
