// Shaders: analytic ray-traced eclipse / ring shadows, Earth oceans + night side,
// physically based atmospheric scattering, Sun limb darkening, black-hole accretion disk, star field.
import * as THREE from 'three';

export const MAX_OCC = 6;
export const LIGHT_SLOTS = 4; // = STAR_LIGHTS in app.js

// Fraction of a light source's disc (direction sd, distance dS, angular radius aS) hidden from p by one
// occluder. The occluder is an ellipsoid: o = (centre, mean radius), M maps world offsets from its centre
// into the space where it is the unit sphere, so a tidally stretched moon or an elongated asteroid casts a
// shadow of its real shape (for a sphere M = I / r). Angles come from atan(cross, dot), not acos(dot): near
// 1.0 a 32-bit acos is quantised to ~3e-4 rad, coarser than the Sun's disc (4.6e-3 rad), which made the
// edges of an eclipse shadow blocky.
const OCC_GLSL = /* glsl */`
float occCover(vec3 p, vec3 sd, float dS, float aS, vec4 o, mat3 M) {
  vec3 toO = o.xyz - p; float t = dot(toO, sd);
  if (t <= 0.0 || t > dS) return 0.0;
  float dO = length(toO), perp = length(cross(toO, sd));
  vec3 q = M * (-toO), dd = M * sd; // the light ray in the occluder's unit-sphere space
  float qd = dot(q, dd);
  float m = sqrt(max(dot(q, q) - qd * qd / max(dot(dd, dd), 1e-30), 0.0)); // closest approach in silhouette radii
  float rEff = perp > o.w * 1e-3 && m > 1e-6 ? perp / m : o.w; // silhouette radius towards this ray
  float aO = asin(clamp(rEff / dO, 0.0, 1.0));
  float sep = atan(perp, t);
  if (sep >= aS + aO) return 0.0;
  float full = aO >= aS ? 1.0 : (aO * aO) / (aS * aS);
  float lo = abs(aS - aO);
  return sep <= lo ? full : full * (1.0 - smoothstep(lo, aS + aO, sep));
}
`;

const SHADOW_GLSL = /* glsl */`
uniform vec3 uSunPos; uniform float uSunR; uniform float uShadowsOn;
uniform vec4 uOcc[${MAX_OCC}]; uniform mat3 uOccM[${MAX_OCC}]; uniform int uOccN;
uniform vec4 uLight[${LIGHT_SLOTS}];
uniform float uRingOn; uniform vec3 uRingN; uniform vec3 uRingC; uniform vec2 uRingR; uniform sampler2D uRingTex;
varying vec3 vWPos;
${OCC_GLSL}
// fraction of a light source (centre src, radius srcR) visible from p: soft penumbra from the apparent sizes
// of source and occluder, plus the planet's own rings
float shadowFrom(vec3 p, vec3 src, float srcR) {
  if (uShadowsOn < 0.5) return 1.0;
  vec3 toS = src - p; float dS = length(toS); vec3 sd = toS / dS;
  float aS = asin(clamp(srcR / dS, 0.0, 1.0));
  float vis = 1.0;
  for (int i = 0; i < ${MAX_OCC}; i++) {
    if (i >= uOccN) break;
    if (length(uOcc[i].xyz - src) < uOcc[i].w) continue; // the light is this body itself (a glowing, molten world)
    vis *= 1.0 - occCover(p, sd, dS, aS, uOcc[i], uOccM[i]);
  }
  if (uRingOn > 0.5) {
    float den = dot(sd, uRingN);
    if (abs(den) > 1e-5) {
      float t = dot(uRingC - p, uRingN) / den;
      if (t > 0.0) {
        float r = length(p + sd * t - uRingC);
        if (r > uRingR.x && r < uRingR.y) {
          float a = texture2D(uRingTex, vec2((r - uRingR.x) / (uRingR.y - uRingR.x), 0.5)).a;
          vis *= 1.0 - a * 0.9;
        }
      }
    }
  }
  return vis;
}
float sunVisibility(vec3 p) { return shadowFrom(p, uSunPos, uSunR); }
// each of the scene's point lights (stars, a quasar, a molten planet) is shadowed on its own
float lightVisibility(int k, vec3 p) {
  if (k >= ${LIGHT_SLOTS}) return 1.0;
  vec4 L = uLight[k];
  return L.w > 0.0 ? shadowFrom(p, L.xyz, L.w) : 1.0;
}
`;
// three's light loop with a per-light shadow term
const LIGHTS_BEGIN = THREE.ShaderChunk.lights_fragment_begin.replace('getPointLightInfo( pointLight, geometryPosition, directLight );',
  'getPointLightInfo( pointLight, geometryPosition, directLight );\n\t\tif ( directLight.visible ) directLight.color *= lightVisibility( UNROLLED_LOOP_INDEX, vWPos );');
if (LIGHTS_BEGIN === THREE.ShaderChunk.lights_fragment_begin) console.warn('materials: point light loop not found, per-light shadows off');

// shared by every lit material: world position (w = source radius, 0 = unused) of each point light
export const LIGHT_U = { value: Array.from({ length: LIGHT_SLOTS }, () => new THREE.Vector4()) };
const occUniforms = () => ({
  uSunPos: { value: new THREE.Vector3() }, uSunR: { value: 695700 }, uShadowsOn: { value: 1 },
  uOcc: { value: Array.from({ length: MAX_OCC }, () => new THREE.Vector4()) },
  uOccM: { value: Array.from({ length: MAX_OCC }, () => new THREE.Matrix3()) }, uOccN: { value: 0 },
  uLight: LIGHT_U,
});

// Patch a MeshStandardMaterial with shadows + optional extras. Returns the shared uniforms object.
export function patchPlanetMaterial(mat, opts = {}) {
  const u = {
    ...occUniforms(),
    uRingOn: { value: 0 }, uRingN: { value: new THREE.Vector3(0, 1, 0) }, uRingC: { value: new THREE.Vector3() },
    uRingR: { value: new THREE.Vector2(1, 2) }, uRingTex: { value: opts.ringTex || null },
    uNight: { value: opts.night || null }, uSunDirView: { value: new THREE.Vector3(1, 0, 0) },
    uHeat: { value: new THREE.Color(0, 0, 0) }, uTime: { value: 0 },
    uHeatP: { value: new THREE.Vector3() }, uHeatD: { value: new THREE.Vector4(0, 1, 0, -2) },
    uR: { value: 1 }, uTexelKm: { value: 10 }, uSeed: { value: 0 }, uCrater: { value: 0.8 },
    uHeightTex: { value: opts.height || null }, uHeight: { value: new THREE.Vector3(0, 1, 0) }, uHeightLE: { value: 0 },
  };
  mat.userData.u = u;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    let vs = 'varying vec3 vWPos; varying vec3 vLPos;\n' + sh.vertexShader.replace('#include <project_vertex>',
      '#include <project_vertex>\n vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vLPos = position;');
    if (opts.height) {
      // real elevation map, 16-bit packed in R (high byte) + G (low byte); manual bilinear so bytes never blend
      vs = `uniform sampler2D uHeightTex; uniform vec3 uHeight; uniform float uHeightLE; // lo km, hi km, scale (unit sphere per km); byte order
      float hAt(ivec2 p, ivec2 sz) { p.x = (p.x % sz.x + sz.x) % sz.x; p.y = clamp(p.y, 0, sz.y - 1);
        vec2 c = texelFetch(uHeightTex, p, 0).rg; if (uHeightLE > 0.5) c = c.gr; return (c.r * 255.0 * 256.0 + c.g * 255.0) / 65535.0; }
      float heightKm(vec2 uvv) {
        ivec2 sz = textureSize(uHeightTex, 0);
        vec2 f = uvv * vec2(sz) - 0.5; ivec2 i = ivec2(floor(f)); vec2 t = fract(f);
        float a = mix(hAt(i, sz), hAt(i + ivec2(1, 0), sz), t.x), b = mix(hAt(i + ivec2(0, 1), sz), hAt(i + ivec2(1, 1), sz), t.x);
        return mix(uHeight.x, uHeight.y, mix(a, b, t.y));
      }
      ` + vs.replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed += normal * (heightKm(vec2(uv.x, 1.0 - uv.y)) * uHeight.z);`);
    }
    sh.vertexShader = vs;
    let f = SHADOW_GLSL + `
      uniform sampler2D uNight; uniform vec3 uSunDirView; uniform vec3 uHeat; uniform float uTime;
      uniform vec3 uHeatP; uniform vec4 uHeatD;
      uniform float uR, uTexelKm, uSeed, uCrater; varying vec3 vLPos;
      // ---- close-up surface detail: below the resolution of the map, fractal relief and albedo
      // variation are synthesised so a surface never turns into a smear when the camera is close.
      float dHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float dNoise(vec3 x) {
        vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(dHash(i), dHash(i + vec3(1, 0, 0)), f.x), mix(dHash(i + vec3(0, 1, 0)), dHash(i + vec3(1, 1, 0)), f.x), f.y),
                   mix(mix(dHash(i + vec3(0, 0, 1)), dHash(i + vec3(1, 0, 1)), f.x), mix(dHash(i + vec3(0, 1, 1)), dHash(i + vec3(1, 1, 1)), f.x), f.y), f.z) * 2.0 - 1.0;
      }
      // returns (height km, albedo factor)
      vec2 surfaceDetail(vec3 pKm, float kmPerPx) {
        float h = 0.0, a = 0.0;
        float lam = uTexelKm * 2.5; // start just below what the map resolves
        for (int i = 0; i < 7; i++) {
          float vis = smoothstep(1.5 * kmPerPx, 5.0 * kmPerPx, lam); // only octaves bigger than a pixel
          if (vis <= 0.0) break;
          vec3 q = pKm / lam + float(i) * 17.31 + uSeed;
          float n = dNoise(q), c = 1.0 - abs(dNoise(q * 1.7 + 5.3)); // smooth hills + sharp ridges
          h += vis * lam * (0.035 * n + 0.03 * c * c);
          // impact craters: at most one per cell, bowl with a raised rim (depth ~ 0.2 diameter)
          vec3 cell = floor(q * 0.5), loc = q * 0.5 - cell;
          float ch = dHash(cell + 3.7);
          if (ch < uCrater * 0.55) {
            vec3 cc = 0.3 + 0.4 * vec3(dHash(cell + 1.1), dHash(cell + 2.2), dHash(cell + 4.4));
            float cr = 0.08 + 0.17 * dHash(cell + 7.7), dd = length(loc - cc) / cr;
            float prof = dd < 1.0 ? (dd * dd - 1.0) : 0.25 * exp(-pow((dd - 1.0) * 3.5, 2.0));
            h += vis * prof * cr * 2.0 * lam * 0.2;
            a += vis * (dd < 1.0 ? 0.06 : 0.0) + vis * 0.08 * exp(-pow((dd - 1.0) * 5.0, 2.0)); // bright fresh rims
          }
          a += vis * (0.11 * n);
          lam *= 0.42;
        }
        return vec2(h, a);
      }
      vec3 detailNormal(vec3 surfPos, vec3 n, float h) {
        vec3 sx = dFdx(surfPos), sy = dFdy(surfPos);
        vec3 r1 = cross(sy, n), r2 = cross(n, sx); float det = dot(sx, r1);
        vec2 dh = vec2(dFdx(h), dFdy(h));
        vec3 g = abs(det) * n - sign(det) * (dh.x * r1 + dh.y * r2);
        return det == 0.0 || dot(g, g) <= 0.0 ? n : normalize(g);
      }
    ` + sh.fragmentShader;
    if (opts.detail) {
      f = f.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        float kmPerPx = length(fwidth(vWPos));
        // positions on the globe carry float precision of ~1e-7 of the radius (0.3 m on Mars): when a pixel
        // is not much bigger than that, the slope of the synthetic relief turns into noise, so it fades out
        float minPx = uR * 1.5e-6;
        float pxMin = min(length(dFdx(vWPos)), length(dFdy(vWPos))); // the finer direction (grazing views are anisotropic)
        vec2 sd = kmPerPx < uTexelKm && pxMin > minPx ? surfaceDetail(normalize(vLPos) * uR, kmPerPx) * smoothstep(minPx, minPx * 4.0, pxMin) : vec2(0.0);
        #ifdef OCEAN_DETAIL
        sd *= 1.0 - oceanMaskD;
        #endif
        if (sd.x != 0.0) normal = detailNormal(-vViewPosition, normal, sd.x);
        diffuseColor.rgb *= 1.0 + sd.y;`);
      if (opts.ocean) {
        f = f.replace('#include <normal_fragment_maps>', `float oceanMaskD = smoothstep(0.015, 0.09, diffuseColor.b - diffuseColor.r) * smoothstep(0.35, 0.15, diffuseColor.g);
        #define OCEAN_DETAIL
        #include <normal_fragment_maps>`);
      }
    }
    if (opts.ocean) {
      f = f.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float oceanMask = smoothstep(0.015, 0.09, diffuseColor.b - diffuseColor.r) * smoothstep(0.35, 0.15, diffuseColor.g);
        roughnessFactor = mix(roughnessFactor, 0.38, oceanMask);`);
    }
    f = f.replace('#include <lights_fragment_begin>', LIGHTS_BEGIN);
    let em = `#include <emissivemap_fragment>
      // impact heating: molten region (uHeatD.w = cos of its angular radius; < -1.5 means global).
      // uHeat.x = heat level 0..2 (~ surface temperature 600..2300 K). Glow colour follows a blackbody;
      // as it cools a dark crust spreads and only the cracks between plates keep glowing.
      float hl = uHeat.x;
      if (hl > 0.004) {
        float hc = dot(normalize(vWPos - uHeatP), uHeatD.xyz);
        float hm = uHeatD.w < -1.5 ? 1.0 : smoothstep(uHeatD.w - 0.06, uHeatD.w + 0.03, hc);
        float centre = uHeatD.w < -1.5 ? 1.0 : smoothstep(uHeatD.w, 1.0, hc); // hottest at the impact point
        vec3 lq = normalize(vLPos) * 6.0 + uSeed;
        float f1 = dNoise(lq * 1.0) * 0.5 + dNoise(lq * 2.1 + 3.1) * 0.25 + dNoise(lq * 4.3 + 7.7) * 0.125 + dNoise(lq * 9.1 + 1.3) * 0.0625;
        float cracks = pow(1.0 - abs(dNoise(lq * 3.0 + uTime * 0.02) ), 6.0) + 0.6 * pow(1.0 - abs(dNoise(lq * 7.0 - uTime * 0.03)), 8.0);
        float t = clamp(hl * (0.55 + 0.45 * centre) / 2.0, 0.0, 1.0);
        float molten = smoothstep(0.55, 0.9, t + f1 * 0.25); // fully liquid surface where it is hottest
        float glow = mix(cracks * (0.35 + 0.65 * smoothstep(0.1, 0.5, t)), 0.8 + 0.2 * f1, molten);
        vec3 bb = vec3(1.0, 0.18 + 0.62 * t * t, 0.03 + 0.4 * t * t * t) * (0.3 + 1.4 * t * t);
        totalEmissiveRadiance += bb * glow * hm;
        diffuseColor.rgb *= 1.0 - 0.75 * hm * smoothstep(0.05, 0.4, t); // fresh basaltic crust is dark
      }`;
    if (opts.night) {
      em += `
      float ndlN = dot(normalize(normal), uSunDirView);
      float dark = 1.0 - smoothstep(-0.18, 0.12, ndlN) * sunVisibility(vWPos);
      totalEmissiveRadiance += texture2D(uNight, vMapUv).rgb * dark * 1.6;`;
    }
    f = f.replace('#include <emissivemap_fragment>', em);
    sh.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => 'planet' + (opts.ocean ? 'o' : '') + (opts.night ? 'n' : '') + (opts.height ? 'h' : '') + (opts.detail ? 'd' : '');
  return u;
}

// Spacecraft, rovers and landers: shadowed by the large bodies around the camera (one shared occluder list,
// filled by app.js), so the ISS goes dark in the Earth's shadow and a rover sees night fall.
export const CRAFT_U = { ...occUniforms(), uRingOn: { value: 0 }, uRingN: { value: new THREE.Vector3(0, 1, 0) }, uRingC: { value: new THREE.Vector3() }, uRingR: { value: new THREE.Vector2(1, 2) }, uRingTex: { value: null } };
export function patchCraftMaterial(mat) {
  if (!mat || !mat.isMeshStandardMaterial || mat.userData.craft || mat.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) return;
  mat.userData.craft = true;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, CRAFT_U);
    sh.vertexShader = 'varying vec3 vWPos;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = SHADOW_GLSL + sh.fragmentShader.replace('#include <lights_fragment_begin>', LIGHTS_BEGIN)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.indirectSpecular *= mix(0.25, 1.0, sunVisibility(vWPos));'); // the studio reflections dim in shadow too
  };
  mat.customProgramCacheKey = () => 'craft';
  mat.needsUpdate = true;
}

// ---------------------------------------------------------------- atmosphere (Rayleigh + Mie single scattering)
export function atmosphereMaterial(p, R) {
  const toR = R * 1000; // per-metre coefficients -> per planet radius
  const atmR = 1 + p.height / R;
  return new THREE.ShaderMaterial({
    uniforms: {
      uCam: { value: new THREE.Vector3() }, uSun: { value: new THREE.Vector3(1, 0, 0) },
      uAtm: { value: atmR }, uHr: { value: p.Hr / R }, uHm: { value: p.Hm / R },
      uBR: { value: new THREE.Vector3(...p.rayleigh).multiplyScalar(toR) }, uBM: { value: p.mie * toR },
      uG: { value: p.g }, uI: { value: p.sun }, uVis: { value: 1 },
      // moons (and anything else) between the air and the Sun, in planet radii: their shadow darkens the sky too
      uAOcc: { value: Array.from({ length: MAX_OCC }, () => new THREE.Vector4()) },
      uAOccM: { value: Array.from({ length: MAX_OCC }, () => new THREE.Matrix3()) }, uAOccN: { value: 0 }, uSunA: { value: 0.00465 },
    },
    vertexShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vRay;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vRay = wp.xyz - cameraPosition;
        gl_Position = projectionMatrix * viewMatrix * wp;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform vec3 uCam; uniform vec3 uSun; uniform float uAtm, uHr, uHm, uBM, uG, uI, uVis; uniform vec3 uBR;
      uniform vec4 uAOcc[${MAX_OCC}]; uniform mat3 uAOccM[${MAX_OCC}]; uniform int uAOccN; uniform float uSunA;
      varying vec3 vRay;
      ${OCC_GLSL}
      vec2 rs(vec3 o, vec3 d, float r) {
        float b = dot(o, d), c = dot(o, o) - r * r, h = b * b - c;
        if (h < 0.0) return vec2(1e9, -1e9);
        h = sqrt(h); return vec2(-b - h, -b + h);
      }
      void main() {
        #include <logdepthbuf_fragment>
        vec3 ro = uCam, rd = normalize(vRay);
        vec2 ta = rs(ro, rd, uAtm);
        if (ta.y < 0.0 || ta.x > ta.y) discard;
        vec2 tp = rs(ro, rd, 1.0);
        float t0 = max(ta.x, 0.0), t1 = ta.y;
        if (tp.x > 0.0 && tp.x < tp.y) t1 = min(t1, tp.x);
        const int N = 16; const int M = 6;
        float ds = (t1 - t0) / float(N);
        vec3 sR = vec3(0.0), sM = vec3(0.0); float oR = 0.0, oM = 0.0;
        for (int i = 0; i < N; i++) {
          vec3 p = ro + rd * (t0 + ds * (float(i) + 0.5));
          float h = length(p) - 1.0;
          float dR = exp(-h / uHr) * ds, dM = exp(-h / uHm) * ds;
          oR += dR; oM += dM;
          vec2 tl = rs(p, uSun, 1.0);
          if (tl.x > 0.0 && tl.x < tl.y) continue; // in planet shadow
          float ov = 1.0;
          for (int k = 0; k < ${MAX_OCC}; k++) { if (k >= uAOccN) break; ov *= 1.0 - occCover(p, uSun, 1e30, uSunA, uAOcc[k], uAOccM[k]); }
          if (ov < 1e-3) continue;
          float lt = rs(p, uSun, uAtm).y, dl = lt / float(M), lR = 0.0, lM = 0.0;
          for (int j = 0; j < M; j++) {
            vec3 q = p + uSun * (dl * (float(j) + 0.5));
            float hq = max(length(q) - 1.0, 0.0);
            lR += exp(-hq / uHr) * dl; lM += exp(-hq / uHm) * dl;
          }
          vec3 tau = uBR * (oR + lR) + uBM * 1.1 * (oM + lM);
          vec3 att = exp(-tau);
          sR += dR * att * ov; sM += dM * att * ov;
        }
        float mu = dot(rd, uSun);
        float pR = 3.0 / (16.0 * PI) * (1.0 + mu * mu);
        float g2 = uG * uG;
        float pM = 3.0 / (8.0 * PI) * ((1.0 - g2) * (1.0 + mu * mu)) / ((2.0 + g2) * pow(1.0 + g2 - 2.0 * uG * mu, 1.5));
        vec3 col = uI * (sR * uBR * pR + sM * uBM * pM) * uVis;
        gl_FragColor = vec4(col, 1.0);
      }`,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.FrontSide,
  });
}

// ---------------------------------------------------------------- Sun surface
export function sunMaterial(map, tint = new THREE.Color(1, 1, 1), boost = 4.0, tintAmt = 0) {
  if (map) map.wrapS = THREE.RepeatWrapping;
  return new THREE.ShaderMaterial({
    uniforms: { uMap: { value: map }, uTint: { value: tint }, uBoost: { value: boost }, uTime: { value: 0 }, uTintAmt: { value: tintAmt } },
    vertexShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform sampler2D uMap; uniform vec3 uTint; uniform float uBoost, uTime, uTintAmt;
      varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main() {
        #include <logdepthbuf_fragment>
        vec3 a = texture2D(uMap, vUv + vec2(uTime * 0.0021, 0.0)).rgb;
        vec3 b = texture2D(uMap, vec2(vUv.x * 2.0 - uTime * 0.0013, vUv.y)).rgb; // integer repeat in x: no seam, no clamped streaks
        vec3 c = mix(a, b, 0.35);
        float mu = clamp(dot(vN, vV), 0.0, 1.0);
        float limb = 1.0 - 0.6 * (1.0 - mu) - 0.2 * (1.0 - mu) * (1.0 - mu); // limb darkening
        float l = dot(c, vec3(0.299, 0.587, 0.114));
        float gran = 0.82 + 0.28 * smoothstep(0.2, 0.75, l);           // granulation contrast, no blow-outs
        vec3 hot = vec3(1.0, 0.82, 0.5), cool = vec3(1.0, 0.42, 0.1);   // centre vs limb colour
        vec3 tn = uTint / max(max(uTint.r, uTint.g), max(uTint.b, 1e-3));
        hot = mix(hot, tn, uTintAmt); cool = mix(cool, tn * vec3(1.0, 0.75, 0.6), uTintAmt);
        vec3 col = mix(cool, hot, sqrt(mu)) * mix(vec3(1.0), tn, 0.5 * (1.0 - uTintAmt)) * gran * limb * uBoost;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

// Brown dwarf: a failed star, a banded gas ball glowing by its own heat. Cloud bands (map) seen in thermal light:
// L dwarfs a dull red-orange, T dwarfs dim magenta-red (methane eats the near-infrared), Y dwarfs barely glow.
export function brownDwarfMaterial(map, teff) {
  if (map) map.wrapS = THREE.RepeatWrapping;
  const glow = THREE.MathUtils.clamp((teff - 250) / 1700, 0.06, 1); // 2000 K L dwarf -> 1, 400 K Y dwarf -> ~0.1
  const col = teff > 1300 ? new THREE.Color(1.0, 0.36, 0.14) : teff > 550 ? new THREE.Color(0.8, 0.16, 0.3) : new THREE.Color(0.5, 0.12, 0.2);
  const m = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: map }, uCol: { value: col }, uGlow: { value: 0.22 + 1.25 * glow }, uTime: { value: 0 } },
    vertexShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform sampler2D uMap; uniform vec3 uCol; uniform float uGlow, uTime;
      varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main() {
        #include <logdepthbuf_fragment>
        vec3 c = texture2D(uMap, vUv + vec2(uTime * 0.0009, 0.0)).rgb;
        float l = dot(c, vec3(0.299, 0.587, 0.114));
        float mu = clamp(dot(vN, vV), 0.0, 1.0);
        float limb = 0.35 + 0.65 * pow(mu, 0.6);                 // deeper, cooler layers at the limb
        // thin clouds let heat out (bright), thick bands hold it in (dark)
        vec3 col = uCol * mix(0.45, 1.25, smoothstep(0.15, 0.8, l)) * mix(vec3(1.0), c / max(l, 0.05), 0.35);
        gl_FragColor = vec4(col * limb * uGlow, 1.0);
      }`,
  });
  m.map = map; // for disposal (visuals.js releases procedural maps by material.map)
  return m;
}

// ---------------------------------------------------------------- black hole accretion disk
export function diskMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uIn: { value: 3 }, uOut: { value: 14 }, uAct: { value: 1 } },
    vertexShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec2 vP; varying vec3 vView;
      void main() {
        vP = position.xy;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vView = normalize((inverse(viewMatrix) * vec4(normalize(mv.xyz), 0.0)).xyz);
        gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform float uTime, uIn, uOut, uAct; varying vec2 vP; varying vec3 vView;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        #include <logdepthbuf_fragment>
        float r = length(vP); if (r < uIn || r > uOut) discard;
        float ang = atan(vP.y, vP.x);
        float x = (r - uIn) / (uOut - uIn);
        float spin = uTime * 2.0 / pow(r, 1.5) * 6.0;
        float n = noise(vec2(ang * 6.0 + spin * 8.0, r * 1.5)) * 0.6 + noise(vec2(ang * 18.0 + spin * 20.0, r * 5.0)) * 0.4;
        float temp = pow(1.0 - x, 2.2);
        vec3 hot = vec3(1.0, 0.95, 0.85), warm = vec3(1.0, 0.55, 0.15), cool = vec3(0.6, 0.12, 0.02);
        vec3 col = mix(mix(cool, warm, smoothstep(0.0, 0.5, temp)), hot, smoothstep(0.5, 1.0, temp));
        // relativistic Doppler beaming: approaching side brighter
        vec3 vel = normalize(vec3(-vP.y, vP.x, 0.0));
        float beam = 1.0 + 0.7 * sin(ang);
        float a = smoothstep(0.0, 0.08, x) * (1.0 - smoothstep(0.7, 1.0, x));
        gl_FragColor = vec4(col * (0.4 + n) * temp * beam * 9.0 * a * uAct, 1.0); // uAct: how much the hole is eating now
      }`,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
}

// ---------------------------------------------------------------- star field (HYG catalogue)
function bvToRgb(bv) {
  // B-V -> temperature (Ballesteros) -> approx blackbody colour
  const t = 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62));
  const c = new THREE.Color();
  const k = t / 100;
  let r, g, b;
  if (k <= 66) { r = 255; g = 99.47 * Math.log(k) - 161.1; b = k <= 19 ? 0 : 138.5 * Math.log(k - 10) - 305.0; }
  else { r = 329.7 * Math.pow(k - 60, -0.1332); g = 288.1 * Math.pow(k - 60, -0.0755); b = 255; }
  c.setRGB(Math.min(255, Math.max(0, r)) / 255, Math.min(255, Math.max(0, g)) / 255, Math.min(255, Math.max(0, b)) / 255, THREE.SRGBColorSpace);
  return c;
}

// Point-star material shared by the HYG field and the planets seen in the sky (render/sky.js): a magnitude m maps
// to the same size and brightness everywhere, so Venus and Sirius compare as they do in the real sky.
export function starMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 1 }, uBright: { value: 1 }, uPR: { value: 1 }, uObs: { value: new THREE.Vector3() }, uYr: { value: 0 } },
    vertexShader: /* glsl */`
      attribute float mag, dist; attribute vec3 color, vel; varying vec3 vC; varying float vI;
      uniform float uScale, uBright, uPR, uYr; uniform vec3 uObs;
      void main() {
        vec3 p = position * dist + vel * uYr - uObs; // vel: the star's own motion, parsecs per year
        float d = max(length(p), 1e-6);
        vec3 dir = p / d;
        float m = mag + 5.0 * log(d / dist) / log(10.0);
        vec4 mv = modelViewMatrix * vec4(dir * 50.0, 1.0);
        gl_Position = projectionMatrix * mv;
        float flux = pow(10.0, -0.4 * (max(m, -4.0) + 1.0));
        float s = 1.6 + 5.5 * sqrt(flux) * uScale;
        gl_PointSize = min(s, 9.0) * uPR;
        // a star you are standing next to is drawn by the simulation itself
        vI = clamp(flux * 900.0, 0.05, 1.0) * uBright * (1.0 + 2.0 * clamp(flux - 0.05, 0.0, 1.0)) * smoothstep(0.01, 0.03, d) * step(m, 12.0);
        vC = color;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vC; varying float vI;
      void main() {
        if (vI <= 0.0) discard;
        vec2 d = gl_PointCoord - 0.5; float r = length(d) * 2.0;
        float a = exp(-r * r * 4.0);
        gl_FragColor = vec4(vC * vI * a * 1.5, 1.0);
      }`,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  });
}

// Star field from the HYG catalogue: [direction x, y, z (three.js frame), magnitude, B-V, distance pc] per star.
// The directions are seen from the Sun; uObs (the observer's offset from the Sun in parsecs) moves every star
// to where it really appears from elsewhere, so the constellations shift and stars brighten as you travel.
export async function buildStars(url, velUrl) {
  const buf = await (await fetch(url)).arrayBuffer();
  const vbuf = velUrl ? await fetch(velUrl).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null) : null;
  const f = new Float32Array(buf);
  const n = f.length / 6;
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), mag = new Float32Array(n), dist = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    pos.set([f[i * 6], f[i * 6 + 1], f[i * 6 + 2]], i * 3);
    mag[i] = f[i * 6 + 3];
    const c = bvToRgb(f[i * 6 + 4]);
    col.set([c.r, c.g, c.b], i * 3);
    dist[i] = f[i * 6 + 5];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('mag', new THREE.BufferAttribute(mag, 1));
  g.setAttribute('dist', new THREE.BufferAttribute(dist, 1));
  const vel = vbuf && vbuf.byteLength === n * 12 ? new Float32Array(vbuf) : new Float32Array(n * 3);
  g.setAttribute('vel', new THREE.BufferAttribute(vel, 3));
  const m = starMaterial();
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  return pts;
}

// ---------------------------------------------------------------- gravitational lensing post-process
export const LensingShader = {
  uniforms: {
    tDiffuse: { value: null }, uAspect: { value: 1 }, uN: { value: 0 },
    uBH: { value: Array.from({ length: 4 }, () => new THREE.Vector4()) },
  },
  vertexShader: /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uAspect; uniform int uN; uniform vec4 uBH[4];
    varying vec2 vUv;
    void main() {
      vec2 uv = vUv; float shadow = 1.0;
      for (int i = 0; i < 4; i++) {
        if (i >= uN) break;
        vec2 d = uv - uBH[i].xy; d.x *= uAspect;
        float r = max(length(d), 1e-5);
        float re = uBH[i].z;
        // thin point-lens equation: source angle beta = theta - thetaE^2 / theta
        vec2 dir = d / r;
        vec2 src = dir * (r - re * re / r);
        src.x /= uAspect;
        uv = uBH[i].xy + src;
        shadow *= smoothstep(uBH[i].w * 0.92, uBH[i].w * 1.04, r);
        // photon ring
        shadow += 0.0;
      }
      vec3 c = texture2D(tDiffuse, clamp(uv, 0.0, 1.0)).rgb * shadow;
      gl_FragColor = vec4(c, 1.0);
    }`,
};
