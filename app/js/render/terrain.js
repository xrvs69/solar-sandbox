// Close-up surfaces of the Moon, Mercury, Venus and Mars: a cube-sphere quadtree of terrain chunks built from the
// real elevation maps (terrain-fn.js, in a worker), refined around the camera down to ~15 cm between vertices,
// and shaded with the real colour/albedo mosaics plus a library of procedural surface materials (regolith, basalt,
// dust, dunes, bedrock layers, boulders, ice, tessera...) chosen per pixel from the mission-derived class maps,
// slope, elevation and latitude. Details below the mesh spacing come from the same functions on the GPU.
//
// Frame: the body's mesh frame (x -> lat 0 / lon 0, y -> north pole, lon 90E -> -z), in km. Every chunk sits at its
// own centre so the GPU only ever sees small numbers.
import * as THREE from 'three';
import { TerrainFn, BODY, PERIOD, FINE_MAX, K_MIN, K_ROCK, K_CRATER_MIN, faceDir } from './terrain-fn.js';

const N = 32; // grid segments per chunk edge
const _m4 = new THREE.Matrix4(), _m4b = new THREE.Matrix4();
const BODY_ID = { moon: 1, mercury: 2, venus: 3, mars: 4 };

// ---------------------------------------------------------------- GLSL: the procedural detail (mirror of terrain-fn.js)
const DETAIL_GLSL = /* glsl */`
uint tHash(ivec3 c, int s) {
  uint h = (uint(c.x) * 0x27d4eb2du) ^ (uint(c.y) * 0x165667b1u) ^ (uint(c.z) * 0x9e3779b1u) ^ (uint(s) * 0x85ebca6bu);
  h = (h ^ (h >> 15)) * 0x2c1b3c6du; h = (h ^ (h >> 12)) * 0x297a2d39u; h ^= h >> 15; return h;
}
float tGrad(ivec3 i, int s, int m, vec3 f) {
  uint h = tHash(i & m, s);
  return dot(vec3(float(h & 1023u), float((h >> 10) & 1023u), float((h >> 20) & 1023u)) / 511.5 - 1.0, f);
}
float tNoise(vec3 p, int s, int m) {
  vec3 fl = floor(p); ivec3 i = ivec3(fl); vec3 f = p - fl;
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = tGrad(i, s, m, f), b = tGrad(i + ivec3(1, 0, 0), s, m, f - vec3(1, 0, 0));
  float c = tGrad(i + ivec3(0, 1, 0), s, m, f - vec3(0, 1, 0)), d = tGrad(i + ivec3(1, 1, 0), s, m, f - vec3(1, 1, 0));
  float e = tGrad(i + ivec3(0, 0, 1), s, m, f - vec3(0, 0, 1)), g = tGrad(i + ivec3(1, 0, 1), s, m, f - vec3(1, 0, 1));
  float h = tGrad(i + ivec3(0, 1, 1), s, m, f - vec3(0, 1, 1)), k = tGrad(i + ivec3(1, 1, 1), s, m, f - vec3(1, 1, 1));
  return mix(mix(mix(a, b, u.x), mix(c, d, u.x), u.y), mix(mix(e, g, u.x), mix(h, k, u.x), u.y), u.z);
}
float tCraters(vec3 p, int s, int m, float dens, float lam, inout float fresh, inout float floorM) {
  ivec3 b = ivec3(floor(p - 0.25));
  float hsum = 0.0;
  for (int dz = 0; dz < 2; dz++) for (int dy = 0; dy < 2; dy++) for (int dx = 0; dx < 2; dx++) {
    ivec3 c = b + ivec3(dx, dy, dz);
    uint hh = tHash(c & m, s);
    float wv = (dens - float(hh & 65535u) / 65536.0) / 0.04; if (wv <= 0.0) continue; float w = smoothstep(0.0, 1.0, wv);
    uint h2 = tHash(c & m, s + 17);
    vec3 o = vec3(c) + 0.25 + 0.5 * vec3(float(h2 & 1023u), float((h2 >> 10) & 1023u), float((h2 >> 20) & 1023u)) / 1024.0;
    float r = 0.1 + 0.15 * float((hh >> 16) & 255u) / 256.0;
    float d = length(p - o) / r;
    if (d > 2.0) continue;
    float age = float((hh >> 24) & 255u) / 256.0;
    float depth = r * lam * 2.0 * (0.2 - 0.15 * age);
    float u = d < 1.0 ? 1.0 - d * d : 0.0;
    float pr = -u * u * (1.0 - 0.5 * age);
    float q = (d - 1.0) / (0.25 + 0.3 * age);
    float fo = 1.0 - smoothstep(1.6, 2.0, d);
    float rim = (0.22 - 0.16 * age) * exp(-q * q) * fo;
    float ej = (0.06 - 0.05 * age) * exp(-abs(d - 1.0) * 2.5) * smoothstep(0.85, 1.15, d) * (1.0 - smoothstep(1.6, 2.0, d));
    hsum += w * depth * (pr + rim + ej);
    if (age < 0.25) fresh = max(fresh, w * (1.0 - age * 4.0) * (d < 1.2 ? 1.0 : exp(-(d - 1.2) * 2.0)) * fo);
    floorM = max(floorM, (1.0 - smoothstep(0.55, 0.95, d)) * (1.0 - age));
  }
  return hsum;
}
float tRocks(vec3 p, int s, int m, float dens, float lam, inout float cover) {
  ivec3 b = ivec3(floor(p - 0.25));
  float h = 0.0;
  for (int dz = 0; dz < 2; dz++) for (int dy = 0; dy < 2; dy++) for (int dx = 0; dx < 2; dx++) {
    ivec3 c = b + ivec3(dx, dy, dz);
    uint hh = tHash(c & m, s);
    float wv = (dens - float(hh & 65535u) / 65536.0) / 0.04; if (wv <= 0.0) continue; float w = smoothstep(0.0, 1.0, wv);
    uint h2 = tHash(c & m, s + 29);
    vec3 o = vec3(c) + 0.25 + 0.5 * vec3(float(h2 & 1023u), float((h2 >> 10) & 1023u), float((h2 >> 20) & 1023u)) / 1024.0;
    float r = 0.08 + 0.17 * float((hh >> 16) & 255u) / 256.0;
    vec3 e = (p - o) / r;
    float q = dot(e, e) + 0.25 * (float((hh >> 24) & 255u) / 256.0 - 0.5) * (e.x * e.y - e.y * e.z);
    if (q >= 1.0) continue;
    float top = r * lam * (0.55 + 0.4 * float((h2 >> 30) & 3u) / 3.0);
    h = max(h, w * top * sqrt(1.0 - q) * smoothstep(1.0, 0.85, q));
    cover = max(cover, w * smoothstep(1.0, 0.7, q));
  }
  return h;
}
// pixel footprint (m), set per fragment: features smaller than a few pixels fade out instead of turning into dark speckles
float tPxG = 1.0;
// one octave, as octave() in terrain-fn.js
float tOctave(vec3 p, int k, float lam, int m, vec4 cls, inout float fresh, inout float rockC, inout float floorM) {
  int s = T_SEED * 131 + k * 7 + 1000;
  float amp = T_ROUGH * 0.045 * lam * pow(lam / 64.0, -0.12);
  float tex = 1.0;
  #if T_BODY == 4
  tex = 1.0 - 0.55 * cls.y;
  #elif T_BODY == 3
  tex = 0.7 + 0.9 * cls.z + 0.4 * cls.y;
  #else
  tex = 1.0 - 0.15 * cls.y;
  #endif
  float n = tNoise(p, s, m);
  #if T_BODY == 3
  float rg = T_RIDGE * (0.4 + cls.z);
  #else
  float rg = T_RIDGE;
  #endif
  if (rg > 0.0) { float r = 1.0 - abs(tNoise(p, s + 1, m)); n = n * (1.0 - rg) + (r * r - 0.45) * rg; }
  float h = amp * tex * n;
  float fr = 0.0;
  if (k >= ${K_CRATER_MIN} && k <= T_KMAX) {
    float dens = T_CRAT * cls.x * (k > 6 ? 0.55 : 0.45 + 0.02 * float(k));
    float cf = smoothstep(tPxG * 4.0, tPxG * 10.0, lam);
    if (dens > 0.001 && cf > 0.0) h += cf * tCraters(p, s + 3, m, dens, lam, fr, floorM);
  }
  fresh = max(fresh, fr);
  if (k <= ${K_ROCK} && k >= -2) {
    float rd = T_ROCK;
    #if T_BODY == 4
    rd *= (1.0 - 0.8 * cls.y) * (1.0 - 0.6 * cls.z) * (1.0 - cls.w);
    #elif T_BODY == 3
    rd *= 0.6 + 0.6 * cls.y;
    #else
    rd *= 0.35 + 2.0 * cls.z;
    #endif
    rd += fr * 1.5;
    float rf = smoothstep(tPxG * 8.0, tPxG * 16.0, lam);
    if (rd > 0.001 && rf > 0.0) h += rf * tRocks(p, s + 5, m, min(0.85, rd * (0.35 + 0.08 * float(2 - k))), lam, rockC);
  }
  return h;
}
float tRipples(vec3 x, vec3 xa, float sand, int kLo, int kHi) {
  vec3 dir = normalize(xa);
  float hz = length(dir.xz) + 1e-6; float wx = dir.z * dir.z / (hz * hz), wz = dir.x * dir.x / (hz * hz);
  float h = 0.0;
  for (int k = 3; k >= -1; k--) {
    if (k > kHi) continue;
    if (k < kLo) break;
    float lam = exp2(float(k)), L = lam * 4.0; int m = int(${PERIOD}.0 / L + 0.5) - 1;
    float w = tNoise(x / L, 77 + k, m) * 5.0;
    float c1 = 0.5 + 0.5 * sin(x.x / lam * 6.28318530718 + w), c2 = 0.5 + 0.5 * sin(x.z / lam * 6.28318530718 + w);
    float c = wx * c1 * c1 + wz * c2 * c2;
    h += sand * lam * 0.06 * (c - 0.33) * (k == 3 ? 0.7 : 1.0);
  }
  return h;
}
// Worley cells (full 3x3x3 neighbourhood, so the edges never jump along the cell grid): x = distance to the nearest centre, y = to the second nearest
vec3 tCells(vec3 p, int s, int m) {
  ivec3 b = ivec3(floor(p)) - 1;
  float d1 = 9.0, d2 = 9.0; uint id = 0u;
  for (int dz = 0; dz < 3; dz++) for (int dy = 0; dy < 3; dy++) for (int dx = 0; dx < 3; dx++) {
    ivec3 c = b + ivec3(dx, dy, dz);
    uint h = tHash(c & m, s);
    vec3 o = vec3(c) + vec3(float(h & 1023u), float((h >> 10) & 1023u), float((h >> 20) & 1023u)) / 1024.0;
    float d = length(p - o);
    if (d < d1) { d2 = d1; d1 = d; id = h; } else if (d < d2) d2 = d;
  }
  return vec3(d1, d2, float(id >> 22u) / 1024.0); // z = a random value per cell (0..1)
}
// pebbles and gravel: at most one grain per lattice cell, kept inside its cell (so no seams); returns the cover, adds the
// height (m) to h and gives a random value per grain in id. lam = cell size (m).
float tPebbles(vec3 p, int s, int m, float dens, float lam, inout float h, inout float id) {
  ivec3 c = ivec3(floor(p)); uint hh = tHash(c & m, s);
  if (float(hh & 1023u) / 1024.0 >= dens) return 0.0;
  uint h2 = tHash(c & m, s + 13);
  float r = 0.16 + 0.2 * float((hh >> 10) & 255u) / 256.0;
  vec3 o = vec3(c) + 0.5 + (0.48 - r) * (vec3(float(h2 & 1023u), float((h2 >> 10) & 1023u), float((h2 >> 20) & 1023u)) / 511.5 - 1.0);
  vec3 e = (p - o) / r;
  float q = dot(e, e) + 0.45 * e.x * e.z - 0.3 * e.y * e.z * float((h2 >> 30) & 1u); // flattened, elongated grains
  if (q >= 1.0) return 0.0;
  h = max(h, sqrt(1.0 - q) * smoothstep(1.0, 0.8, q) * r * lam * 0.6); // rounded foot: no hard edge in the shading
  id = float((hh >> 18) & 1023u) / 1024.0;
  return smoothstep(1.0, 0.6, q);
}
`;

// ---------------------------------------------------------------- GLSL: materials per body
// Each returns a colour multiplier for the real map colour (so the large-scale albedo stays the measured one) and
// adds small-scale relief (metres) to h for the normals. w = how much the materials show (0 far away, 1 up close).
const MATERIALS_GLSL = /* glsl */`
float tSmooth(float a, float b, float x) { return smoothstep(a, b, x); }
// a material's look: tint, a fine albedo grain and an optional coarser mottling
vec3 tMat(vec3 tint, float grain, float n1, float n2) { return tint * (1.0 + grain * n1 + grain * 0.6 * n2); }
vec3 surfaceMaterials(vec3 base, vec4 cls, float slope, float elev, float lat, float fresh, float rockC, float floorM,
                      vec3 pL, int mL, float pxm, inout float h, inout float rough) {
  // shared fine noises (periodic lattice, metres); each fades out before it is skipped
  #define TN(sc, sd) tNoise(pL / (sc), sd, int(${PERIOD}.0 / (sc) + 0.5) - 1)
  #define TZ(sc, sd) (pxm < (sc) * 0.25 ? TN(sc, sd) * (1.0 - tSmooth((sc) * 0.12, (sc) * 0.25, pxm)) : 0.0)
  float n1 = pxm < 0.12 ? TN(0.25, 901) * (1.0 - tSmooth(0.06, 0.12, pxm)) : 0.0;
  float n2 = pxm < 1.0 ? TN(2.0, 902) * (1.0 - tSmooth(0.5, 1.0, pxm)) : 0.0;
  float n3 = pxm < 8.0 ? TN(16.0, 903) * (1.0 - tSmooth(4.0, 8.0, pxm)) : 0.0;
  // geological zones from metres to a kilometre: which surface is exposed where
  // (scaled to about unit standard deviation, so the thresholds below read as fractions of the area)
  float z1 = TZ(8.0, 941) * 5.5, z2 = TZ(64.0, 942) * 5.5, z3 = TZ(512.0, 943) * 5.5;
  float zA = (z3 * 0.35 + z2 * 0.5 + z1 * 0.35) / 0.71, zB = (TZ(128.0, 944) * 0.7 + TZ(16.0, 945) * 0.3) * 5.5 / 0.76;
  float lum = dot(base, vec3(0.3, 0.55, 0.15));
  // a material with its own hue (grey basalt, white ice): the result is that colour at the local brightness of the map
  #define TABS(c) ((c) * lum / max(base, vec3(0.01)))
  float pebH = 0.0, pebId = 0.0, peb = 0.0, peb2 = 0.0, pebId2 = 0.0;
  vec3 acc = vec3(0.0); float wsum = 0.0;
  #define ADD(wt, col) { float w_ = (wt); if (w_ > 0.001) { acc += w_ * (col); wsum += w_; } }
  #define PEB(dens, sc, sd, cov, idv) if (pxm < (sc) * 0.25 && (dens) > 0.01) { cov = tPebbles(pL / (sc), sd, int(${PERIOD}.0 / (sc) + 0.5) - 1, dens, sc, pebH, idv) * (1.0 - tSmooth((sc) * 0.12, (sc) * 0.25, pxm)); }
#if T_BODY == 1
  // ------------------------------------------------ Moon (Apollo surface photography, LROC NAC)
  float mare = cls.y, hiland = 1.0 - mare, psr = cls.w;
  float steep = tSmooth(0.35, 0.6, slope);
  float flatF = 1.0 - steep;
  float immature = tSmooth(0.5, 1.2, zA);                       // younger soil, less space-weathered
  float dense = tSmooth(0.4, 1.0, zB);                           // compacted vs fluffy regolith
  ADD(mare * flatF * (1.0 - immature), tMat(vec3(1.0, 0.985, 0.96), 0.07, n1, n2));          // 1 mature mare regolith
  ADD(mare * flatF * immature, tMat(vec3(1.1, 1.09, 1.07), 0.08, n1, n2));                   // 2 immature mare soil
  ADD(hiland * flatF * (1.0 - immature), tMat(vec3(1.02, 1.0, 0.975), 0.06, n1, n2));        // 3 highland anorthosite regolith
  ADD(hiland * flatF * immature, tMat(vec3(1.16, 1.15, 1.14), 0.07, n1, n2));                // 4 bright immature highland soil
  ADD(flatF * dense * 0.6, tMat(vec3(0.9, 0.89, 0.88), 0.03, n1, n2));                        // 5 compacted, darker soil
  float ray = max(cls.z * tSmooth(-0.2, 0.4, n3), fresh);
  ADD(ray * 1.2, tMat(vec3(1.3, 1.31, 1.34), 0.1, n1, n2));                                 // 6 fresh ejecta and rays
  ADD(steep * 1.3, tMat(vec3(1.16, 1.15, 1.14), 0.14, n1, n3));                             // 7 talus on crater walls
  float hide = steep < 1.0 ? tSmooth(0.12, 0.3, slope) * (1.0 - steep) : 0.0;
  float hr = 1.0 - abs(TZ(2.0, 946)); hr *= hr;
  ADD(hide * 0.8, tMat(vec3(1.06, 1.05, 1.04) * (0.9 + 0.2 * hr), 0.06, n1, n2));          // 8 "elephant hide" creep texture on slopes
  h += hide * 0.04 * hr;
  ADD(rockC * 2.0, tMat(vec3(1.22, 1.22, 1.25), 0.18, n1, n2));                             // 9 boulders (fresh breccia)
  ADD(floorM * 0.6 * flatF, tMat(vec3(0.82, 0.81, 0.8), 0.04, n1, n2));                      // 10 impact melt on crater floors
  ADD(tSmooth(0.1, 0.06, lum) * 0.8, tMat(vec3(0.84, 0.8, 0.76), 0.03, n1, n2));            // 11 dark pyroclastic mantle
  ADD(tSmooth(0.1, 0.06, lum) * tSmooth(1.2, 1.8, z2) * 0.9, tMat(vec3(1.1, 0.94, 0.78), 0.04, n1, n2)); // 12 orange volcanic glass
  ADD(psr * 1.5, tMat(vec3(1.06, 1.1, 1.16), 0.05, n1, n2));                                // 13 frost in permanent shadow
  ADD(tSmooth(0.35, 0.7, n3) * 0.25 * hiland, tMat(vec3(0.95, 0.95, 0.95), 0.12, n1, n2));  // 14 space-weathered patches
  // rock fragments in the regolith: more on fresh ejecta and highland, gravel everywhere
  float clast = 0.06 + 0.25 * ray + 0.08 * hiland + 0.15 * steep + 0.1 * tSmooth(0.0, 1.0, z1);
  PEB(clast, 0.25, 951, peb, pebId)
  PEB(clast * 1.6, 0.0625, 952, peb2, pebId2)
  ADD(peb * 14.0, tMat(mix(vec3(0.78, 0.77, 0.76), vec3(1.35, 1.35, 1.36), pebId), 0.08, n1, n2)); // 15 cobbles (basalt dark, anorthosite light)
  ADD(peb2 * 8.0, tMat(mix(vec3(0.85, 0.84, 0.83), vec3(1.25, 1.25, 1.26), pebId2), 0.04, n1, n2)); // 16 gravel and glass beads
  h += 0.012 * n1 * flatF + pebH;
#elif T_BODY == 2
  // ------------------------------------------------ Mercury (MESSENGER MDIS)
  float lrm = cls.y, br = cls.z, psr = cls.w;
  float steep = tSmooth(0.35, 0.6, slope);
  float flatF = 1.0 - steep;
  float smoothPl = tSmooth(0.65, 0.4, cls.x);
  float immature = tSmooth(0.5, 1.2, zA), dense = tSmooth(0.4, 1.0, zB);
  ADD((1.0 - smoothPl) * flatF * (1.0 - immature), tMat(vec3(1.0, 0.98, 0.95), 0.07, n1, n2)); // 1 intercrater plains
  ADD((1.0 - smoothPl) * flatF * immature, tMat(vec3(1.1, 1.09, 1.08), 0.07, n1, n2));      // 2 brighter immature soil
  ADD(smoothPl * flatF, tMat(vec3(1.04, 1.0, 0.95), 0.05, n1, n2));                          // 3 smooth volcanic plains
  ADD(flatF * dense * 0.5, tMat(vec3(0.9, 0.9, 0.9), 0.03, n1, n2));                         // 4 compacted darker regolith
  ADD(lrm * 1.2, tMat(vec3(0.86, 0.89, 0.97), 0.06, n1, n2));                               // 5 low-reflectance material (graphite-rich)
  ADD(lrm * tSmooth(0.8, 1.4, z2) * 1.2, tMat(vec3(0.72, 0.76, 0.86), 0.05, n1, n2));      // 6 darkest LRM blocks
  ADD(max(fresh, br * tSmooth(-0.1, 0.5, n3)) * 1.2, tMat(vec3(1.3, 1.33, 1.38), 0.1, n1, n2)); // 7 fresh rays
  float hol = br * tSmooth(0.45, 0.7, TN(64.0, 911)) * floorM;
  ADD(hol * 3.0, tMat(vec3(1.45, 1.6, 1.8), 0.05, n1, n2));                                 // 8 hollows (bright, blue)
  if (hol > 0.3) h -= 0.8 * tSmooth(0.3, 0.6, hol);
  ADD(steep * 1.3, tMat(vec3(1.12, 1.1, 1.08), 0.14, n1, n3));                              // 9 crater-wall talus
  float hide = tSmooth(0.12, 0.3, slope) * flatF; float hr = 1.0 - abs(TZ(2.0, 946)); hr *= hr;
  ADD(hide * 0.8, tMat(vec3(1.05, 1.04, 1.03) * (0.9 + 0.2 * hr), 0.06, n1, n2));          // 10 creep texture on slopes
  h += hide * 0.04 * hr;
  ADD(rockC * 2.0, tMat(vec3(1.16, 1.15, 1.15), 0.18, n1, n2));                             // 11 boulders
  ADD(floorM * 0.5 * flatF, tMat(vec3(0.84, 0.84, 0.85), 0.04, n1, n2));                     // 12 impact melt sheets
  ADD(psr * 1.5, tMat(vec3(1.1, 1.14, 1.2), 0.05, n1, n2));                                 // 13 ice in permanent shadow
  ADD(tSmooth(0.06, 0.14, base.r - base.b) * 0.8, tMat(vec3(1.15, 1.06, 0.96), 0.06, n1, n2)); // 14 pyroclastic faculae
  float clast = 0.06 + 0.25 * max(fresh, br * 0.5) + 0.15 * steep + 0.1 * tSmooth(0.0, 1.0, z1);
  PEB(clast, 0.25, 951, peb, pebId)
  PEB(clast * 1.6, 0.0625, 952, peb2, pebId2)
  ADD(peb * 14.0, tMat(mix(vec3(0.74, 0.75, 0.78), vec3(1.3, 1.3, 1.32), pebId), 0.08, n1, n2)); // 15 cobbles
  ADD(peb2 * 8.0, tMat(mix(vec3(0.84, 0.84, 0.86), vec3(1.2, 1.2, 1.22), pebId2), 0.04, n1, n2)); // 16 gravel
  h += 0.01 * n1 * flatF + pebH;
#elif T_BODY == 3
  // ------------------------------------------------ Venus (Venera 9, 10, 13 and 14 panoramas, Magellan)
  // The plains are platy basalt: flatF slabs a few cm thick, layered, with dark fine soil and gravel in the gaps
  // (Venera 10, 13, 14), angular blocks on slopes (Venera 9), rough flows and tessera ridges seen by radar.
  float roughF = cls.y, tess = cls.z, snow = cls.w;
  float steep = tSmooth(0.25, 0.5, slope);
  float plains = (1.0 - roughF) * (1.0 - tess) * (1.0 - steep);
  // zones: slab pavement (Venera 14) / slabs with soil (Venera 13) / soil and gravel / block field (Venera 9) / young dark lava / weathered crust
  float zSoil = tSmooth(0.4, 1.0, -zA);
  float zBlock = tSmooth(0.5, 1.1, zB) * (1.0 - zSoil);
  float zYoung = tSmooth(0.7, 1.3, z3 * 0.8 + z1 * 0.3);
  float zWeath = tSmooth(0.6, 1.2, -zB) * (1.0 - zYoung);
  // big slabs (2 m cells) broken into smaller plates (0.5 m)
  vec3 wv = pxm < 0.3 ? vec3(TN(1.0, 905), TN(0.5, 906), TN(1.0, 907)) * (1.0 - tSmooth(0.12, 0.3, pxm)) : vec3(0.0); // warps the cracks so the slabs are irregular
  vec3 cA = pxm < 0.3 ? tCells(pL / 2.0 + wv * 0.35, 921, int(${PERIOD}.0 / 2.0 + 0.5) - 1) : vec3(0.5, 1.0, 0.5);
  vec3 cB = pxm < 0.08 ? tCells(pL / 0.5 + wv * 0.5, 922, int(${PERIOD}.0 / 0.5 + 0.5) - 1) : vec3(0.5, 1.0, 0.5);
  float fA = 1.0 - tSmooth(0.12, 0.3, pxm), fB = 1.0 - tSmooth(0.03, 0.08, pxm);
  float gapA = 0.03 + 0.1 * zSoil;                                    // wider soil-filled gaps where soil is common
  float crackA = (1.0 - tSmooth(gapA * 0.7, gapA, cA.y - cA.x + 0.03 * n1)) * fA;
  float crackB = (1.0 - tSmooth(0.02, 0.05, cB.y - cB.x + 0.02 * n1)) * fB * (0.4 + 0.6 * zBlock + 0.3 * zWeath);
  float slab = plains * (1.0 - crackA) * (1.0 - zSoil * 0.6);
  float n0 = pxm < 0.03 ? TN(0.0625, 900) * (1.0 - tSmooth(0.015, 0.03, pxm)) : 0.0; // vesicles and grain on the rock faces
  float rgr = 1.0 + 0.16 * n0 + 0.1 * n1;
  float tone = (cA.z - 0.5) * fA + (cB.z - 0.5) * 0.5 * fB;          // each slab has its own shade
  float layer = 0.5 + 0.5 * sin((elev * 30000.0 + cA.z * 6.0 + n2 * 2.0) * 6.28318530718); // thin bedding on the slab edges
  vec3 slabC = mix(vec3(0.95, 0.92, 0.88), vec3(1.12, 1.06, 0.98), zWeath) * (1.0 + 0.28 * tone);
  ADD(slab * (1.0 - zYoung) * (1.0 - zBlock), tMat(slabC, 0.14, n1, n2) * rgr * (1.0 - 0.45 * crackB)); // 1 layered platy basalt slabs
  ADD(slab * zYoung, tMat(vec3(0.7, 0.68, 0.66) * (1.0 + 0.2 * tone), 0.06, n1, n2) * (1.0 - 0.35 * crackB)); // 2 young dark lava plates
  ADD(slab * zBlock, tMat(vec3(1.0, 0.96, 0.92) * (1.0 + 0.3 * tone), 0.12, n1, n2) * (1.0 - 0.5 * crackB)); // 3 broken plates and blocks
  ADD(crackA * (1.0 - tess * 0.5) * 2.0 + plains * zSoil * 0.5, tMat(vec3(0.55, 0.5, 0.46), 0.05, n1, n2)); // 4 dark fine soil in the gaps
  h += slab * (0.05 + 0.04 * tone + 0.015 * layer) * (1.0 - crackB) - plains * crackA * 0.03; // slabs stand above the soil, each at its own level
  // gravel and granules collect in the gaps (Venera 13)
  PEB((0.12 + 0.5 * crackA + 0.3 * zSoil) * plains, 0.125, 953, peb, pebId)
  PEB((0.2 + 0.5 * crackA) * plains, 0.0625, 954, peb2, pebId2)
  ADD(peb * 14.0, tMat(mix(vec3(0.62, 0.58, 0.55), vec3(1.05, 1.0, 0.95), pebId), 0.06, n1, n2)); // 5 pebbles and slab fragments
  ADD(peb2 * 8.0, tMat(mix(vec3(0.7, 0.65, 0.6), vec3(0.95, 0.9, 0.85), pebId2), 0.04, n1, n2)); // 6 granules (coarse sand)
  ADD(roughF * (1.0 - tess) * (1.0 - crackA) * 1.1, tMat(vec3(0.82, 0.8, 0.78) * (1.0 + 0.25 * tone), 0.2, n1, n3) * rgr * (1.0 - 0.4 * crackB)); // 7 rough (radar-bright) lava flows
  ADD(roughF * tSmooth(0.2, 0.5, z1) * 0.8, tMat(vec3(0.62, 0.6, 0.58), 0.12, n1, n3));    // 8 clinker in rough flows
  ADD(tess * (1.0 - crackA * 0.5) * 1.2, tMat(vec3(1.08, 1.04, 0.98) * (1.0 + 0.2 * tone), 0.16, n1, n3) * rgr * (1.0 - 0.4 * crackB));        // 9 tessera ridges (deformed old crust)
  ADD(tess * tSmooth(0.0, 0.4, -z2) * 0.8, tMat(vec3(0.8, 0.75, 0.7), 0.05, n1, n2));      // 10 fines in tessera troughs
  ADD(steep * (1.0 - tess), tMat(vec3(0.85, 0.82, 0.8), 0.1, n1, n2));                      // 11 volcano flanks and scarps
  ADD(rockC * 1.6 + fresh * 1.5, tMat(vec3(1.06, 1.02, 0.98), 0.15, n1, n2));              // 12 angular blocks (Venera 9)
  ADD(snow * 2.5, tMat(vec3(1.7, 1.7, 1.72), 0.08, n1, n2));                                // 13 high-altitude "metal frost"
  if (snow > 0.2) rough = mix(rough, 0.45, snow);
  ADD(tSmooth(0.3, 0.6, n3) * 0.35 * plains * (1.0 - slab), tMat(vec3(0.88, 0.82, 0.74), 0.04, n1, n2)); // 14 wind-blown fines and streaks
  h += pebH + 0.006 * n0 * (1.0 - crackA);
#elif T_BODY == 4
  // ------------------------------------------------ Mars (Curiosity, Perseverance, Opportunity and Spirit images)
  float dust = cls.y, sand = cls.z, ice = cls.w;
  float steep = tSmooth(0.32, 0.6, slope);
  float flatF = 1.0 - steep;
  float bare = (1.0 - dust) * (1.0 - sand) * (1.0 - ice);
  // zones: mudstone/sandstone pavement, pebble lag, sand sheets and drifts, dust
  float zRock = tSmooth(0.2, 0.7, zA) * (1.0 - ice);
  float zSandS = tSmooth(0.5, 1.0, -zA) * (1.0 - ice) * (1.0 - zRock);
  float zDrift = tSmooth(0.6, 1.1, zB) * (1.0 - zRock) * (1.0 - ice);
  float zLag = (1.0 - zRock) * (1.0 - zSandS) * (1.0 - zDrift) * (1.0 - ice);
  float rip = pxm < 2.0 ? tRipples(pL, vAbs, 1.0, max(-1, int(ceil(log2(pxm * 3.0)))), 3) * (1.0 - tSmooth(1.0, 2.0, pxm)) : 0.0;
  ADD(dust * flatF * (1.0 - ice) * (1.0 - zRock * 0.7) * (1.0 - zSandS * 0.85), tMat(vec3(1.06, 0.95, 0.85), 0.04, n1, n2)); // 1 dust mantle
  ADD(zDrift * flatF * 1.1, tMat(vec3(1.14, 0.98, 0.84), 0.03, n1, n2) * (1.0 + 0.25 * rip)); // 2 bright dust drifts
  ADD((sand + zSandS * 1.6) * (1.0 - ice) * flatF, tMat(TABS(vec3(0.62, 0.6, 0.62)), 0.05, n1, n2) * (1.0 + 0.5 * rip)); // 3 dark basaltic sand sheets (grey, slightly blue)
  h += zSandS * flatF * 0.05 * rip;
  // bedrock pavement: Murray mudstone plates (1 m) with sulfate veins (bright, thin) and sand in the joints
  vec3 cM = pxm < 0.12 ? tCells(pL, 931, int(${PERIOD}.0 + 0.5) - 1) : vec3(0.5, 1.0, 0.5);
  float fM = 1.0 - tSmooth(0.05, 0.12, pxm);
  float joint = (1.0 - tSmooth(0.0, 0.07, cM.y - cM.x)) * fM;
  vec3 cV = pxm < 0.04 ? tCells(pL / 0.25, 933, int(${PERIOD}.0 / 0.25 + 0.5) - 1) : vec3(0.5, 1.0, 0.5);
  float vein = (1.0 - tSmooth(0.0, 0.03, cV.y - cV.x)) * (1.0 - tSmooth(0.015, 0.04, pxm)) * tSmooth(0.2, 0.5, cV.z);
  float plate = zRock * flatF * (1.0 - joint);
  float ptone = (cM.z - 0.5) * fM;
  ADD(plate * (1.0 - vein), tMat(mix(vec3(1.22, 1.08, 0.98), vec3(1.05, 0.95, 0.88), tSmooth(-1.0, 1.0, z2)) * (1.0 + 0.22 * ptone), 0.06, n1, n2)); // 4 mudstone / sandstone plates
  ADD(plate * vein * 2.0, tMat(TABS(vec3(1.9, 1.85, 1.78)), 0.03, n1, n2));                      // 5 calcium-sulfate veins
  ADD(zRock * flatF * joint * 1.2, tMat(TABS(vec3(0.66, 0.63, 0.63)), 0.04, n1, n2));             // 6 sand in the joints
  h += plate * (0.04 + 0.03 * ptone) - zRock * joint * 0.03 + plate * vein * 0.006;
  // duricrust between the zones
  float crust = bare * flatF * tSmooth(-0.2, 0.3, n3) * (1.0 - zRock);
  ADD(crust, tMat(vec3(1.02, 0.97, 0.92), 0.05, n1, n2) * (1.0 - 0.3 * joint));            // 7 duricrust
  float band = 0.5 + 0.5 * sin(elev * 1000.0 / 2.5 + 3.0 * TN(32.0, 932));
  ADD(steep * (1.0 - ice), tMat(vec3(1.08, 0.97, 0.86) * (0.88 + 0.24 * band), 0.1, n1, n3)); // 8 layered sedimentary bedrock
  h += steep * 0.15 * floor(band * 3.0) / 3.0;
  float lava = tSmooth(4.0, 8.0, elev) * (1.0 - dust * 0.6);
  ADD(lava, tMat(mix(vec3(0.8, 0.76, 0.74), TABS(vec3(0.75, 0.73, 0.73)), 0.4), 0.14, n1, n3));    // 9 Tharsis lava flows
  ADD(rockC * 2.5, tMat(mix(vec3(0.62, 0.58, 0.56), TABS(vec3(0.6, 0.58, 0.58)), 0.6), 0.15, n1, n2));                             // 10 basalt float rocks and boulders
  ADD(ice * 2.0, tMat(TABS(vec3(1.55, 1.57, 1.62)), 0.06, n1, n3));                               // 11 polar water ice
  float co2 = tSmooth(58.0, 70.0, abs(lat)) * tSmooth(0.1, 0.5, n3) * (1.0 - ice);
  ADD(co2 * 0.8, tMat(TABS(vec3(1.35, 1.36, 1.42)), 0.05, n1, n2));                               // 12 CO2 frost patches
  ADD(steep * tSmooth(0.2, 0.6, n2) * 0.6, tMat(vec3(1.12, 1.03, 0.94), 0.08, n1, n2));    // 13 gully and talus fans
  ADD(fresh * 1.2, tMat(mix(vec3(0.82, 0.83, 0.88), TABS(vec3(0.75, 0.74, 0.76)), 0.5), 0.08, n1, n2));                             // 14 fresh dark impact ejecta
  ADD(bare * tSmooth(0.32, 0.45, lum) * flatF, tMat(vec3(1.1, 1.06, 1.0), 0.06, n1, n2));   // 15 light-toned deposits
  // pebble lag: dark basalt and pale sandstone pebbles on the regolith, hematite spherules ("blueberries") in places
  float lagD = (0.1 + 0.55 * zLag + 0.25 * zRock * joint) * flatF * (1.0 - dust * 0.5) * (1.0 - zDrift);
  PEB(lagD, 0.125, 955, peb, pebId)
  PEB(lagD * 1.3, 0.0625, 956, peb2, pebId2)
  float blue = tSmooth(1.0, 1.6, z3) * 0.8;
  ADD(peb * 14.0, tMat(pebId < 0.65 ? mix(vec3(0.5, 0.47, 0.46), TABS(vec3(0.5, 0.49, 0.5)), 0.4 + 0.5 * pebId) : vec3(1.25, 1.1, 0.96), 0.08, n1, n2)); // 16 pebbles (basalt / sandstone)
  ADD(peb2 * 8.0, tMat(mix(mix(vec3(0.6, 0.55, 0.52), TABS(vec3(0.58, 0.56, 0.56)), 0.4), TABS(vec3(0.4, 0.41, 0.46)), blue), 0.04, n1, n2)); // 17 granules and spherules
  ADD(zLag * flatF * 0.6, tMat(vec3(0.96, 0.88, 0.8), 0.06, n1, n2));                        // 18 regolith under the lag
  h += pebH;
#endif
  return wsum > 0.0 ? acc / wsum : vec3(1.0);
}
`;

// ---------------------------------------------------------------- the material
function terrainMaterial(body, color, aux, uniforms) {
  const B = BODY[body];
  const m = new THREE.MeshStandardMaterial({ map: color, roughness: 1, metalness: 0 });
  m.defines = { T_BODY: BODY_ID[body], T_SEED: B.seed, T_KMAX: B.kMax, T_ROUGH: B.rough.toFixed(4), T_CRAT: B.crat.toFixed(4), T_ROCK: B.rock.toFixed(4), T_RIDGE: B.ridge.toFixed(4) };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aLoc; attribute vec3 aAbs; attribute vec2 aInfo; attribute vec2 aMorph;\nvarying vec3 vLoc; varying vec3 vAbs; varying vec2 vInfo; varying vec3 vNB; varying float vSkirt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLoc = aLoc; vAbs = aAbs; vInfo = vec2(abs(aInfo.x), aInfo.y); vSkirt = aInfo.x < 0.0 ? 1.0 : 0.0; vNB = normal;\nif (aMorph.y > 0.0) { float tMd = length((modelMatrix * vec4(transformed, 1.0)).xyz - cameraPosition); transformed -= normalize(aAbs) * aMorph.x * smoothstep(0.6, 0.95, tMd / aMorph.y); } // geomorph: the finest octave of the mesh grows in as the camera nears, so nothing pops');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uAux; uniform sampler2D uDem; uniform vec3 uDemP; uniform float uR; uniform vec3 uSunB;
uniform float uDetail; uniform float uShadowQ; uniform float uDirect; uniform vec3 uSky; uniform vec3 uHaze; uniform float uHazeK;
uniform vec3 uLightFix; uniform float uSkyDir; uniform float uPxBias; uniform float uLS; uniform float uTexelM; uniform float uNight; uniform mat3 uBodyToView;
varying vec3 vLoc; varying vec3 vAbs; varying vec2 vInfo; varying vec3 vNB; varying float vSkirt;
${DETAIL_GLSL}
${MATERIALS_GLSL}
// elevation (km) from the global map, manual bilinear of the 16-bit values (R = low byte, G = high byte)
float tDemAt(ivec2 p, ivec2 sz) { p.x = (p.x % sz.x + sz.x) % sz.x; p.y = clamp(p.y, 0, sz.y - 1); vec2 c = texelFetch(uDem, p, 0).rg; return c.r * 255.0 + c.g * 65280.0; }
float tDem(vec3 d) {
  ivec2 sz = textureSize(uDem, 0);
  vec2 uv = vec2(atan(-d.z, d.x) / 6.28318530718 + 0.5, acos(clamp(d.y, -1.0, 1.0)) / 3.14159265359);
  vec2 f = uv * vec2(sz) - 0.5; ivec2 i = ivec2(floor(f)); vec2 t = fract(f);
  float a = mix(tDemAt(i, sz), tDemAt(i + ivec2(1, 0), sz), t.x), b = mix(tDemAt(i + ivec2(0, 1), sz), tDemAt(i + ivec2(1, 1), sz), t.x);
  return uDemP.x + mix(a, b, t.y) * uDemP.y * uDemP.z;
}
// sunlight blocked by mountains and crater rims of the real elevation map: march toward the Sun over the map
float tHorizonShadow(vec3 n, float h0) {
  float mu = dot(n, uSunB);
  if (uShadowQ <= 0.0 || mu < -0.05 || mu > 0.6) return 1.0;
  vec3 t = normalize(uSunB - n * mu);
  float tanE = mu / sqrt(max(1e-4, 1.0 - mu * mu));
  float texKm = uTexelM / 1000.0;
  float d = texKm * 0.8, vis = 1.0;
  int steps = int(uShadowQ);
  for (int i = 0; i < 40; i++) {
    if (i >= steps) break;
    vec3 p = normalize(n + t * (d / uR));
    float rayH = h0 + d * tanE + d * d / (2.0 * uR);
    float H = tDem(p);
    vis = min(vis, clamp((rayH - H) / (d * 0.012 + texKm * 0.15) + 0.5, 0.0, 1.0));
    if (vis <= 0.0) break;
    d *= 1.28;
  }
  return vis;
}
vec3 tDetailNormal(vec3 surfPos, vec3 n, float h) {
  vec3 sx = dFdx(surfPos), sy = dFdy(surfPos);
  vec3 r1 = cross(sy, n), r2 = cross(n, sx); float det = dot(sx, r1);
  vec2 dh = vec2(dFdx(h), dFdy(h));
  vec3 g = abs(det) * n - sign(det) * (dh.x * r1 + dh.y * r2);
  return det == 0.0 || dot(g, g) <= 0.0 ? n : normalize(g);
}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
  #if T_BODY == 3
  { float tL = dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15)); // the radar-calibrated map is very saturated: on the ground the basalt is a muted grey-brown (Venera 13, 14)
    diffuseColor.rgb = mix(vec3(tL) * vec3(1.12, 0.96, 0.8) * 1.05, diffuseColor.rgb, 0.42); }
  #endif
  vec3 tUp = normalize(vAbs);
  vec3 tNg = normalize(vNB);
  float tSlope = 1.0 - clamp(dot(tNg, tUp), 0.0, 1.0);
  vec4 tCls = texture2D(uAux, vMapUv);
  float tLat = degrees(asin(clamp(tUp.y, -1.0, 1.0)));
  // pixel footprint in metres (the finer direction: grazing views stay sharp along the view)
  float tPx = max(1e-3, min(length(dFdx(vLoc)), length(dFdy(vLoc))));
  float tPxMax = max(length(dFdx(vLoc)), length(dFdy(vLoc)));
  float tH = 0.0, tFresh = 0.0, tRockC = 0.0, tFloor = 0.0, tRough = 1.0;
  // footprint for detail: close to the coarser direction, so nothing finer than a pixel is drawn (no shimmer when the view moves)
  tPxG = max(1e-3, mix(sqrt(tPx * tPxMax), tPxMax, 0.6)) * uPxBias; // uPxBias > 1 on slower GPUs: fewer octaves per pixel
  int kTop = min(int(round(log2(vInfo.x))) - 1, T_KMAX);
  int kLo = max(${K_MIN}, int(ceil(log2(tPxG * 2.5))));
  if (uDetail > 0.0) {
    for (int k = 12; k >= ${K_MIN}; k--) {
      if (k > kTop) continue;
      if (k < kLo) break;
      float lam = exp2(float(k));
      bool fine = lam <= ${FINE_MAX}.0;
      vec3 p = fine ? vLoc / lam : vAbs / lam;
      int m = fine ? int(${PERIOD}.0 / lam + 0.5) - 1 : -1;
      float fadeIn = smoothstep(tPxG * 2.5, tPxG * 6.0, lam);
      tH += fadeIn * tOctave(p, k, lam, m, tCls, tFresh, tRockC, tFloor);
    }
    #if T_BODY == 4
    if (tCls.z > 0.02 && kTop >= -1) tH += tRipples(vLoc, vAbs, tCls.z, max(kLo, -1), min(kTop, 3));
    #endif
  }
  // materials: strongest when a pixel is much smaller than a texel of the colour map
  float tNear = 1.0 - smoothstep(uTexelM * 0.08, uTexelM * 0.8, tPxMax);
  if (tNear > 0.0 && uDetail > 0.0) {
    float hm = 0.0;
    vec3 tMod = surfaceMaterials(diffuseColor.rgb, tCls, tSlope, vInfo.y, tLat, tFresh, tRockC, tFloor, vLoc, 0, tPxG, hm, tRough);
    diffuseColor.rgb *= mix(vec3(1.0), tMod, tNear);
    tH += hm * tNear;
  }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  if (tH != 0.0 && vSkirt < 0.5) normal = tDetailNormal(-vViewPosition, normal, tH / 1000.0);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = tRough;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  {
    float tShadow = tHorizonShadow(tUp, tDem(tUp) + 0.02);
    vec3 tSunV = normalize(uBodyToView * uSunB), tUpV = normalize(uBodyToView * tUp);
    // airless regolith: the Lommel-Seeliger law flattens the shading toward the limb (the full Moon looks like a disc)
    float tMu0 = max(dot(normal, tSunV), 0.0), tMu = max(dot(normal, normalize(vViewPosition) * -1.0), 0.05);
    float tLSf = mix(1.0, 2.0 / (tMu0 + tMu), uLS);
    reflectedLight.directDiffuse *= tShadow * uDirect * min(tLSf, 3.0) * uLightFix; reflectedLight.directSpecular *= tShadow * uDirect * uLightFix;
    // diffuse light from the sky (Mars dust, Venus clouds)
    float tDay = smoothstep(-0.12, 0.3, dot(tUp, uSunB));
    reflectedLight.indirectDiffuse += diffuseColor.rgb * uSky * tDay * (1.0 - uSkyDir + uSkyDir * dot(normal, tUpV));
    // the 740 K surface of Venus glows a dull red in the dark
    reflectedLight.indirectDiffuse += vec3(0.05, 0.008, 0.0) * uNight * (1.0 - tDay);
  }`)
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
  if (uHazeK > 0.0) {
    float tHz = 1.0 - exp(-length(vViewPosition) * uHazeK);
    float tDay2 = smoothstep(-0.15, 0.25, dot(normalize(vAbs), uSunB));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, uHaze * tDay2, tHz);
  }`);
  };
  m.customProgramCacheKey = () => 'terrain-' + body;
  return m;
}

// ---------------------------------------------------------------- the quadtree
export class PlanetTerrain {
  // def: { R (km), dem, aux, color urls }, opts: { renderer, maxAniso, workers }
  constructor(body, def, opts = {}) {
    this.body = body; this.R = def.R; this.def = def;
    this.group = new THREE.Group(); this.group.name = 'terrain-' + body;
    this.group.visible = false;
    this.state = 'loading'; this.fn = null; this.error = null;
    this.nodes = new Map(); this.frame = 0; this.visible = 0; this.inflight = 0; this.exag = 1;
    this.splitK = 2.2; this.maxInflight = 8;
    const loader = new THREE.TextureLoader();
    this.color = def.colorTex || loader.load(def.color);
    this.color.colorSpace = THREE.SRGBColorSpace; this.color.wrapS = THREE.RepeatWrapping; this.color.anisotropy = opts.maxAniso || 8;
    this.aux = loader.load(def.aux); this.aux.wrapS = THREE.RepeatWrapping; this.aux.colorSpace = THREE.NoColorSpace;
    this.uniforms = {
      uAux: { value: this.aux }, uDem: { value: null }, uDemP: { value: new THREE.Vector3(0, 0.001, 1) }, uR: { value: this.R },
      uSunB: { value: new THREE.Vector3(1, 0, 0) }, uDetail: { value: 1 }, uShadowQ: { value: 22 }, uDirect: { value: 1 },
      uSky: { value: new THREE.Color(0, 0, 0) }, uHaze: { value: new THREE.Color(0, 0, 0) }, uHazeK: { value: 0 },
      uLS: { value: 0 }, uLightFix: { value: new THREE.Color(1, 1, 1) }, uSkyDir: { value: 0.45 }, uPxBias: { value: 1 }, uTexelM: { value: 2 * Math.PI * this.R * 1000 / 8192 }, uNight: { value: 0 }, uBodyToView: { value: new THREE.Matrix3() },
    };
    this.material = terrainMaterial(body, this.color, this.aux, this.uniforms);
    const idx = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
    const nv = (N + 1) * (N + 1), edgeTop = [];
    const edge = (e, q) => e === 0 ? [q, 0] : e === 1 ? [N, q] : e === 2 ? [N - q, N] : [0, N - q];
    for (let e = 0; e < 4; e++) for (let q = 0; q <= N; q++) { const [i, j] = edge(e, q); edgeTop.push(j * (N + 1) + i); }
    for (let e = 0; e < 4; e++) for (let q = 0; q < N; q++) {
      const s0 = e * (N + 1) + q, a = edgeTop[s0], b = edgeTop[s0 + 1], sa = nv + s0, sb = sa + 1;
      idx.push(a, sa, b, b, sa, sb, a, b, sa, b, sb, sa);
    }
    this.index = new THREE.BufferAttribute(new Uint32Array(idx), 1);
    this.maxLevel = Math.ceil(Math.log2(this.R * 1000 * Math.PI / 2 / N / 0.15));
    this._startWorker(def);
  }
  _startWorker(def) {
    let w;
    try { w = new Worker(new URL('./terrain-worker.js', import.meta.url), { type: 'module' }); }
    catch (e) { this.state = 'error'; this.error = String(e); return; }
    this.worker = w;
    w.onmessage = (e) => this._onMsg(e.data);
    w.onerror = (e) => { this.state = 'error'; this.error = e.message || 'worker'; console.error('terrain worker', e); };
    w.postMessage({ type: 'init', body: this.body, R: this.R, dem: new URL(def.dem, location.href).href, aux: new URL(def.aux, location.href).href, wantCopy: true, exag: this.exag });
  }
  _onMsg(m) {
    if (m.type === 'ready') {
      this.dem = { w: m.w, h: m.h, lo: m.lo, step: m.step, data: m.data };
      this.fn = new TerrainFn(this.body, this.R, this.dem, m.aux);
      this.fn.exag = this.exag;
      const tex = new THREE.DataTexture(new Uint8Array(m.data.buffer), m.w, m.h, THREE.RGFormat, THREE.UnsignedByteType);
      tex.flipY = false; tex.minFilter = tex.magFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
      this.demTex = tex;
      if (m.aux) { // exact class map (the image loader may lose colour where the alpha class is 0): rows flipped to the texture's v-up
        const A = m.aux, fl = new Uint8Array(A.data.length), rw = A.w * 4;
        for (let y = 0; y < A.h; y++) fl.set(A.data.subarray(y * rw, y * rw + rw), (A.h - 1 - y) * rw);
        const at = new THREE.DataTexture(fl, A.w, A.h, THREE.RGBAFormat, THREE.UnsignedByteType);
        at.wrapS = THREE.RepeatWrapping; at.colorSpace = THREE.NoColorSpace; at.magFilter = THREE.LinearFilter; at.minFilter = THREE.LinearMipmapLinearFilter;
        at.generateMipmaps = true; at.needsUpdate = true;
        this.aux.dispose(); this.aux = at; this.uniforms.uAux.value = at;
      }
      this.uniforms.uDem.value = tex; this.uniforms.uDemP.value.set(m.lo, m.step, this.exag);
      this.state = 'ready';
      if (this.onReady) this.onReady(this);
    } else if (m.type === 'chunk') {
      this.inflight--;
      const t = this.nodes.get(m.id);
      if (!t || t.dropped) return;
      this._buildMesh(t, m); t.state = 'ok';
    } else if (m.type === 'error') { this.state = 'error'; this.error = m.error; console.error('terrain', this.body, m.error); }
  }
  setExaggeration(x) {
    if (x === this.exag) return;
    this.exag = x; if (this.fn) this.fn.exag = x; this.uniforms.uDemP.value.z = x;
    this.worker?.postMessage({ type: 'exag', exag: x });
    for (const t of this.nodes.values()) this._drop(t);
    this.nodes.clear();
  }
  _buildMesh(t, m) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(m.nrm, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(m.uv, 2));
    g.setAttribute('aLoc', new THREE.BufferAttribute(m.loc, 3));
    g.setAttribute('aAbs', new THREE.BufferAttribute(m.abs, 3));
    g.setAttribute('aInfo', new THREE.BufferAttribute(m.info, 2));
    g.setAttribute('aMorph', new THREE.BufferAttribute(m.morph, 2));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, this.material);
    mesh.position.set(m.center[0], m.center[1], m.center[2]);
    mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    mesh.visible = false; mesh.receiveShadow = true;
    t.mesh = mesh; t.minH = m.minH; t.maxH = m.maxH;
    this.group.add(mesh);
  }
  _drop(t) {
    t.dropped = true;
    if (t.mesh) { this.group.remove(t.mesh); t.mesh.geometry.dispose(); t.mesh = null; }
  }
  _node(f, L, x, y) {
    const k = f + '/' + L + '/' + x + '/' + y;
    let t = this.nodes.get(k);
    if (!t) {
      const n = 2 ** L, c = faceDir(f, -1 + 2 * (x + 0.5) / n, -1 + 2 * (y + 0.5) / n, [0, 0, 0]);
      t = { k, f, L, x, y, c, ang: Math.PI / 2 / n * 0.8, state: 'new', used: 0, d: 0 };
      this.nodes.set(k, t);
    }
    return t;
  }
  // camLocal: camera in the body frame (km). bodyQuat: the body's world rotation (for lighting in view space).
  update(camLocal, bodyQuat, camera) {
    if (this.state !== 'ready') return 0;
    this.frame++;
    _m4.makeRotationFromQuaternion(bodyQuat).premultiply(_m4b.copy(camera.matrixWorldInverse).setPosition(0, 0, 0));
    this.uniforms.uBodyToView.value.setFromMatrix4(_m4);
    const r = camLocal.length(), cd = [camLocal.x / r, camLocal.y / r, camLocal.z / r];
    const gH = this.fn.heightKm(cd[0], cd[1], cd[2], 20);
    const alt = Math.max(0.0005, r - this.R - gH);
    const horizon = Math.acos(Math.min(1, this.R / (this.R + alt))) + Math.acos(this.R / (this.R + 25)) + 0.02;
    for (const t of this.nodes.values()) if (t.mesh) t.mesh.visible = false;
    const shown = [], want = [];
    const visit = (f, L, x, y) => {
      const t = this._node(f, L, x, y);
      t.used = this.frame;
      const cosA = t.c[0] * cd[0] + t.c[1] * cd[1] + t.c[2] * cd[2];
      const ang = Math.max(0, Math.acos(Math.max(-1, Math.min(1, cosA))) - t.ang);
      if (ang > horizon && L > 1) return;
      const size = this.R * Math.PI / 2 / 2 ** L;
      const dist = Math.hypot(ang * this.R, alt);
      t.d = dist;
      if (t.state === 'new') want.push(t);
      const split = L < this.maxLevel && dist < size * this.splitK;
      if (split) {
        const kids = [[2 * x, 2 * y], [2 * x + 1, 2 * y], [2 * x, 2 * y + 1], [2 * x + 1, 2 * y + 1]].map(([a, b]) => this._node(f, L + 1, a, b));
        for (const c of kids) { c.used = this.frame; if (c.state === 'new') { c.d = dist; want.push(c); } }
        if (kids.every((c) => c.state === 'ok')) { for (const c of kids) visit(f, L + 1, c.x, c.y); return; }
      } else if (L < this.maxLevel && dist < size * this.splitK * 1.6 && this.inflight < this.maxInflight) {
        // build the next level a little ahead of the camera, so it is ready before it is needed
        for (const [a, b] of [[2 * x, 2 * y], [2 * x + 1, 2 * y], [2 * x, 2 * y + 1], [2 * x + 1, 2 * y + 1]]) {
          const c = this._node(f, L + 1, a, b); c.used = this.frame; if (c.state === 'new') { c.d = dist * 1.6; want.push(c); }
        }
      }
      if (t.state === 'ok') shown.push(t);
    };
    for (let f = 0; f < 6; f++) visit(f, 0, 0, 0);
    this.complete = [0, 1, 2, 3, 4, 5].every((f) => this.nodes.get(f + '/0/0/0')?.state === 'ok');
    for (const t of shown) t.mesh.visible = true;
    this.visible = shown.length;
    // ask the worker for what is missing: coarse levels first, then the nearest
    if (this.inflight < this.maxInflight && want.length) {
      want.sort((a, b) => (a.L > 2) - (b.L > 2) || a.d / (2 ** -a.L) - b.d / (2 ** -b.L));
      for (const t of want) {
        if (this.inflight >= this.maxInflight) break;
        if (t.state !== 'new') continue;
        t.state = 'loading'; this.inflight++;
        this.worker.postMessage({ type: 'build', id: t.k, face: t.f, level: t.L, x: t.x, y: t.y, N, morphD: t.L > 0 ? 2 * this.R * Math.PI / 2 / 2 ** t.L * this.splitK : 0 }); // shown from size*splitK (then it splits) out to twice that (then its parent takes over)
      }
    }
    if (this.nodes.size > 2500) {
      const old = [...this.nodes.values()].filter((t) => this.frame - t.used > 90 && t.L > 0 && t.state === 'ok').sort((a, b) => a.used - b.used);
      for (const t of old.slice(0, this.nodes.size - 2000)) { this._drop(t); this.nodes.delete(t.k); }
    }
    return this.visible;
  }
  get loading() { return this.inflight; }
  // ground height (km above the reference sphere) under a body-frame unit direction, as the rover feels it
  heightAt(dx, dy, dz, kMin = -1) { return this.fn ? this.fn.heightKm(dx, dy, dz, kMin) : 0; }
  dispose() {
    for (const t of this.nodes.values()) this._drop(t);
    this.nodes.clear();
    this.worker?.terminate(); this.worker = null;
    this.material.dispose(); this.aux.dispose(); if (!this.def.colorTex) this.color.dispose(); this.demTex?.dispose();
    this.group.removeFromParent();
  }
}
