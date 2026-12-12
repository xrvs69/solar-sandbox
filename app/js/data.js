// Real physical data of Solar System bodies.
// Units: GM in km^3/s^2, radius in km, distances in km.
// Rotation: IAU WGCCRE pole (RA/Dec, deg, J2000 equatorial) and prime meridian W = W0 + Wd * days since J2000.

export const G = 6.6743e-20; // km^3 / (kg s^2)
export const AU = 149597870.7; // km
export const DAY = 86400;

const T = 'textures/';

export const BODIES = [
  { name: 'Słońce', id: 'sun', type: 'star', GM: 1.32712440018e11, radius: 695700,
    pole: [286.13, 63.87], W0: 84.176, Wd: 14.1844, texture: T + '2k_sun.jpg', hd: '8k_sun.jpg', color: '#ffcc66', emissive: true, luminosity: 1 },

  { name: 'Merkury', id: 'mercury', type: 'planet', GM: 22031.868, radius: 2439.7,
    pole: [281.0103, 61.4155], W0: 329.5988, Wd: 6.1385108, texture: T + 'surf/mercury_color.jpg', color: '#a8a39c', albedo: 0.088,
    terrain: { height: T + 'surf/mercury.dem', lo: -5.4000, hi: 60.1350, normal: T + 'surf/mercury_normal.jpg' },
    terrainSrc: { dem: T + 'surf/mercury.dem', aux: T + 'surf/mercury_aux.png', color: T + 'surf/mercury_color.jpg' } },
  { name: 'Wenus', id: 'venus', type: 'planet', GM: 324858.592, radius: 6051.8,
    pole: [272.76, 67.16], W0: 160.20, Wd: -1.4813688, texture: T + '8k_venus_magellan.jpg', color: '#e8c68a', albedo: 0.76,
    terrain: { height: T + 'surf/venus.dem', lo: -2.9000, hi: 62.6350, normal: T + 'surf/venus_normal.jpg' },
    terrainSrc: { dem: T + 'surf/venus.dem', aux: T + 'surf/venus_aux.png', color: T + 'surf/venus_color.jpg' },
    atmosphere: { height: 250, Hr: 15.9, Hm: 4, rayleigh: [9e-6, 7.5e-6, 3.6e-6], mie: 9e-6, g: 0.7, sun: 8, overcast: [0.75, 0.42, 0.14] } },
  { name: 'Ziemia', id: 'earth', type: 'planet', GM: 398600.435, radius: 6371.0,
    pole: [0, 90], W0: 190.147, Wd: 360.9856235, texture: T + '4k_earth_bmng.jpg', hd: '8k_earth_daymap.jpg', color: '#4f86f7', albedo: 0.306, ocean: true,
    terrain: { height: T + 'earth_height.png', lo: 0, hi: 9, normal: T + 'earth_normal.jpg' },
    night: T + '2k_earth_nightmap.jpg', hdNight: '8k_earth_nightmap.jpg', clouds: T + '2k_earth_clouds.jpg', hdClouds: '8k_earth_clouds.jpg',
    atmosphere: { height: 100, Hr: 8, Hm: 1.2, rayleigh: [5.8e-6, 13.5e-6, 33.1e-6], mie: 21e-6, g: 0.76, sun: 11 } },
  { name: 'Mars', id: 'mars', type: 'planet', GM: 42828.375, radius: 3389.5,
    pole: [317.269, 54.432], W0: 176.049, Wd: 350.89198226, texture: T + 'surf/mars_color.jpg', color: '#d0603a', albedo: 0.25,
    terrain: { height: T + 'surf/mars.dem', lo: -8.2000, hi: 57.3350, normal: T + 'surf/mars_normal.jpg' },
    terrainSrc: { dem: T + 'surf/mars.dem', aux: T + 'surf/mars_aux.png', color: T + 'surf/mars_color.jpg' },
    atmosphere: { height: 70, Hr: 11.1, Hm: 11, // thin CO2 (weak Rayleigh) carrying dust: optical depth ~0.6, absorbs blue
      rayleigh: [1e-7, 2.3e-7, 5.5e-7], mie: [5.3e-5, 4.9e-5, 4.25e-5], mieExt: 5.45e-5, g: [0.22, 0.28, 0.36], gp: 0.93, kp: [0.03, 0.06, 0.13],
      ms: [0.07, 0.045, 0.022], sun: 5.5 } },
  { name: 'Jowisz', id: 'jupiter', type: 'planet', GM: 126686531.9, radius: 69911,
    pole: [268.057, 64.495], W0: 284.95, Wd: 870.536, texture: T + '2k_jupiter.jpg', hd: '8k_jupiter.jpg', color: '#d9b38c', albedo: 0.503 },
  { name: 'Saturn', id: 'saturn', type: 'planet', GM: 37931206.2, radius: 58232,
    pole: [40.589, 83.537], W0: 38.90, Wd: 810.7939024, texture: T + '2k_saturn.jpg', hd: '8k_saturn.jpg', color: '#e3cf9a', albedo: 0.342,
    rings: { inner: 74500, outer: 140220, texture: T + '2k_saturn_ring_alpha.png', hd: '8k_saturn_ring_alpha.png' } },
  { name: 'Uran', id: 'uranus', type: 'planet', GM: 5793951.3, radius: 25362,
    pole: [257.311, -15.175], W0: 203.81, Wd: -501.1600928, texture: T + '2k_uranus.jpg', color: '#9fe3e8', albedo: 0.30 },
  { name: 'Neptun', id: 'neptune', type: 'planet', GM: 6835099.97, radius: 24622,
    pole: [299.36, 43.46], W0: 249.978, Wd: 541.1397757, texture: T + '2k_neptune.jpg', color: '#4a6ff0', albedo: 0.29 },
  { name: 'Pluton', id: 'pluto', type: 'dwarf', GM: 869.6, radius: 1188.3,
    pole: [132.993, -6.163], W0: 302.695, Wd: 56.3625225, color: '#c9a98a', texture: T + 'pluto.jpg', albedo: 0.72 },

  // Moons from accurate ephemerides
  { name: 'Księżyc', id: 'moon', type: 'moon', parent: 'earth', GM: 4902.800, radius: 1737.4,
    locked: true, texture: T + 'surf/moon_color.jpg', color: '#cfcfcf', albedo: 0.11,
    terrain: { height: T + 'surf/moon.dem', lo: -9.2, hi: -9.2 + 65.535, normal: T + 'surf/moon_normal.jpg' },
    terrainSrc: { dem: T + 'surf/moon.dem', aux: T + 'surf/moon_aux.png', color: T + 'surf/moon_color.jpg' } },
  { name: 'Io', id: 'io', type: 'moon', parent: 'jupiter', GM: 5959.916, radius: 1821.6, locked: true, texture: T + 'io.jpg', bump: true, color: '#e8d25a',
    procedural: { base: '#d9c24a', light: '#f3ec9c', dark: '#8a4a1a', craters: 0, spots: 1.0 } },
  { name: 'Europa', id: 'europa', type: 'moon', parent: 'jupiter', GM: 3202.739, radius: 1560.8, locked: true, texture: T + 'europa.jpg', bump: true, color: '#d8cbb0',
    procedural: { base: '#cfc2a8', light: '#f2ece0', dark: '#8a5a3a', craters: 0.05, lines: 1.0 } },
  { name: 'Ganimedes', id: 'ganymede', type: 'moon', parent: 'jupiter', GM: 9887.834, radius: 2634.1, locked: true, texture: T + 'ganymede.jpg', bump: true, color: '#a89d8f',
    procedural: { base: '#8f8476', light: '#cfc6b8', dark: '#4e463e', craters: 0.6 } },
  { name: 'Kallisto', id: 'callisto', type: 'moon', parent: 'jupiter', GM: 7179.289, radius: 2410.3, locked: true, texture: T + 'callisto.jpg', bump: true, color: '#6f665c',
    procedural: { base: '#5a5148', light: '#bdb3a6', dark: '#2e2924', craters: 1.0 } },
];

// Moons initialised from mean orbital elements (relative to the parent's equatorial plane).
// a [km], e, i [deg], node, peri, M0 [deg] (approximate phases).
const MOON_MAPS = ['mimas', 'enceladus', 'tethys', 'dione', 'rhea', 'titan', 'iapetus', 'triton', 'charon'];
const K = (name, id, parent, GM, radius, a, e, i, color, proc, extra = {}) =>
  ({ name, id, type: 'moon', parent, GM, radius, locked: true, color, procedural: proc, bump: true,
     texture: MOON_MAPS.includes(id) ? T + id + '.jpg' : undefined, albedo: extra.albedo ?? 0.3,
     elements: { a, e, i, node: extra.node ?? hashAngle(id, 1), peri: extra.peri ?? hashAngle(id, 2), M0: extra.M0 ?? hashAngle(id, 3) } });

function hashAngle(s, k) {
  let h = 2166136261 ^ k;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return ((h >>> 0) % 36000) / 100;
}

const grey = (b, l, d, c = 0.8) => ({ base: b, light: l, dark: d, craters: c });

BODIES.push(
  K('Fobos', 'phobos', 'mars', 0.0007087, 11.1, 9376, 0.0151, 1.08, '#8a7f74', grey('#6e655c', '#9c9185', '#3d3630', 1.0)),
  K('Dejmos', 'deimos', 'mars', 0.0000962, 6.2, 23463, 0.00033, 1.79, '#9a8f80', grey('#7c7165', '#ab9f90', '#4a423a', 0.7)),

  K('Mimas', 'mimas', 'saturn', 2.503, 198.2, 185539, 0.0196, 1.57, '#bdbdbd', grey('#a9a9a9', '#dcdcdc', '#5c5c5c', 1.0)),
  K('Enceladus', 'enceladus', 'saturn', 7.211, 252.1, 238042, 0.0047, 0.009, '#f4f7fb', grey('#e9eef3', '#ffffff', '#a7b4c2', 0.3)),
  K('Tetyda', 'tethys', 'saturn', 41.21, 531.1, 294672, 0.0001, 1.09, '#dcdcdc', grey('#cfcfcf', '#f0f0f0', '#8a8a8a', 0.8)),
  K('Dione', 'dione', 'saturn', 73.11, 561.4, 377415, 0.0022, 0.03, '#cfcac4', grey('#bdb8b2', '#ecebe8', '#76726d', 0.8)),
  K('Rea', 'rhea', 'saturn', 153.94, 763.8, 527068, 0.0010, 0.35, '#c8c4bf', grey('#b3afaa', '#e4e1dd', '#6f6b67', 0.9)),
  Object.assign(K('Tytan', 'titan', 'saturn', 8978.14, 2574.7, 1221865, 0.0288, 0.31, '#d9a24a',
    { base: '#c98d3c', light: '#e8b866', dark: '#8a5a24', craters: 0, haze: true }),
    { atmosphere: { height: 600, Hr: 40, Hm: 20, rayleigh: [2.2e-6, 1.6e-6, 0.7e-6], mie: 2.5e-6, g: 0.6, sun: 12 } }),
  K('Japet', 'iapetus', 'saturn', 120.5, 734.5, 3560854, 0.0283, 15.47, '#9b8c78',
    { base: '#8a7c6a', light: '#e6e0d4', dark: '#2a2118', craters: 0.6, twoTone: true }),

  K('Miranda', 'miranda', 'uranus', 4.3, 235.8, 129858, 0.0013, 4.34, '#b8b8b8', grey('#a4a4a4', '#d0d0d0', '#5a5a5a', 0.5)),
  K('Ariel', 'ariel', 'uranus', 83.5, 578.9, 190930, 0.0012, 0.04, '#c4c0bb', grey('#aeaaa5', '#dedad5', '#66625e', 0.6)),
  K('Umbriel', 'umbriel', 'uranus', 85.1, 584.7, 265982, 0.0039, 0.13, '#7a7774', grey('#64615e', '#99958f', '#36332f', 0.8)),
  K('Tytania', 'titania', 'uranus', 226.9, 788.9, 436282, 0.0011, 0.08, '#b4aba3', grey('#9c948c', '#d1c9c0', '#575049', 0.8)),
  K('Oberon', 'oberon', 'uranus', 205.3, 761.4, 583449, 0.0014, 0.07, '#a39890', grey('#8c827a', '#c3b9b0', '#4c443d', 0.9)),

  K('Tryton', 'triton', 'neptune', 1428.5, 1353.4, 354759, 0.000016, 156.865, '#d8c7c2',
    { base: '#cdb9b2', light: '#f2e6e0', dark: '#8f7470', craters: 0.1, spots: 0.4 }),

  K('Charon', 'charon', 'pluto', 105.88, 606.0, 19596, 0.0002, 0.0, '#9d958e', grey('#8c847d', '#bdb5ad', '#4d4540', 0.6)),
);

export const PRESETS = [
  { id: 'comet', name: 'Kometa (r = 5 km)', GM: G * 2.2e14, radius: 5, color: '#cfe6ff', icon: '☄' },
  { id: 'rock', name: 'Asteroida (r = 50 km)', GM: G * 1.4e18, radius: 50, color: '#9a8f86', icon: '•' },
  { id: 'ceres', name: 'Planeta karłowata (Ceres)', GM: 62.6284, radius: 469.7, color: '#a49d94', texture: T + 'ceres.jpg', icon: '◍' },
  { id: 'moon', name: 'Księżyc (kopia)', GM: 4902.8, radius: 1737.4, color: '#cfcfcf', from: 'moon' },
  { id: 'mars', name: 'Mars (kopia z rzeźbą terenu)', GM: 42828.4, radius: 3389.5, color: '#d0603a', from: 'mars' },
  { id: 'earth', name: 'Ziemia (kopia z atmosferą)', GM: 398600.4, radius: 6371, color: '#4f86f7', from: 'earth' },
  { id: 'venus', name: 'Wenus (kopia)', GM: 324858.6, radius: 6051.8, color: '#e8c68a', from: 'venus' },
  { id: 'jupiter', name: 'Jowisz (kopia)', GM: 126686531.9, radius: 69911, color: '#d9b38c', from: 'jupiter' },
  { id: 'saturn', name: 'Saturn z pierścieniami', GM: 37931206.2, radius: 58232, color: '#e3cf9a', from: 'saturn' },
  { id: 'neptune', name: 'Neptun (kopia)', GM: 6835099.97, radius: 24622, color: '#4a6ff0', from: 'neptune' },
  { id: 'star', name: 'Gwiazda (masa Słońca)', GM: 1.32712440018e11, radius: 695700, color: '#ffd27a', star: true, icon: '✹' },
  { id: 'reddwarf', name: 'Czerwony karzeł (0,2 M☉)', GM: 2.654e10, radius: 150000, color: '#ff8a5a', star: true, icon: '✶' },
  { id: 'bh', name: 'Czarna dziura (10 M☉)', GM: 1.32712440018e12, radius: 29.5, color: '#ff9a40', blackHole: true, icon: '◎' },
  { id: 'neutron', name: 'Gwiazda neutronowa (1,4 M☉, r = 11 km)', GM: 1.858e11, radius: 11, color: '#bcd6ff', star: true, teff: 600000 },
  { id: 'bhsgr', name: 'Supermasywna czarna dziura (Sgr A*, 4,3 mln M☉)', GM: 5.7066e17, radius: 1.27e7, color: '#ff9a40', blackHole: true },
  { id: 'bhton', name: 'Ultramasywna czarna dziura (TON 618, 66 mld M☉)', GM: 8.759e21, radius: 1.949e11, color: '#ff9a40', blackHole: true },
  { id: 'bhsmall', name: 'Czarna dziura (masa Ziemi)', GM: 398600.4, radius: 8.87e-6, color: '#ff9a40', blackHole: true, icon: '◦' },
];

export const C_LIGHT = 299792.458;
export const schwarzschild = (GM) => 2 * GM / (C_LIGHT * C_LIGHT);
export const SUN_GM = 1.32712440018e11;
export const L_SUN = 3.828e26; // W
// HD texture files from solarsystemscope.com (CC BY 4.0), downloaded on demand in the desktop app
export const HD_FILES = ['8k_sun.jpg', '8k_earth_daymap.jpg', '8k_earth_nightmap.jpg', '8k_earth_clouds.jpg',
  '8k_jupiter.jpg', '8k_saturn.jpg', '8k_saturn_ring_alpha.png', '8k_stars_milky_way.jpg'];
