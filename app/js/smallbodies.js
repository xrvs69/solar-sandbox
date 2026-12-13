// Small bodies: named asteroids, comets and Kuiper-belt objects on Keplerian orbits around the Sun,
// plus particle clouds for the main asteroid belt, the Jupiter Trojans and the Kuiper belt.
// Orbit shapes (a, e, i, node, perihelion) are real, J2000 ecliptic. Where the position along the orbit is not
// pinned by a known perihelion date (T) or epoch anomaly (M0), it is approximate.
import * as THREE from 'three';

const AU = 149597870.7, DEG = Math.PI / 180, GSUN = 1.32712440018e11, G = 6.6743e-20;
const J2000 = Date.UTC(2000, 0, 1, 12);
const T = (s) => Date.parse(s + 'T00:00:00Z');
function hashDeg(s) { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return ((h >>> 0) % 36000) / 100; }
const gm = (rKm, rho = 2.0) => G * (4 / 3) * Math.PI * (rKm * 1000) ** 3 * rho * 1000 / 1e9 * 1e-0;

// [id, name, kind, a(AU), e, i, node, peri, {T | M0}, radius km, color, note]
const RAW = [
  // --- comets
  ['halley', '1P/Halley', 'comet', 17.834, 0.96714, 162.26, 58.42, 111.33, { T: '1986-02-09' }, 5.5, '#cfe6ff', 'Najsłynniejsza kometa, wraca co ok. 76 lat. Następne peryhelium: lipiec 2061.'],
  ['encke', '2P/Encke', 'comet', 2.215, 0.8483, 11.78, 334.57, 186.55, { T: '2023-10-22' }, 2.4, '#cfe6ff', 'Najkrótszy okres wśród jasnych komet: 3,3 roku.'],
  ['cg67p', '67P/Czuriumow-Gierasimienko', 'comet', 3.46, 0.641, 7.04, 50.14, 12.78, { T: '2021-11-02' }, 2.0, '#cfe6ff', 'Cel misji Rosetta i lądownika Philae (2014).'],
  ['halebopp', 'Hale-Bopp (C/1995 O1)', 'comet', 186, 0.9951, 89.43, 282.47, 130.59, { T: '1997-04-01' }, 30, '#e8f2ff', 'Wielka Kometa z 1997 roku, widoczna gołym okiem przez 18 miesięcy.'],
  ['swifttuttle', '109P/Swift-Tuttle', 'comet', 26.09, 0.9632, 113.45, 139.38, 152.98, { T: '1992-12-11' }, 13, '#cfe6ff', 'Źródło roju meteorów Perseidy (sierpień).'],
  ['tempeltuttle', '55P/Tempel-Tuttle', 'comet', 10.33, 0.9055, 162.49, 235.27, 172.5, { T: '1998-02-28' }, 1.8, '#cfe6ff', 'Źródło roju Leonidy (listopad).'],
  ['tempel1', '9P/Tempel 1', 'comet', 3.15, 0.51, 10.5, 68.9, 179.2, { T: '2022-03-04' }, 3.0, '#cfe6ff', 'W 2005 roku uderzył w nią impaktor misji Deep Impact.'],
  ['wild2', '81P/Wild 2', 'comet', 3.45, 0.537, 3.24, 136.1, 41.7, { T: '2022-12-15' }, 2.0, '#cfe6ff', 'Sonda Stardust przywiozła z niej pył na Ziemię (2006).'],
  ['neowise', 'NEOWISE (C/2020 F3)', 'comet', 270, 0.9992, 128.94, 61.01, 37.28, { T: '2020-07-03' }, 2.5, '#e8f2ff', 'Najjaśniejsza kometa na półkuli północnej od 1997 roku.'],
  ['ponsbrooks', '12P/Pons-Brooks', 'comet', 17.2, 0.9546, 74.19, 255.86, 198.99, { T: '2024-04-21' }, 15, '#cfe6ff', '„Kometa z rogami”, peryhelium w kwietniu 2024.'],
  ['giacobini', '21P/Giacobini-Zinner', 'comet', 3.5, 0.71, 32.0, 195.4, 172.8, { T: '2018-09-10' }, 1.0, '#cfe6ff', 'Źródło roju Drakonidy.'],
  ['wirtanen', '46P/Wirtanen', 'comet', 3.09, 0.659, 11.7, 82.2, 356.3, { T: '2018-12-12' }, 0.6, '#cfe6ff', 'W 2018 minęła Ziemię w odległości 11,6 mln km.'],
  // --- asteroids (main belt, near-Earth, Trojans, centaurs)
  ['ceres', 'Ceres', 'dwarf', 2.767, 0.0785, 10.59, 80.3, 73.6, { M0: 6.07 }, 469.7, '#a49d94', 'Największe ciało pasa planetoid, planeta karłowata. Misja Dawn (2015–2018).', 'ceres.jpg'],
  ['pallas', '2 Pallas', 'asteroid', 2.773, 0.2302, 34.84, 173.08, 310.05, { M0: 352.9 }, 256, '#9a948c', 'Druga co do wielkości planetoida, mocno nachylona orbita.'],
  ['vesta', '4 Vesta', 'asteroid', 2.362, 0.0887, 7.14, 103.81, 151.2, { M0: 341.0 }, 262.7, '#b0a898', 'Najjaśniejsza planetoida. Odwiedzona przez sondę Dawn (2011–2012).'],
  ['hygiea', '10 Hygiea', 'asteroid', 3.139, 0.1125, 3.83, 283.2, 312.3, null, 217, '#7d776f', 'Czwarta co do wielkości, prawie kulista.'],
  ['juno3', '3 Juno', 'asteroid', 2.669, 0.2563, 12.99, 169.85, 248.1, null, 123, '#a39c90', 'Jedna z pierwszych odkrytych planetoid (1804).'],
  ['interamnia', '704 Interamnia', 'asteroid', 3.057, 0.155, 17.3, 280.3, 95.0, null, 166, '#7a746c', ''],
  ['europa52', '52 Europa', 'asteroid', 3.101, 0.107, 7.48, 128.7, 343.1, null, 160, '#7a746c', ''],
  ['davida', '511 Davida', 'asteroid', 3.168, 0.19, 15.9, 107.6, 338, null, 145, '#7a746c', ''],
  ['sylvia', '87 Sylvia', 'asteroid', 3.48, 0.09, 10.9, 73.0, 263, null, 136, '#7a746c', 'Ma dwa małe księżyce: Romulusa i Remusa.'],
  ['psyche', '16 Psyche', 'asteroid', 2.924, 0.134, 3.1, 150.0, 229, null, 113, '#b8b2a8', 'Planetoida metaliczna, cel sondy Psyche (przylot 2029).'],
  ['lutetia', '21 Lutetia', 'asteroid', 2.435, 0.164, 3.06, 80.9, 250.0, null, 49, '#8f887e', 'Minięta przez sondę Rosetta (2010).'],
  ['ida', '243 Ida', 'asteroid', 2.861, 0.044, 1.13, 324.0, 110.5, null, 15.7, '#8f887e', 'Pierwsza planetoida, przy której odkryto księżyc (Dactyl).'],
  ['mathilde', '253 Mathilde', 'asteroid', 2.646, 0.263, 6.74, 179.6, 157.4, null, 26, '#5f5a55', ''],
  ['gaspra', '951 Gaspra', 'asteroid', 2.21, 0.173, 4.1, 253.2, 129.5, null, 6, '#8f887e', 'Pierwsza planetoida sfotografowana z bliska (Galileo, 1991).'],
  ['eros', '433 Eros', 'asteroid', 1.458, 0.2227, 10.83, 304.3, 178.9, null, 8.4, '#a8906a', 'Pierwsza planetoida z sondą na orbicie i lądowaniem (NEAR Shoemaker, 2001).'],
  ['ganymed', '1036 Ganymed', 'asteroid', 2.665, 0.533, 26.7, 215.5, 132.4, null, 17.5, '#8f887e', 'Największa planetoida bliska Ziemi.'],
  ['itokawa', '25143 Itokawa', 'asteroid', 1.324, 0.280, 1.62, 69.08, 162.8, null, 0.165, '#a8a090', 'Próbki przywiezione przez sondę Hayabusa (2010).'],
  ['ryugu', '162173 Ryugu', 'asteroid', 1.190, 0.190, 5.88, 251.6, 211.4, null, 0.45, '#4a4642', 'Próbki przywiezione przez Hayabusa2 (2020).'],
  ['bennu', '101955 Bennu', 'asteroid', 1.126, 0.2037, 6.03, 2.06, 66.2, null, 0.245, '#4a4642', 'Próbki przywiezione przez OSIRIS-REx (2023).'],
  ['apophis', '99942 Apophis', 'asteroid', 0.9224, 0.1914, 3.34, 204.0, 126.4, null, 0.17, '#8f887e', '13 kwietnia 2029 minie Ziemię w odległości ok. 32 000 km.'],
  ['didymos', '65803 Didymos', 'asteroid', 1.644, 0.384, 3.41, 73.2, 319.6, null, 0.39, '#8f887e', 'W jej księżyc Dimorphos uderzyła sonda DART (2022).'],
  ['phaethon', '3200 Phaethon', 'asteroid', 1.271, 0.8898, 22.26, 265.2, 322.2, null, 2.9, '#6b6560', 'Źródło roju Geminidy (grudzień).'],
  ['toutatis', '4179 Toutatis', 'asteroid', 2.53, 0.629, 0.45, 124.4, 278.8, null, 1.3, '#8f887e', ''],
  ['hektor', '624 Hektor', 'asteroid', 5.26, 0.023, 18.2, 342.8, 185.6, null, 100, '#6b5a4c', 'Największy Trojańczyk Jowisza.'],
  ['patroclus', '617 Patroclus', 'asteroid', 5.21, 0.14, 22.0, 44.4, 307, null, 70, '#6b5a4c', 'Podwójny Trojańczyk, cel sondy Lucy (2033).'],
  ['eurybates', '3548 Eurybates', 'asteroid', 5.21, 0.09, 8.1, 43.5, 27.7, null, 32, '#6b5a4c', 'Trojańczyk, cel sondy Lucy (2027).'],
  ['chiron', '2060 Chiron', 'centaur', 13.7, 0.379, 6.95, 209.3, 339.3, null, 108, '#8a8f99', 'Centaur: krąży między Saturnem a Uranem i bywa aktywny jak kometa.'],
  ['chariklo', '10199 Chariklo', 'centaur', 15.8, 0.172, 23.4, 300.4, 241.5, null, 124, '#8a8f99', 'Najmniejsze znane ciało z pierścieniami.'],
  ['pholus', '5145 Pholus', 'centaur', 20.3, 0.57, 24.7, 119.4, 354.8, null, 90, '#a0624a', 'Jeden z najbardziej czerwonych obiektów Układu Słonecznego.'],
  // --- Kuiper belt and beyond
  ['eris', 'Eris', 'dwarf', 67.8, 0.441, 44.04, 35.95, 151.6, { M0: 204.2 }, 1163, '#e8e6e2', 'Najcięższa znana planeta karłowata, ok. 96 AU od Słońca.'],
  ['haumea', 'Haumea', 'dwarf', 43.1, 0.195, 28.2, 122.2, 239.2, { M0: 205.0 }, 816, '#dcdad6', 'Wydłużona, wiruje w 4 godziny, ma pierścień.'],
  ['makemake', 'Makemake', 'dwarf', 45.4, 0.161, 29.0, 79.6, 294.8, { M0: 147.0 }, 715, '#d9a888', 'Planeta karłowata z Pasa Kuipera, czerwonawa.'],
  ['gonggong', 'Gonggong', 'kbo', 67.4, 0.50, 30.6, 336.8, 207.7, { M0: 96.0 }, 615, '#b0604a', 'Jeden z największych obiektów za Neptunem.'],
  ['quaoar', 'Quaoar', 'kbo', 43.7, 0.04, 7.99, 188.8, 147.5, { M0: 285.0 }, 555, '#a8766a', 'Ma pierścień leżący daleko poza granicą Roche’a.'],
  ['sedna', 'Sedna', 'kbo', 506, 0.855, 11.93, 144.5, 311.3, { T: '2076-07-18' }, 500, '#c25a3c', 'Okres obiegu ok. 11 400 lat, peryhelium w 2076 roku.'],
  ['orcus', 'Orkus', 'kbo', 39.2, 0.227, 20.6, 268.8, 72.3, { M0: 165.0 }, 455, '#a8a6a2', '„Anty-Pluton”: plutino po przeciwnej stronie orbity niż Pluton.'],
  ['salacia', 'Salacia', 'kbo', 42.2, 0.10, 23.9, 280.0, 309.0, null, 423, '#7a7672', ''],
  ['varuna', 'Varuna', 'kbo', 43.0, 0.056, 17.2, 97.3, 273.2, null, 330, '#a07a6a', ''],
  ['ixion', 'Iksjon', 'kbo', 39.6, 0.24, 19.6, 71.0, 300.7, null, 355, '#a07a6a', ''],
  ['arrokoth', 'Arrokoth', 'kbo', 44.6, 0.041, 2.45, 159.0, 174.0, null, 18, '#c06a4a', 'Najdalsze ciało odwiedzone przez sondę (New Horizons, 1.01.2019).'],
];
const KINDS = { comet: 'Kometa', asteroid: 'Planetoida', dwarf: 'Planeta karłowata', kbo: 'Obiekt Pasa Kuipera', centaur: 'Centaur' };
export const SMALL = RAW.map(([id, name, kind, a, e, i, node, peri, ep, r, color, note, texture]) => {
  const n = Math.sqrt(GSUN / (a * AU) ** 3); // rad/s
  let M0, exact = !!ep;
  if (ep?.T) M0 = (-n * (T(ep.T) - J2000) / 1000) / DEG; // mean anomaly at J2000 from perihelion date
  else if (ep?.M0 !== undefined) M0 = ep.M0;
  else M0 = hashDeg(id);
  return { id, name, kind, kindName: KINDS[kind], a, e, i, node, peri, M0: ((M0 % 360) + 360) % 360, n, exact, radius: r, color, note, texture,
    GM: G * (4 / 3) * Math.PI * (r * 1000) ** 3 * (kind === 'comet' ? 600 : kind === 'kbo' || kind === 'dwarf' ? 1900 : 2100),
    period: 2 * Math.PI / n / 31557600 };
});
export const smallById = (id) => SMALL.find((s) => s.id === id);
void gm;

// heliocentric J2000-ecliptic position (km) at time t (ms)
export function smallPos(s, t) {
  const M = (s.M0 * DEG + s.n * (t - J2000) / 1000) % (2 * Math.PI);
  let E = s.e > 0.8 ? Math.PI : M;
  for (let k = 0; k < 60; k++) { const d = (E - s.e * Math.sin(E) - M) / (1 - s.e * Math.cos(E)); E -= d; if (Math.abs(d) < 1e-12) break; }
  const a = s.a * AU, x = a * (Math.cos(E) - s.e), y = a * Math.sqrt(1 - s.e * s.e) * Math.sin(E);
  const O = s.node * DEG, w = s.peri * DEG, i = s.i * DEG;
  const cO = Math.cos(O), sO = Math.sin(O), ci = Math.cos(i), si = Math.sin(i), cw = Math.cos(w), sw = Math.sin(w);
  return [(cO * cw - sO * sw * ci) * x + (-cO * sw - sO * cw * ci) * y,
    (sO * cw + cO * sw * ci) * x + (-sO * sw + cO * cw * ci) * y,
    (sw * si) * x + (cw * si) * y];
}

// ---------------------------------------------------------------- comet coma + tails
let tailTex = null;
function tailTexture() {
  if (tailTex) return tailTex;
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 256;
  const g = cv.getContext('2d');
  const img = g.createImageData(64, 256);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 64; x++) {
    const along = 1 - y / 255, across = Math.abs(x / 31.5 - 1); // canvas row 0 is the far end (textures are flipped: v = 0 at the nucleus)
    const v = Math.pow(1 - along, 1.6) * Math.exp(-across * across * (3 + 10 * (1 - along)));
    const k = (y * 64 + x) * 4; img.data[k] = img.data[k + 1] = img.data[k + 2] = 255; img.data[k + 3] = Math.round(255 * Math.min(1, v));
  }
  g.putImageData(img, 0, 0);
  tailTex = new THREE.CanvasTexture(cv);
  return tailTex;
}
// returns a group whose +y axis is the anti-sunward direction; scale.y = tail length
export function buildCometFx(glowTex) {
  const g = new THREE.Group();
  const mk = (w, color, bend) => {
    const geo = new THREE.PlaneGeometry(1, 1, 1, 16); geo.translate(0, 0.5, 0);
    const p = geo.attributes.position;
    for (let k = 0; k < p.count; k++) { const y = p.getY(k); p.setX(k, p.getX(k) * w * (0.15 + y)); p.setZ(k, bend * y * y); }
    const m = new THREE.MeshBasicMaterial({ map: tailTexture(), color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const a = new THREE.Mesh(geo, m), b = new THREE.Mesh(geo, m); b.rotation.y = Math.PI / 2; // crossed planes → reads from any side
    const t = new THREE.Group(); t.add(a, b); return t;
  };
  const ion = mk(0.06, new THREE.Color(0.35, 0.65, 1.6), 0);
  const dust = mk(0.18, new THREE.Color(1.3, 1.1, 0.75), 0.18);
  const coma = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color(0.7, 0.95, 1.3), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
  g.add(ion, dust, coma);
  g.userData = { ion, dust, coma };
  return g;
}

// ---------------------------------------------------------------- belts as GPU particle clouds
function rayleigh(R, s) { return s * Math.sqrt(-2 * Math.log(1 - R() * 0.9999)); }
function rngSeed(seed) { let s = seed | 0; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const JUP_L0 = 34.396, JUP_DL = 0.0830853; // mean longitude of Jupiter (deg, deg/day)

// orbital elements of a belt's particles: el (a AU, e, i rad, size), an (node, peri, mean anomaly at J2000, 0), col (rgb)
export function beltData(kind, count) {
  const R = rngSeed(kind === 'main' ? 11 : kind === 'trojan' ? 23 : kind === 'oort' ? 53 : 37);
  const el = new Float32Array(count * 4), an = new Float32Array(count * 4), col = new Float32Array(count * 3);
  for (let k = 0; k < count; k++) {
    let a, e, inc, node = R() * 360, peri = R() * 360, M = R() * 360, c = [0.62, 0.56, 0.5], size = 0.6 + R() * 0.9;
    if (kind === 'main' && R() < 0.04) { // Hildas: 3:2 resonance with Jupiter (resonant angle 3 lambda_J - 2 lambda - varpi librates about 0), a triangle with corners at L3, L4, L5
      a = 3.970 + (R() - 0.5) * 0.04; e = 0.08 + R() * 0.22; inc = rayleigh(R, 8);
      const lam = R() * 360, varpi = 3 * JUP_L0 - 2 * lam + (R() - 0.5) * 40;
      peri = varpi - node; M = lam - varpi; c = [0.6, 0.5, 0.42];
    } else if (kind === 'main') {
      do { a = 2.1 + R() * 1.2; } while ([2.502, 2.825, 2.958, 3.279].some((g) => Math.abs(a - g) < 0.03) || (a > 3.0 && R() < 0.4));
      e = Math.min(0.3, rayleigh(R, 0.09)); inc = rayleigh(R, 7);
      const t = R(); c = a < 2.5 && t < 0.5 ? [0.75, 0.66, 0.55] : [0.5, 0.48, 0.46];
    } else if (kind === 'trojan') {
      a = 5.2 + (R() - 0.5) * 0.3; e = rayleigh(R, 0.06); inc = rayleigh(R, 12);
      const L = JUP_L0 + (R() < 0.6 ? 60 : -60) + (R() - 0.5) * 50; // L4 leads by 60°, L5 trails
      M = L - node - peri; c = [0.55, 0.42, 0.34];
    } else if (kind === 'oort') {
      // Oort cloud as one smooth cloud: number density ~ r^-3.5 (Duncan, Quinn & Tremaine 1987 / Dones et al. 2004),
      // i.e. a distributed as a^-1.5, from 1 500 AU outwards; no edge, the galactic tide thins it out past ~100 000 AU.
      // The inner (Hills) cloud is flattened toward the planets' plane and turns isotropic gradually with distance.
      const lo = 1500, hi = 2.0e5;
      do { const u = R(); a = 1 / Math.pow(1 / Math.sqrt(lo) - u * (1 / Math.sqrt(lo) - 1 / Math.sqrt(hi)), 2); }
      while (a > 6e4 && R() > Math.exp(-(a - 6e4) / 6e4)); // tidal stripping: soft fall-off, no wall
      e = Math.min(Math.sqrt(R()), 0.9, 1 - 60 / a); // thermal eccentricities, perihelia beyond the planets
      const iso = Math.min(1, Math.max(0, Math.log10(a / 3000) / Math.log10(25000 / 3000)));
      inc = R() < iso ? Math.acos(1 - 2 * R()) / DEG : rayleigh(R, 25);
      const blue = 0.62 + 0.08 * (1 - iso); c = [0.5 + 0.08 * (1 - iso), 0.56 + 0.06 * (1 - iso), blue + 0.02]; size = 0.45 + R() * 0.55;
    } else { // Kuiper belt + scattered disc
      const t = R();
      if (t < 0.25) { a = 39.4 + (R() - 0.5) * 0.4; e = 0.1 + R() * 0.2; inc = rayleigh(R, 10); c = [0.62, 0.55, 0.52]; } // plutinos (3:2 with Neptune)
      else if (t < 0.75) { a = 42 + R() * 6; const cold = R() < 0.6; e = rayleigh(R, cold ? 0.04 : 0.09); inc = rayleigh(R, cold ? 2 : 12); c = cold ? [0.75, 0.5, 0.4] : [0.6, 0.58, 0.58]; } // classical
      else { a = 50 + Math.pow(R(), 2) * 120; e = 0.3 + R() * 0.45; inc = rayleigh(R, 15); c = [0.5, 0.55, 0.62]; size *= 0.8; } // scattered disc
    }
    el[k * 4] = a; el[k * 4 + 1] = e; el[k * 4 + 2] = inc * DEG; el[k * 4 + 3] = size;
    an[k * 4] = node * DEG; an[k * 4 + 1] = peri * DEG; an[k * 4 + 2] = ((M % 360 + 360) % 360) * DEG; an[k * 4 + 3] = 0;
    col.set(c, k * 3);
  }
  return { el, an, col };
}

export function buildBelt(kind, count) {
  const { el, an, col } = beltData(kind, count);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geo.setAttribute('el', new THREE.BufferAttribute(el, 4));
  geo.setAttribute('an', new THREE.BufferAttribute(an, 4));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uDays: { value: 0 }, uScale: { value: AU }, uPx: { value: 1 }, uAlpha: { value: kind === 'kuiper' ? 2.0 : kind === 'oort' ? 1.2 : 0.75 } },
    vertexShader: /* glsl */`
      attribute vec4 el; attribute vec4 an; attribute vec3 color;
      uniform float uDays, uScale, uPx; varying vec3 vC; varying float vA;
      #include <common>
      #include <logdepthbuf_pars_vertex>
      void main() {
        float a = el.x, e = el.y, inc = el.z;
        float n = 0.01720209895 / (a * sqrt(a)); // rad/day
        float M = mod(an.z + n * uDays, 6.2831853);
        float E = M;
        for (int k = 0; k < 8; k++) E = E - (E - e * sin(E) - M) / (1.0 - e * cos(E));
        float x = a * (cos(E) - e), y = a * sqrt(1.0 - e * e) * sin(E);
        float cO = cos(an.x), sO = sin(an.x), ci = cos(inc), si = sin(inc), cw = cos(an.y), sw = sin(an.y);
        vec3 p = vec3((cO * cw - sO * sw * ci) * x + (-cO * sw - sO * cw * ci) * y,
                      (sO * cw + cO * sw * ci) * x + (-sO * sw + cO * cw * ci) * y,
                      (sw * si) * x + (cw * si) * y) * uScale;
        vec4 mv = modelViewMatrix * vec4(p.x, p.z, -p.y, 1.0);
        gl_Position = projectionMatrix * mv;
        float d = -mv.z / uScale; // distance in AU
        gl_PointSize = clamp(el.w * uPx * 4.0 / sqrt(max(d, 1.0)), 1.6 * uPx, 3.4 * uPx);
        vC = color; vA = clamp(2.5 / sqrt(max(d, 1.0)), 0.45, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */`
      uniform float uAlpha; varying vec3 vC; varying float vA;
      #include <logdepthbuf_pars_fragment>
      void main() {
        #include <logdepthbuf_fragment>
        vec2 q = gl_PointCoord - 0.5; float r = dot(q, q);
        if (r > 0.25) discard;
        gl_FragColor = vec4(vC * 0.9, uAlpha * vA * (1.0 - r * 3.2));
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  return pts;
}
