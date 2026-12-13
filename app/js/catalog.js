// Catalogue of well-known stars, exoplanets and black holes.
// Values are rounded literature values (NASA Exoplanet Archive, SIMBAD and others). Where a planet's
// mass or radius has not been measured, it is estimated from the other value and marked est: true.
import { AU } from './data.js';
import { NEAR16 } from './near16.js';
import { NEAR16_PLANETS } from './near16-planets.js';

export const M_SUN_GM = 1.32712440018e11; // km^3/s^2
export const M_EARTH_GM = 398600.4;
const R_SUN = 695700, R_EARTH = 6371;

// ----------------------------------------------------------------- stars
// [id, name, mass M☉, radius R☉, Teff K, distance ly, kind, note]
const STARS = [
  ['proxima', 'Proxima Centauri', 0.122, 0.154, 3042, 4.24, 'karzeł M', 'najbliższa Słońcu gwiazda'],
  ['alphacena', 'Alfa Centauri A', 1.079, 1.22, 5790, 4.37, 'karzeł G', 'bliźniak Słońca w najbliższym układzie'],
  ['alphacenb', 'Alfa Centauri B', 0.909, 0.86, 5260, 4.37, 'karzeł K', ''],
  ['barnard', 'Gwiazda Barnarda', 0.162, 0.187, 3195, 5.96, 'karzeł M', 'najszybciej przesuwająca się po niebie'],
  ['wolf359', 'Wolf 359', 0.11, 0.16, 2800, 7.9, 'karzeł M', ''],
  ['lalande', 'Lalande 21185', 0.39, 0.39, 3550, 8.3, 'karzeł M', ''],
  ['siriusa', 'Syriusz A', 2.06, 1.71, 9940, 8.6, 'gwiazda A', 'najjaśniejsza gwiazda nocnego nieba'],
  ['siriusb', 'Syriusz B', 1.02, 0.0084, 25000, 8.6, 'biały karzeł', 'masa Słońca w rozmiarze Ziemi'],
  ['luyten726a', 'Luyten 726-8 A (BL Ceti)', 0.102, 0.14, 2670, 8.8, 'karzeł M', 'gwiazda rozbłyskowa'],
  ['luyten726b', 'Luyten 726-8 B (UV Ceti)', 0.100, 0.14, 2650, 8.8, 'karzeł M', 'pierwowzór gwiazd rozbłyskowych'],
  ['ross154', 'Ross 154', 0.177, 0.20, 3240, 9.7, 'karzeł M', ''],
  ['ross248', 'Ross 248', 0.136, 0.16, 2800, 10.3, 'karzeł M', 'za ok. 36 000 lat będzie najbliższą gwiazdą'],
  ['lac9352', 'Lacaille 9352', 0.479, 0.47, 3670, 10.7, 'karzeł M', ''],
  ['cyg61a', '61 Cygni A', 0.70, 0.665, 4526, 11.4, 'karzeł K', 'pierwsza gwiazda o zmierzonej odległości (1838)'],
  ['cyg61b', '61 Cygni B', 0.63, 0.595, 4077, 11.4, 'karzeł K', ''],
  ['procyonb', 'Procjon B', 0.602, 0.012, 7740, 11.5, 'biały karzeł', ''],
  ['luytens', 'Gwiazda Luytena', 0.26, 0.31, 3150, 12.4, 'karzeł M', ''],
  ['kapteyn', 'Gwiazda Kapteyna', 0.27, 0.29, 3570, 12.8, 'podkarzeł M', 'gwiazda halo Galaktyki, pędzi 245 km/s'],
  ['epseri', 'Epsilon Eridani', 0.82, 0.74, 5080, 10.5, 'karzeł K', ''],
  ['ross128', 'Ross 128', 0.17, 0.20, 3192, 11.0, 'karzeł M', ''],
  ['procyon', 'Procjon A', 1.50, 2.05, 6530, 11.5, 'gwiazda F', ''],
  ['tauceti', 'Tau Ceti', 0.78, 0.79, 5340, 11.9, 'karzeł G', ''],
  ['epsind', 'Epsilon Indi A', 0.76, 0.73, 4630, 11.9, 'karzeł K', ''],
  ['teegarden', 'Gwiazda Teegardena', 0.097, 0.107, 2904, 12.5, 'karzeł M', ''],
  ['wolf1061', 'Wolf 1061', 0.29, 0.31, 3342, 14.0, 'karzeł M', ''],
  ['gj876', 'Gliese 876', 0.37, 0.38, 3470, 15.2, 'karzeł M', ''],
  ['altair', 'Altair', 1.86, 1.63, 7700, 16.7, 'gwiazda A', 'wiruje raz na 9 godzin'],
  ['gl581', 'Gliese 581', 0.31, 0.30, 3480, 20.5, 'karzeł M', ''],
  ['gl667c', 'Gliese 667 C', 0.33, 0.34, 3350, 23.6, 'karzeł M', ''],
  ['vega', 'Wega', 2.14, 2.36, 9600, 25, 'gwiazda A', ''],
  ['fomalhaut', 'Fomalhaut', 1.92, 1.84, 8590, 25, 'gwiazda A', ''],
  ['gj357', 'Gliese 357', 0.34, 0.34, 3505, 31, 'karzeł M', ''],
  ['gj436', 'Gliese 436', 0.45, 0.42, 3480, 31.9, 'karzeł M', ''],
  ['pollux', 'Polluks', 1.91, 9.06, 4590, 33.8, 'olbrzym K', ''],
  ['arcturus', 'Arktur', 1.08, 25.4, 4290, 36.7, 'olbrzym K', ''],
  ['trappist1', 'TRAPPIST-1', 0.0898, 0.119, 2566, 40.7, 'karzeł M', 'siedem skalistych planet'],
  ['cnc55', '55 Cancri A', 0.91, 0.94, 5200, 41, 'karzeł K', ''],
  ['capella', 'Kapella Aa', 2.57, 12.2, 4970, 42.9, 'olbrzym G', ''],
  ['lhs1140', 'LHS 1140', 0.18, 0.21, 3096, 48.8, 'karzeł M', ''],
  ['gj1214', 'Gliese 1214', 0.18, 0.22, 3250, 48, 'karzeł M', ''],
  ['peg51', '51 Pegasi', 1.11, 1.15, 5768, 50.6, 'karzeł G', 'pierwsza egzoplaneta przy gwieździe podobnej do Słońca'],
  ['betapic', 'Beta Pictoris', 1.75, 1.5, 8050, 63, 'gwiazda A', ''],
  ['hd189733', 'HD 189733', 0.81, 0.76, 5050, 64.5, 'karzeł K', ''],
  ['aldebaran', 'Aldebaran', 1.16, 44.2, 3900, 65, 'olbrzym K', ''],
  ['regulus', 'Regulus', 3.8, 3.1, 12460, 79, 'gwiazda B', ''],
  ['toi700', 'TOI-700', 0.42, 0.42, 3480, 101, 'karzeł M', ''],
  ['k218', 'K2-18', 0.50, 0.44, 3457, 124, 'karzeł M', ''],
  ['hr8799', 'HR 8799', 1.47, 1.34, 7430, 133, 'gwiazda A', 'cztery sfotografowane olbrzymy'],
  ['achernar', 'Achernar', 6.7, 7.3, 15000, 139, 'gwiazda B', 'najbardziej spłaszczona znana gwiazda'],
  ['hd209458', 'HD 209458', 1.15, 1.2, 6070, 157, 'karzeł G', ''],
  ['hd80606', 'HD 80606', 1.05, 0.98, 5570, 217, 'karzeł G', ''],
  ['mira', 'Mira', 1.2, 332, 3000, 300, 'czerwony olbrzym', 'gwiazda zmienna'],
  ['kepler1649', 'Kepler-1649', 0.2, 0.23, 3240, 301, 'karzeł M', ''],
  ['canopus', 'Kanopus', 8, 71, 7400, 310, 'nadolbrzym F', ''],
  ['polaris', 'Gwiazda Polarna', 5.4, 37.5, 6015, 433, 'nadolbrzym F', ''],
  ['corot7', 'CoRoT-7', 0.91, 0.82, 5250, 489, 'karzeł K', ''],
  ['antares', 'Antares', 12, 680, 3570, 550, 'czerwony nadolbrzym', ''],
  ['betelgeuse', 'Betelgeza', 16.5, 764, 3600, 550, 'czerwony nadolbrzym', 'kandydatka na supernową'],
  ['kepler186', 'Kepler-186', 0.54, 0.52, 3788, 579, 'karzeł M', ''],
  ['kepler10', 'Kepler-10', 0.91, 1.07, 5708, 608, 'karzeł G', ''],
  ['kepler22', 'Kepler-22', 0.97, 0.98, 5518, 640, 'karzeł G', ''],
  ['kelt9', 'KELT-9', 2.5, 2.36, 10170, 670, 'gwiazda B/A', ''],
  ['rigel', 'Rigel', 21, 78.9, 12100, 860, 'błękitny nadolbrzym', ''],
  ['kepler62', 'Kepler-62', 0.69, 0.64, 4925, 990, 'karzeł K', ''],
  ['kepler442', 'Kepler-442', 0.61, 0.60, 4400, 1200, 'karzeł K', ''],
  ['wasp12', 'WASP-12', 1.43, 1.66, 6300, 1400, 'karzeł F', ''],
  ['kepler452', 'Kepler-452', 1.04, 1.11, 5757, 1800, 'karzeł G', '„starsza kuzynka” Słońca'],
  ['psr1257', 'PSR B1257+12', 1.4, 1.44e-5, 28000, 2300, 'pulsar', 'pierwsze odkryte egzoplanety (1992)'],
  ['deneb', 'Deneb', 19, 203, 8525, 2600, 'nadolbrzym A', ''],
  ['kepler90', 'Kepler-90', 1.2, 1.2, 6080, 2840, 'karzeł F', 'osiem planet jak Układ Słoneczny'],
  ['vycma', 'VY Canis Majoris', 17, 1420, 3490, 3900, 'czerwony hiperolbrzym', 'jedna z największych znanych gwiazd'],
  ['etacar', 'Eta Carinae A', 100, 240, 9400, 7500, 'hiperolbrzym LBV', ''],
  ['uyscuti', 'UY Scuti', 7, 909, 3365, 5900, 'czerwony nadolbrzym', ''],
  ['r136a1', 'R136a1', 196, 39.2, 46000, 163000, 'gwiazda Wolfa-Rayeta', 'najmasywniejsza znana gwiazda'],
  ['st218', 'Stephenson 2-18', 20, 2150, 3200, 18900, 'czerwony nadolbrzym', 'długo uważana za największą znaną gwiazdę; nowsze analizy wskazują, że jej rozmiar był zawyżony'],
  ['wohg64', 'WOH G64', 25, 1540, 3400, 160000, 'czerwony nadolbrzym', 'Wielki Obłok Magellana; być może największa znana gwiazda'],
  ['rsgc1f01', 'RSGC1-F01', 25, 1530, 3450, 21500, 'czerwony nadolbrzym', 'największa znana gwiazda Drogi Mlecznej (szacunek)'],
  ['vxsgr', 'VX Sagittarii', 12, 1500, 3300, 5100, 'czerwony hiperolbrzym', 'pulsuje, w 2019 r. promień ~1800 R☉'],
  ['ahsco', 'AH Scorpii', 15, 1411, 3680, 7400, 'czerwony nadolbrzym', ''],
  ['sper', 'S Persei', 20, 1364, 3500, 7900, 'czerwony nadolbrzym', ''],
  ['pzcas', 'PZ Cassiopeiae', 25, 1300, 3600, 9200, 'czerwony hiperolbrzym', ''],
  ['mucep', 'Mi Cephei (Gwiazda Granatowa)', 19, 762, 3750, 3000, 'czerwony nadolbrzym', 'widoczna gołym okiem'],
  ['mk34', 'Melnick 34', 147, 19.3, 53000, 163000, 'gwiazda Wolfa-Rayeta', 'najmasywniejszy znany układ podwójny'],
  ['pistol', 'Gwiazda Pistolet', 27.5, 306, 11800, 26000, 'hiperolbrzym LBV', 'jedna z najjaśniejszych gwiazd Galaktyki'],
];

// ----------------------------------------------------------------- exoplanets
// [host id, name, mass M⊕ (null = estimate from radius), radius R⊕ (null = estimate), a AU, e, kind]
// kinds: rock, lava, ocean, ice, neptune, gas, hotjup
const PLANETS = [
  ['proxima', 'Proxima Centauri b', 1.07, null, 0.04857, 0.02, 'rock'],
  ['proxima', 'Proxima Centauri d', 0.26, null, 0.02886, 0.04, 'rock'],
  ['barnard', 'Barnard b', 0.30, null, 0.0229, 0.03, 'lava'],
  ['barnard', 'Barnard c', 0.34, null, 0.0274, 0.08, 'lava'],
  ['barnard', 'Barnard d', 0.26, null, 0.0188, 0.04, 'lava'],
  ['barnard', 'Barnard e', 0.19, null, 0.0381, 0.04, 'lava'],
  ['lalande', 'Lalande 21185 b', 2.69, null, 0.0788, 0.0, 'lava'],
  ['lalande', 'Lalande 21185 c', 14.1, null, 2.94, 0.1, 'neptune'],
  ['lac9352', 'Gliese 887 b', 4.2, null, 0.068, 0.09, 'lava'],
  ['lac9352', 'Gliese 887 c', 7.6, null, 0.120, 0.08, 'rock'],
  ['luytens', 'Gwiazda Luytena c', 1.18, null, 0.0365, 0.17, 'lava'],
  ['luytens', 'Gwiazda Luytena b', 2.89, null, 0.0911, 0.10, 'ocean'],
  ['tauceti', 'Tau Ceti g', 1.75, null, 0.133, 0.06, 'lava'],
  ['tauceti', 'Tau Ceti h', 1.83, null, 0.243, 0.23, 'rock'],
  ['tauceti', 'Tau Ceti e', 3.93, null, 0.538, 0.18, 'rock'],
  ['tauceti', 'Tau Ceti f', 3.93, null, 1.334, 0.16, 'ice'],
  ['trappist1', 'TRAPPIST-1 b', 1.374, 1.116, 0.01154, 0.006, 'lava'],
  ['trappist1', 'TRAPPIST-1 c', 1.308, 1.097, 0.0158, 0.007, 'rock'],
  ['trappist1', 'TRAPPIST-1 d', 0.388, 0.788, 0.0223, 0.008, 'ocean'],
  ['trappist1', 'TRAPPIST-1 e', 0.692, 0.920, 0.0293, 0.005, 'ocean'],
  ['trappist1', 'TRAPPIST-1 f', 1.039, 1.045, 0.0385, 0.01, 'ice'],
  ['trappist1', 'TRAPPIST-1 g', 1.321, 1.129, 0.0469, 0.002, 'ice'],
  ['trappist1', 'TRAPPIST-1 h', 0.326, 0.755, 0.0619, 0.006, 'ice'],
  ['kepler186', 'Kepler-186 b', null, 1.07, 0.0378, 0, 'lava'],
  ['kepler186', 'Kepler-186 c', null, 1.25, 0.0574, 0, 'rock'],
  ['kepler186', 'Kepler-186 d', null, 1.40, 0.0861, 0, 'rock'],
  ['kepler186', 'Kepler-186 e', null, 1.27, 0.122, 0, 'rock'],
  ['kepler186', 'Kepler-186 f', null, 1.17, 0.432, 0.04, 'ocean'],
  ['kepler452', 'Kepler-452 b', null, 1.63, 1.046, 0.03, 'ocean'],
  ['kepler22', 'Kepler-22 b', 9.1, 2.1, 0.849, 0.0, 'ocean'],
  ['kepler90', 'Kepler-90 b', null, 1.31, 0.074, 0, 'lava'],
  ['kepler90', 'Kepler-90 c', null, 1.18, 0.089, 0, 'lava'],
  ['kepler90', 'Kepler-90 i', null, 1.32, 0.107, 0, 'rock'],
  ['kepler90', 'Kepler-90 d', null, 2.88, 0.32, 0, 'neptune'],
  ['kepler90', 'Kepler-90 e', null, 2.67, 0.42, 0, 'neptune'],
  ['kepler90', 'Kepler-90 f', null, 2.89, 0.48, 0, 'neptune'],
  ['kepler90', 'Kepler-90 g', 15, 8.13, 0.71, 0.05, 'gas'],
  ['kepler90', 'Kepler-90 h', 203, 11.32, 1.01, 0.01, 'gas'],
  ['peg51', '51 Pegasi b (Dimidium)', 146, 13, 0.0527, 0.01, 'hotjup'],
  ['hd209458', 'HD 209458 b (Ozyrys)', 219, 15.5, 0.0475, 0.01, 'hotjup'],
  ['toi700', 'TOI-700 b', null, 1.04, 0.0637, 0.03, 'rock'],
  ['toi700', 'TOI-700 c', null, 2.65, 0.0925, 0.03, 'neptune'],
  ['toi700', 'TOI-700 e', null, 0.95, 0.134, 0.03, 'ocean'],
  ['toi700', 'TOI-700 d', null, 1.07, 0.163, 0.03, 'ocean'],
  ['lhs1140', 'LHS 1140 c', 1.91, 1.27, 0.0270, 0.05, 'rock'],
  ['lhs1140', 'LHS 1140 b', 5.6, 1.73, 0.0946, 0.05, 'ocean'],
  ['gl581', 'Gliese 581 e', 1.66, null, 0.028, 0.03, 'lava'],
  ['gl581', 'Gliese 581 b', 15.8, null, 0.041, 0.02, 'neptune'],
  ['gl581', 'Gliese 581 c', 5.5, null, 0.073, 0.03, 'rock'],
  ['gl667c', 'Gliese 667 C b', 5.6, null, 0.05, 0.13, 'rock'],
  ['gl667c', 'Gliese 667 C c', 3.8, null, 0.125, 0.02, 'ocean'],
  ['ross128', 'Ross 128 b', 1.40, null, 0.0496, 0.04, 'rock'],
  ['teegarden', 'Teegarden b', 1.05, null, 0.0259, 0.03, 'ocean'],
  ['teegarden', 'Teegarden c', 1.11, null, 0.0455, 0.04, 'ice'],
  ['cnc55', '55 Cancri e (Janssen)', 7.99, 1.88, 0.01544, 0.05, 'lava'],
  ['cnc55', '55 Cancri b', 264, null, 0.115, 0.0, 'gas'],
  ['cnc55', '55 Cancri c', 54, null, 0.24, 0.03, 'gas'],
  ['cnc55', '55 Cancri f', 47, null, 0.78, 0.08, 'gas'],
  ['cnc55', '55 Cancri d', 1210, null, 5.74, 0.13, 'gas'],
  ['hr8799', 'HR 8799 e', 3180, 13.4, 16.4, 0.15, 'gas'],
  ['hr8799', 'HR 8799 d', 3180, 13.4, 27, 0.11, 'gas'],
  ['hr8799', 'HR 8799 c', 2540, 13.4, 43, 0.05, 'gas'],
  ['hr8799', 'HR 8799 b', 2225, 13.4, 68, 0.02, 'gas'],
  ['betapic', 'Beta Pictoris c', 2830, 13, 2.7, 0.24, 'gas'],
  ['betapic', 'Beta Pictoris b', 3780, 16.5, 10.3, 0.1, 'gas'],
  ['wasp12', 'WASP-12 b', 467, 21.3, 0.0234, 0.0, 'hotjup'],
  ['kelt9', 'KELT-9 b', 915, 21.2, 0.0346, 0.0, 'hotjup'],
  ['kepler62', 'Kepler-62 b', null, 1.31, 0.0553, 0, 'lava'],
  ['kepler62', 'Kepler-62 c', null, 0.54, 0.0929, 0, 'lava'],
  ['kepler62', 'Kepler-62 d', null, 1.95, 0.12, 0, 'rock'],
  ['kepler62', 'Kepler-62 e', null, 1.61, 0.427, 0.13, 'ocean'],
  ['kepler62', 'Kepler-62 f', null, 1.41, 0.718, 0.09, 'ice'],
  ['kepler442', 'Kepler-442 b', null, 1.34, 0.409, 0.04, 'ocean'],
  ['k218', 'K2-18 b', 8.63, 2.61, 0.1429, 0.09, 'ocean'],
  ['gj1214', 'GJ 1214 b', 8.17, 2.74, 0.0149, 0.0, 'neptune'],
  ['gj436', 'GJ 436 b', 22.1, 4.17, 0.0291, 0.15, 'neptune'],
  ['hd189733', 'HD 189733 b', 359, 12.7, 0.031, 0.0, 'hotjup'],
  ['epseri', 'Epsilon Eridani b', 248, null, 3.5, 0.07, 'gas'],
  ['epsind', 'Epsilon Indi Ab', 2000, null, 11.6, 0.26, 'gas'],
  ['psr1257', 'PSR B1257+12 b (Draugr)', 0.02, null, 0.19, 0.0, 'rock'],
  ['psr1257', 'PSR B1257+12 c (Poltergeist)', 4.3, null, 0.36, 0.02, 'rock'],
  ['psr1257', 'PSR B1257+12 d (Fobetor)', 3.9, null, 0.46, 0.03, 'rock'],
  ['kepler10', 'Kepler-10 b', 3.26, 1.47, 0.01685, 0.0, 'lava'],
  ['kepler1649', 'Kepler-1649 c', null, 1.06, 0.0649, 0, 'rock'],
  ['corot7', 'CoRoT-7 b', 5.74, 1.58, 0.0172, 0.0, 'lava'],
  ['gj357', 'Gliese 357 d', 6.1, null, 0.204, 0.03, 'ocean'],
  ['wolf1061', 'Wolf 1061 c', 3.41, null, 0.089, 0.11, 'rock'],
  ['gj876', 'Gliese 876 d', 6.8, null, 0.0208, 0.08, 'lava'],
  ['gj876', 'Gliese 876 c', 227, null, 0.13, 0.26, 'gas'],
  ['gj876', 'Gliese 876 b', 723, null, 0.208, 0.03, 'gas'],
  ['gj876', 'Gliese 876 e', 14.6, null, 0.334, 0.06, 'neptune'],
  ['hd80606', 'HD 80606 b', 1300, 12.0, 0.449, 0.93, 'gas'],
];

// ----------------------------------------------------------------- black holes and compact objects
// [id, name, mass M☉, note]
const HOLES = [
  ['v404', 'V404 Cygni', 9, 'czarna dziura w układzie podwójnym'],
  ['cygx1', 'Cygnus X-1', 21.2, 'pierwsza potwierdzona czarna dziura'],
  ['gaiabh3', 'Gaia BH3', 33, 'najmasywniejsza gwiazdowa czarna dziura w Drodze Mlecznej'],
  ['sgra', 'Sagittarius A*', 4.3e6, 'centrum Drogi Mlecznej'],
  ['m87', 'M87*', 6.5e9, 'pierwsze zdjęcie czarnej dziury (EHT 2019)'],
  ['ton618', 'TON 618', 6.6e10, 'jedna z najmasywniejszych znanych'],
  ['phoenixa', 'Phoenix A', 1e11, 'szacunek, jedna z największych znanych'],
  ['holm15a', 'Holm 15A*', 4e10, 'centrum gromady Abell 85, zmierzona z ruchu gwiazd'],
  ['s50014', 'S5 0014+81', 4e10, 'jeden z najjaśniejszych kwazarów'],
  ['ic1101', 'IC 1101*', 4e10, 'masa niepewna, szacunek'],
  ['ngc4889', 'NGC 4889*', 2.1e10, 'centrum Gromady w Warkoczu'],
  ['m104', 'Sombrero (M104*)', 1e9, 'w centrum Galaktyki Sombrero'],
  ['cena', 'Centaurus A*', 5.5e7, 'źródło dżetów radiogalaktyki Centaurus A'],
  ['j0313', 'J0313−1806', 1.6e9, 'najdalszy znany kwazar z widmem (z = 7,64)'],
  ['gnz11', 'GN-z11*', 1.6e6, 'aktywna czarna dziura w jednej z najdalszych galaktyk'],
];

// ----------------------------------------------------------------- exotic objects
// [id, name, mass M☉, radius km, Teff K (0 = black hole), fx, kind, note, distance ly]
const EXOTIC = [
  ['crab', 'Pulsar w Krabie (PSR B0531+21)', 1.4, 10, 600000, 'pulsar', 'pulsar', 'obraca się 30 razy na sekundę, wiązki omiatają niebo', 6500],
  ['vela', 'Pulsar Vela', 1.4, 10, 700000, 'pulsar', 'pulsar', '11 obrotów na sekundę', 950],
  ['j1748', 'PSR J1748−2446ad', 1.4, 16, 800000, 'pulsar', 'pulsar milisekundowy', 'najszybciej wirujący znany pulsar: 716 obrotów na sekundę', 18000],
  ['j0952', 'PSR J0952−0607 („czarna wdowa”)', 2.35, 13, 500000, 'pulsar', 'pulsar', 'najcięższa znana gwiazda neutronowa, pożera towarzyszkę', 20000],
  ['sgr1806', 'Magnetar SGR 1806−20', 1.5, 10, 900000, 'magnetar', 'magnetar', 'najsilniejsze pole magnetyczne we Wszechświecie', 42000],
  ['rxj1856', 'RX J1856.5−3754', 1.2, 12, 630000, null, 'gwiazda neutronowa', 'samotna, stygnąca gwiazda neutronowa', 400],
  ['lp40365', 'LP 40−365', 0.37, 11000, 10500, null, 'ocalały biały karzeł', 'zombie: ocalała z wybuchu supernowej, pędzi 852 km/s', 2000],
  ['przybylski', 'Gwiazda Przybylskiego', 1.5, 1.9 * 695700, 6600, null, 'gwiazda Ap', 'najdziwniejsze widmo: pełne ciężkich pierwiastków', 356],
  ['tabby', 'Gwiazda Tabby (KIC 8462852)', 1.43, 1.58 * 695700, 6750, null, 'gwiazda F', 'tajemnicze, nieregularne spadki jasności', 1470],
  ['wr104', 'WR 104', 20, 10 * 695700, 45000, null, 'gwiazda Wolfa-Rayeta', 'spirala pyłu; może kiedyś wybuchnąć rozbłyskiem gamma', 8000],
  ['luhman16a', 'Luhman 16A (brązowy karzeł)', 0.032, 0.85 * 69911, 1350, null, 'brązowy karzeł', 'nieudana gwiazda, najbliższa Słońcu para brązowych karłów', 6.5],
  ['quasar3c273', 'Kwazar 3C 273', 8.9e8, 0, 0, 'quasar', 'kwazar', 'najjaśniejszy kwazar na niebie; dżety na 200 000 lat św.', 2.4e9],
  ['oj287', 'Blazar OJ 287', 1.8e10, 0, 0, 'quasar', 'blazar', 'para supermasywnych czarnych dziur', 3.5e9],
];
const EXOTIC_PLANETS = [
  // free-floating / odd planets as stand-alone objects: [id, name, M⊕, R⊕, kind, note]
  ['pso318', 'PSO J318.5−22 (planeta swobodna)', 2070, 15.7, 'gas', 'planeta bez gwiazdy, dryfuje samotnie'],
  ['tres2b', 'TrES-2b (najciemniejsza planeta)', 380, 13.6, 'hotjup', 'odbija mniej niż 1% światła, ciemniejsza niż węgiel'],
  ['hd189b2', 'HD 189733 b (szklane deszcze)', 359, 12.7, 'hotjup', 'wiatry 8700 km/h i deszcz ze szkła'],
  ['k2141b', 'K2-141 b (ocean lawy)', 5.08, 1.51, 'lava', 'skały parują i spadają jako deszcz z kamieni'],
  ['gj1132b', 'Kepler-7b (puszysta planeta)', 140, 18.4, 'gas', 'gęstość mniejsza niż styropianu'],
  ['ogle390b', 'OGLE-2005-BLG-390L b', 5.5, 1.6, 'ice', 'mroźna superziemia 21 500 lat św. stąd, wokół czerwonego karła (-220 °C)'],
  ['sweeps11b', 'SWEEPS-11 b', 3083, 12.7, 'hotjup', 'gorący olbrzym 27 700 lat św. stąd, w zgrubieniu Galaktyki; rok trwa 1,8 dnia'],
  ['sweeps04b', 'SWEEPS-04 b', 1200, 9.1, 'hotjup', 'gorący olbrzym 27 700 lat św. stąd; rok trwa 4,2 dnia'],
  ['pa99n2b', 'PA-99-N2 b (kandydatka, Andromeda)', 2015, 12.5, 'gas', 'możliwa planeta w Galaktyce Andromedy, 2,5 mln lat św. stąd; ok. 6 mas Jowisza'],
  ['m51uls1b', 'M51-ULS-1 b (kandydatka, Galaktyka Wir)', 95, 7.8, 'gas', 'możliwa planeta wielkości Saturna 27 mln lat św. stąd, krążąca wokół gwiazdy neutronowej lub czarnej dziury z masywną gwiazdą'],
];

// ----------------------------------------------------------------- helpers
const C2 = 299792.458 ** 2;
function tempColor(T) { // blackbody approximation (Tanner Helland)
  const t = T / 100; let r, g, b;
  if (t <= 66) { r = 255; g = 99.47 * Math.log(t) - 161.1; b = t <= 19 ? 0 : 138.5 * Math.log(t - 10) - 305; }
  else { r = 329.7 * Math.pow(t - 60, -0.1332); g = 288.1 * Math.pow(t - 60, -0.0755); b = 255; }
  const c = (x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0');
  return '#' + c(r) + c(g) + c(b);
}
const LOOK = {
  rock: { color: '#9b8574', procedural: { base: '#8a7564', light: '#c9b39c', dark: '#4a3b30', craters: 0.6 } },
  lava: { color: '#a0442a', procedural: { base: '#3a2a26', light: '#ff7a2a', dark: '#140c0a', craters: 0.2, lava: 1 } },
  ocean: { color: '#4f86c6', procedural: { base: '#1f4f86', light: '#7fa86a', dark: '#12305a', craters: 0, ocean: 1, clouds: 1 } },
  ice: { color: '#cfe3ef', procedural: { base: '#c6d8e4', light: '#f4fbff', dark: '#7f97a8', craters: 0.3 } },
  neptune: { color: '#6f9fd8', procedural: { base: '#5f8fc8', light: '#a9cdf0', dark: '#34588c', craters: 0, bands: 0.5 } },
  gas: { color: '#d4b48c', procedural: { base: '#c9a57c', light: '#efe0c4', dark: '#8a6440', craters: 0, bands: 1 } },
  hotjup: { color: '#6a4a7a', procedural: { base: '#4a3050', light: '#d07a40', dark: '#20122a', craters: 0, bands: 1 } },
};
const KIND_PL = { rock: 'skalista', lava: 'gorąca skalista', ocean: 'możliwie oceaniczna', ice: 'lodowa', neptune: 'mini-Neptun', gas: 'gazowy olbrzym', hotjup: 'gorący Jowisz' };

function planetPreset([host, name, m, r, a, e, kind]) {
  const est = m == null || r == null;
  if (m == null) m = kind === 'neptune' ? 2.7 * Math.pow(r, 1.3) : Math.pow(r, 3.3);
  if (r == null) r = m < 2 ? Math.pow(m, 0.28) : m < 20 ? 1.1 * Math.pow(m, 0.33) : m < 120 ? 0.6 * Math.pow(m, 0.6) : 12.5;
  const look = LOOK[kind];
  return {
    id: 'cat_' + name.replace(/[^a-z0-9]+/gi, '_').toLowerCase(), cat: 'planet', name, host, kind,
    GM: m * M_EARTH_GM, radius: r * R_EARTH, color: look.color, procedural: look.procedural, a: a * AU, e, est,
    sub: `${KIND_PL[kind]} · ${fmt(m)} M⊕ · ${fmt(r)} R⊕ · a = ${fmt(a)} AU${est ? ' · szac.' : ''}`,
  };
}
function fmt(x) {
  const d = x >= 100 ? 0 : x >= 10 ? 1 : x >= 0.1 ? 2 : 3;
  return x.toFixed(d).replace('.', ',');
}

export const CATALOG = [];
for (const [id, name, m, r, T, d, kind, note] of STARS) {
  const pulsar = kind === 'pulsar', wd = kind === 'biały karzeł';
  CATALOG.push({ id: 'cat_' + id, key: id, cat: 'star', name, GM: m * M_SUN_GM, radius: r * R_SUN, teff: T, star: true,
    color: tempColor(T), kind, note, neutron: pulsar, whiteDwarf: wd,
    sub: `${kind} · ${fmt(m)} M☉ · ${r < 0.01 ? Math.round(r * R_SUN) + ' km' : fmt(r) + ' R☉'} · ${T} K · ${d.toLocaleString('pl-PL')} lat św.` });
}
for (const p of PLANETS) CATALOG.push(planetPreset(p));
// Eddington ratio L / L_Edd of each hole's accretion flow (how brightly it lights its surroundings; rough
// literature values). Quasars run near the limit, most big holes today are almost dark (Sgr A*: ~3e-9).
export const AGN = {
  v404: 1e-6, cygx1: 0.02, sgra: 3e-9, m87: 1e-6, ton618: 0.065, phoenixa: 8e-4, s50014: 0.2, cena: 1.4e-3,
  m104: 1e-6, j0313: 0.67, gnz11: 2, quasar3c273: 0.9, oj287: 0.1,
};
for (const [id, name, m, note] of HOLES) {
  const GM = m * M_SUN_GM;
  CATALOG.push({ id: 'cat_' + id, key: id, cat: 'bh', name, GM, radius: 2 * GM / C2, color: '#ff9a40', blackHole: true, note, agn: AGN[id],
    sub: `czarna dziura · ${m >= 1e6 ? (m / 1e6).toLocaleString('pl-PL', { maximumFractionDigits: 1 }) + ' mln' : fmt(m)} M☉ · horyzont ${fmtR(2 * GM / C2)}` });
}
function fmtR(km) { return km >= AU * 0.1 ? fmt(km / AU) + ' AU' : km >= 1e6 ? fmt(km / 1e6) + ' mln km' : Math.round(km).toLocaleString('pl-PL') + ' km'; }

for (const [id, name, m, rkm, T, fx, kind, note, d] of EXOTIC) {
  const GM = m * M_SUN_GM, bh = T === 0;
  CATALOG.push({ id: 'cat_' + id, key: id, cat: 'exotic', name, GM, radius: bh ? 2 * GM / C2 : rkm, teff: bh ? undefined : T,
    star: !bh, blackHole: bh, fx, agn: bh ? AGN[id] : undefined, brownDwarf: kind === 'brązowy karzeł', color: bh ? '#9ad0ff' : tempColor(Math.min(T, 40000)), kind, note,
    sub: `${kind} · ${m >= 1e6 ? (m / 1e6).toLocaleString('pl-PL', { maximumFractionDigits: 0 }) + ' mln M☉' : fmt(m) + ' M☉'}${bh ? '' : ' · r = ' + fmtR(rkm)} · ${d >= 1e9 ? (d / 1e9).toLocaleString('pl-PL') + ' mld' : d.toLocaleString('pl-PL')} lat św.` });
}
for (const [id, name, m, r, kind, note] of EXOTIC_PLANETS) {
  const look = LOOK[kind];
  CATALOG.push({ id: 'cat_' + id, cat: 'exotic', name, GM: m * M_EARTH_GM, radius: r * R_EARTH, color: id === 'tres2b' ? '#1a1414' : look.color,
    procedural: id === 'tres2b' ? { base: '#0d0a0a', light: '#3a1a14', dark: '#000', craters: 0, bands: 0.6 } : look.procedural, kind, note,
    sub: `${KIND_PL[kind]} · ${fmt(m)} M⊕ · ${fmt(r)} R⊕` });
}
// every star within 16 pc (near16.js): presets for the travel tab, made into bodies when you fly there
for (const [id, , name, x, y, z, sp, kind, T, r, m, ids] of NEAR16) {
  const ly = Math.hypot(x, y, z) * 3.26156;
  CATALOG.push({ id: 'cat_n16_' + id, key: 'n16_' + id, cat: 'near', name, GM: m * M_SUN_GM, radius: r * R_SUN, teff: T, star: true,
    color: tempColor(Math.max(T, 1000)), kind, note: ids, whiteDwarf: kind === 'biały karzeł', brownDwarf: kind === 'brązowy karzeł', spect: sp,
    sub: `${kind}${sp ? ' ' + sp : ''} · ${fmt(m)} M☉ · ${r < 0.05 ? Math.round(r * R_SUN).toLocaleString('pl-PL') + ' km' : fmt(r) + ' R☉'} · ${T} K · ${ly.toLocaleString('pl-PL', { maximumFractionDigits: 1 })} lat św.` });
}
// their known planets (near16-planets.js), hosted by the star's preset so travel and materialize find them
{
  const byName = new Map();
  for (const r of NEAR16) for (const n of [r[2], r[2].replace('Gliese ', 'Gl '), ...r[11].split(' · ')]) if (n && !byName.has(n)) byName.set(n, 'n16_' + r[0]);
  for (const [host, ...rest] of NEAR16_PLANETS) {
    const key = byName.get(host);
    if (!key) { console.warn('near16-planets: no star', host); continue; }
    CATALOG.push(planetPreset([key, ...rest]));
  }
}
export const planetsOf = (key) => CATALOG.filter((c) => c.cat === 'planet' && c.host === key).sort((x, y) => x.a - y.a);
export const hostOf = (p) => CATALOG.find((c) => c.cat === 'star' && c.key === p.host);
