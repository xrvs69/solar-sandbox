import { NEAR16 } from './near16.js';

// Nearby star systems you can travel to. Positions come from the HYG catalogue (equatorial x, y, z in parsecs,
// as seen from the Sun) or, for stars too faint for it, from SIMBAD right ascension / declination / distance.
// Stars and planets themselves are the entries of catalog.js (by key); binaries get a Keplerian orbit.
export const PC_KM = 3.0856776e13;
export const LY_KM = 9.4607e12;
const EPS = 23.4392911 * Math.PI / 180;

// [id, name, position: [x, y, z] pc (equatorial) or {ra hours, dec deg, pc}, star keys, binary {a AU, e} | null, tag, note]
// tag: near (within ~13 ly), planets (known exoplanets), bright (bright stars of our sky)
const RAW = [
  ['proxima', 'Proxima Centauri', [-0.472264, -0.361451, -1.151219], ['proxima'], null, 'near', 'Najbliższa Słońcu gwiazda. Czerwony karzeł z planetą wielkości Ziemi w ekosferze (Proxima b).', 'cen'],
  ['alphacen', 'Alfa Centauri A i B', [-0.495203, -0.414084, -1.156625], ['alphacena', 'alphacenb'], { a: 23.3, e: 0.52 }, 'near', 'Dwie gwiazdy podobne do Słońca, okrążają się co 80 lat. Proxima krąży wokół nich w odległości 0,2 roku świetlnego.', 'cen'],
  ['barnard', 'Gwiazda Barnarda', [-0.017373, -1.816613, 0.149123], ['barnard'], null, 'near', 'Stary czerwony karzeł, najszybciej wędrujący po naszym niebie. W 2025 r. potwierdzono przy nim cztery małe, gorące planety.'],
  ['wolf359', 'Wolf 359', [-2.282811, 0.649334, 0.292057], ['wolf359'], null, 'near', 'Jeden z najmniejszych i najchłodniejszych znanych czerwonych karłów, często wybucha rozbłyskami.'],
  ['lalande', 'Lalande 21185', [-1.998, 0.504305, 1.495504], ['lalande'], null, 'near', 'Najjaśniejszy czerwony karzeł północnego nieba, z dwiema planetami.'],
  ['sirius', 'Syriusz A i B', [-0.494323, 2.476731, -0.758485], ['siriusa', 'siriusb'], { a: 19.8, e: 0.59 }, 'bright', 'Najjaśniejsza gwiazda nocnego nieba i jej towarzysz, biały karzeł wielkości Ziemi o masie Słońca.'],
  ['luyten726', 'Luyten 726-8 (UV Ceti)', [2.270499, 1.04697, -0.809963], ['luyten726a', 'luyten726b'], { a: 5.4, e: 0.62 }, 'near', 'Para maleńkich gwiazd rozbłyskowych, okrążają się co 26 lat.'],
  ['ross154', 'Ross 154', [0.585883, -2.652454, -1.200123], ['ross154'], null, 'near', 'Aktywny czerwony karzeł w Strzelcu.'],
  ['ross248', 'Ross 248', [2.262649, -0.179022, 2.205274], ['ross248'], null, 'near', 'Zbliża się do nas: za około 36 000 lat będzie najbliższą Słońcu gwiazdą.'],
  ['epseri', 'Epsilon Eridani', [1.89897, 2.541426, -0.528523], ['epseri'], null, 'planets', 'Młodsza od Słońca gwiazda z pierścieniami pyłu i gazowym olbrzymem.'],
  ['lac9352', 'Lacaille 9352', [2.581532, -0.621353, -1.918773], ['lac9352'], null, 'near', 'Czerwony karzeł z dwiema superziemiami.'],
  ['ross128', 'Ross 128', [-3.349892, 0.179372, 0.047111], ['ross128'], null, 'planets', 'Spokojny czerwony karzeł z planetą wielkości Ziemi.'],
  ['cyg61', '61 Cygni A i B', [1.979356, -1.863636, 2.181892], ['cyg61a', 'cyg61b'], { a: 86, e: 0.40 }, 'near', 'Pierwsza gwiazda, której odległość zmierzono (Bessel, 1838). Dwa pomarańczowe karły okrążają się co 680 lat.'],
  ['procyon', 'Procjon A i B', [-1.469312, 3.17617, 0.320024], ['procyon', 'procyonb'], { a: 15, e: 0.41 }, 'bright', 'Jasna żółtobiała gwiazda z białym karłem okrążającym ją co 41 lat.'],
  ['epsind', 'Epsilon Indi', [1.732589, -0.966715, -3.030307], ['epsind'], null, 'planets', 'Pomarańczowy karzeł z najzimniejszym sfotografowanym olbrzymem (JWST, 2024).'],
  ['tauceti', 'Tau Ceti', [3.154083, 1.539508, -1.00226], ['tauceti'], null, 'planets', 'Najbliższa samotna gwiazda podobna do Słońca, z czterema kandydatkami na planety.'],
  ['teegarden', 'Gwiazda Teegardena', { ra: 2.88357, dec: 16.8814, pc: 3.832 }, ['teegarden'], null, 'planets', 'Bardzo słaby czerwony karzeł z dwiema planetami podobnymi do Ziemi.'],
  ['luytens', 'Gwiazda Luytena', [-1.409549, 3.514856, 0.346358], ['luytens'], null, 'planets', 'Czerwony karzeł, do którego w 2017 r. wysłano wiadomość radiową (dotrze w 2030 r.).'],
  ['kapteyn', 'Gwiazda Kapteyna', [0.578997, 2.705174, -2.76822], ['kapteyn'], null, 'near', 'Gwiazda z halo Galaktyki, przelatuje przez nasze sąsiedztwo z prędkością 245 km/s.'],
  ['wolf1061', 'Wolf 1061', [-1.597477, -3.871023, -0.940865], ['wolf1061'], null, 'planets', 'Czerwony karzeł z planetą na skraju ekosfery.'],
  ['gj876', 'Gliese 876', [4.352933, -1.304309, -1.155222], ['gj876'], null, 'planets', 'Czterej towarzysze w rezonansie, w tym dwa gazowe olbrzymy.'],
  ['altair', 'Altair', [2.355468, -4.4873, 0.790749], ['altair'], null, 'bright', 'Gwiazda tak szybko wirująca, że jest wyraźnie spłaszczona.'],
  ['gl581', 'Gliese 581', [-3.96982, -4.707934, -0.835068], ['gl581'], null, 'planets', 'Jeden z pierwszych układów z planetami skalistymi.'],
  ['gl667c', 'Gliese 667 C', [-1.016894, -5.61931, -3.998244], ['gl667c'], null, 'planets', 'Czerwony karzeł w układzie potrójnym, z planetą w ekosferze.'],
  ['vega', 'Wega', [0.960565, -5.908009, 4.809731], ['vega'], null, 'bright', 'Wzorzec jasności gwiazd. Otacza ją dysk pyłu.'],
  ['fomalhaut', 'Fomalhaut', [6.450517, -1.799476, -3.807757], ['fomalhaut'], null, 'bright', 'Gwiazda z wielkim pierścieniem pyłu i lodu.'],
  ['pollux', 'Polluks', [-4.055465, 8.19518, 4.867171], ['pollux'], null, 'bright', 'Najbliższy nam olbrzym, ma gazowego towarzysza.'],
  ['arcturus', 'Arktur', [-8.823448, -5.932531, 3.698938], ['arcturus'], null, 'bright', 'Pomarańczowy olbrzym, najjaśniejsza gwiazda północnego nieba.'],
  ['trappist1', 'TRAPPIST-1', { ra: 23.10817, dec: -5.04139, pc: 12.47 }, ['trappist1'], null, 'planets', 'Siedem skalistych planet wokół ultrachłodnego karła, trzy w ekosferze.'],
  ['cnc55', '55 Cancri', [-7.429298, 7.925466, 5.85673], ['cnc55'], null, 'planets', 'Pięć planet, w tym 55 Cancri e pokryta oceanem lawy.'],
  ['capella', 'Kapella', [1.712633, 8.954439, 9.440007], ['capella'], null, 'bright', 'Dwa żółte olbrzymy krążące blisko siebie.'],
  ['lhs1140', 'LHS 1140', { ra: 0.74981, dec: -15.2717, pc: 14.99 }, ['lhs1140'], null, 'planets', 'Superziemia w ekosferze, możliwy świat oceaniczny.'],
  ['peg51', '51 Pegasi', [14.053522, -3.93265, 5.534429], ['peg51'], null, 'planets', 'Tu w 1995 r. odkryto pierwszą planetę przy gwieździe podobnej do Słońca.'],
  ['betapic', 'Beta Pictoris', { ra: 5.78808, dec: -51.0664, pc: 19.44 }, ['betapic'], null, 'planets', 'Młody układ z dyskiem pyłu i dwoma olbrzymami.'],
  ['aldebaran', 'Aldebaran', [7.02722, 18.287604, 5.806661], ['aldebaran'], null, 'bright', 'Czerwone oko Byka.'],
  ['k218', 'K2-18', { ra: 11.50403, dec: 7.5883, pc: 38.07 }, ['k218'], null, 'planets', 'Mini-Neptun w ekosferze, w którego atmosferze JWST znalazł metan i CO₂.'],
  ['hr8799', 'HR 8799', { ra: 23.12464, dec: 21.1342, pc: 41.29 }, ['hr8799'], null, 'planets', 'Cztery olbrzymy sfotografowane bezpośrednio.'],
  ['polaris', 'Gwiazda Polarna', [1.3431, 1.047629, 132.614909], ['polaris'], null, 'bright', 'Nadolbrzym, wokół którego obraca się północne niebo.'],
  ['betelgeuse', 'Betelgeza', [3.189296, 151.364387, 19.682142], ['betelgeuse'], null, 'bright', 'Czerwony nadolbrzym większy od orbity Marsa. Kiedyś wybuchnie jako supernowa.'],
  ['antares', 'Antares', [-58.542602, -140.307591, -75.574766], ['antares'], null, 'bright', 'Czerwony nadolbrzym w sercu Skorpiona.'],
  ['rigel', 'Rigel', [51.601106, 256.709905, -37.740051], ['rigel'], null, 'bright', 'Błękitny nadolbrzym, stopa Oriona.'],
  // the rest of the catalogue: exoplanet hosts, giant and record stars, exotic objects (RA/Dec from SIMBAD, distances as in catalog.js)
  ['gj357', 'Gliese 357', { ra: 9.6108, dec: -21.6600, ly: 31 }, ['gj357'], null, 'planets', 'Czerwony karzeł z gorącą superziemią i planetą na skraju ekosfery.'],
  ['gj436', 'Gliese 436', { ra: 11.7031, dec: 26.7064, ly: 31.9 }, ['gj436'], null, 'planets', 'Ciepły Neptun, który traci atmosferę: ciągnie za sobą ogon wodoru jak kometa.'],
  ['gj1214', 'Gliese 1214', { ra: 17.2553, dec: 4.9639, ly: 48 }, ['gj1214'], null, 'planets', 'Mini-Neptun spowity gęstą mgłą (JWST).'],
  ['hd189733', 'HD 189733', { ra: 20.0121, dec: 22.7109, ly: 64.5 }, ['hd189733'], null, 'planets', 'Gorący Jowisz o kobaltowym kolorze, z wiatrami 8700 km/h i deszczem ze szkła.'],
  ['regulus', 'Regulus', { ra: 10.1395, dec: 11.9672, ly: 79 }, ['regulus'], null, 'bright', 'Serce Lwa: gwiazda wirująca tak szybko, że jest mocno spłaszczona.'],
  ['toi700', 'TOI-700', { ra: 6.4731, dec: -65.5786, ly: 101 }, ['toi700'], null, 'planets', 'Spokojny czerwony karzeł z dwiema planetami wielkości Ziemi w ekosferze (TESS).'],
  ['achernar', 'Achernar', { ra: 1.6286, dec: -57.2367, ly: 139 }, ['achernar'], null, 'bright', 'Najbardziej spłaszczona znana gwiazda: równik o połowę szerszy niż odległość biegun-biegun.'],
  ['hd209458', 'HD 209458', { ra: 22.0530, dec: 18.8844, ly: 157 }, ['hd209458'], null, 'planets', 'Pierwsza planeta zaobserwowana na tle swojej gwiazdy (Ozyrys, 1999).'],
  ['hd80606', 'HD 80606', { ra: 9.3771, dec: 50.6036, ly: 217 }, ['hd80606'], null, 'planets', 'Olbrzym na skrajnie wydłużonej orbicie: w peryastronie nagrzewa się o setki stopni w kilka godzin.'],
  ['mira', 'Mira', { ra: 2.3224, dec: -2.9775, ly: 300 }, ['mira'], null, 'bright', 'Pulsujący czerwony olbrzym z ogonem gazu na 13 lat świetlnych.'],
  ['kepler1649', 'Kepler-1649', { ra: 19.5145, dec: 41.8306, ly: 301 }, ['kepler1649'], null, 'planets', 'Planeta wielkości Ziemi w ekosferze czerwonego karła.'],
  ['canopus', 'Kanopus', { ra: 6.3992, dec: -52.6957, ly: 310 }, ['canopus'], null, 'bright', 'Druga najjaśniejsza gwiazda nocnego nieba.'],
  ['corot7', 'CoRoT-7', { ra: 6.7304, dec: -1.0628, ly: 489 }, ['corot7'], null, 'planets', 'Pierwsza znana skalista planeta pozasłoneczna (2009).'],
  ['kepler186', 'Kepler-186', { ra: 19.9102, dec: 43.9550, ly: 579 }, ['kepler186'], null, 'planets', 'Pierwsza planeta wielkości Ziemi odkryta w ekosferze innej gwiazdy (Kepler-186f).'],
  ['kepler10', 'Kepler-10', { ra: 19.0453, dec: 50.2414, ly: 608 }, ['kepler10'], null, 'planets', 'Pierwsza skalista planeta z Keplera: rok trwa 20 godzin.'],
  ['kepler22', 'Kepler-22', { ra: 19.2812, dec: 47.8844, ly: 640 }, ['kepler22'], null, 'planets', 'Pierwsza planeta Keplera w ekosferze gwiazdy podobnej do Słońca.'],
  ['kelt9', 'KELT-9', { ra: 20.5240, dec: 39.9390, ly: 670 }, ['kelt9'], null, 'planets', 'Najgorętsza znana planeta: 4300 °C po dziennej stronie.'],
  ['kepler62', 'Kepler-62', { ra: 18.8808, dec: 45.3497, ly: 990 }, ['kepler62'], null, 'planets', 'Pięć planet, dwie superziemie w ekosferze.'],
  ['kepler442', 'Kepler-442', { ra: 19.0244, dec: 39.2800, ly: 1200 }, ['kepler442'], null, 'planets', 'Jedna z najbardziej podobnych do Ziemi znanych planet.'],
  ['wasp12', 'WASP-12', { ra: 6.5091, dec: 29.6722, ly: 1400 }, ['wasp12'], null, 'planets', 'Gorący Jowisz rozciągany przez gwiazdę w kształt jajka, spiralnie na nią spada.'],
  ['kepler452', 'Kepler-452', { ra: 19.7336, dec: 44.2775, ly: 1800 }, ['kepler452'], null, 'planets', '„Kuzynka Ziemi”: superziemia w ekosferze gwiazdy podobnej do Słońca.'],
  ['psr1257', 'PSR B1257+12', { ra: 13.0010, dec: 12.6825, ly: 2300 }, ['psr1257'], null, 'planets', 'Pierwsze odkryte planety pozasłoneczne (Aleksander Wolszczan, 1992), wokół pulsara.'],
  ['deneb', 'Deneb', { ra: 20.6905, dec: 45.2803, ly: 2600 }, ['deneb'], null, 'bright', 'Biały nadolbrzym, jedna z najjaśniejszych gwiazd Galaktyki.'],
  ['kepler90', 'Kepler-90', { ra: 18.9622, dec: 49.3053, ly: 2840 }, ['kepler90'], null, 'planets', 'Osiem planet, tyle co w Układzie Słonecznym.'],
  ['vycma', 'VY Canis Majoris', { ra: 7.3829, dec: -25.7675, ly: 3900 }, ['vycma'], null, 'bright', 'Hiperolbrzym w obłoku wyrzuconego pyłu.'],
  ['etacar', 'Eta Carinae', { ra: 10.7510, dec: -59.6844, ly: 7500 }, ['etacar'], null, 'bright', 'Para wielkich gwiazd w mgławicy Homunkulus, po Wielkim Wybuchu z 1843 r.'],
  ['uyscuti', 'UY Scuti', { ra: 18.4601, dec: -12.4664, ly: 5900 }, ['uyscuti'], null, 'bright', 'Jeden z największych znanych nadolbrzymów.'],
  ['r136', 'Gromada R136 (Wielki Obłok Magellana)', { ra: 5.6451, dec: -69.1008, ly: 163000 }, ['r136a1', 'mk34'], null, 'bright', 'Gromada w Mgławicy Tarantula w innej galaktyce: najmasywniejsze znane gwiazdy, R136a1 i Melnick 34.'],
  ['st218', 'Stephenson 2-18', { ra: 18.6507, dec: -6.0863, ly: 18900 }, ['st218'], null, 'bright', 'Kandydatka na największą znaną gwiazdę.'],
  ['wohg64', 'WOH G64 (Wielki Obłok Magellana)', { ra: 4.9196, dec: -68.3417, ly: 160000 }, ['wohg64'], null, 'bright', 'Czerwony nadolbrzym w innej galaktyce, który właśnie zmienia się w żółtego hiperolbrzyma.'],
  ['rsgc1f01', 'RSGC1-F01', { ra: 18.6328, dec: -6.8814, ly: 21500 }, ['rsgc1f01'], null, 'bright', 'Nadolbrzym w gromadzie czerwonych nadolbrzymów RSGC1.'],
  ['vxsgr', 'VX Sagittarii', { ra: 18.1344, dec: -22.2241, ly: 5100 }, ['vxsgr'], null, 'bright', 'Pulsujący hiperolbrzym.'],
  ['ahsco', 'AH Scorpii', { ra: 17.1881, dec: -32.3252, ly: 7400 }, ['ahsco'], null, 'bright', 'Czerwony nadolbrzym w Skorpionie.'],
  ['sper', 'S Persei', { ra: 2.3810, dec: 58.5864, ly: 7900 }, ['sper'], null, 'bright', 'Czerwony nadolbrzym w Perseuszu.'],
  ['pzcas', 'PZ Cassiopeiae', { ra: 23.7342, dec: 61.7895, ly: 9200 }, ['pzcas'], null, 'bright', 'Czerwony hiperolbrzym w Kasjopei.'],
  ['mucep', 'Mi Cephei (Gwiazda Granatowa)', { ra: 21.7251, dec: 58.7800, ly: 3000 }, ['mucep'], null, 'bright', 'Najczerwieńsza gwiazda widoczna gołym okiem.'],
  ['pistol', 'Gwiazda Pistolet', { ra: 17.7709, dec: -28.8297, ly: 26000 }, ['pistol'], null, 'bright', 'Jedna z najjaśniejszych gwiazd Galaktyki, ukryta za pyłem przy jej centrum.'],
  ['crab', 'Pulsar w Krabie', { ra: 5.5755, dec: 22.0145, ly: 6500 }, ['crab'], null, 'bright', 'Gwiazda neutronowa po supernowej z 1054 r.'],
  ['vela', 'Pulsar Vela', { ra: 8.5891, dec: -45.1764, ly: 950 }, ['vela'], null, 'bright', 'Pulsar w szczątkach supernowej sprzed 11 000 lat.'],
  ['j1748', 'PSR J1748−2446ad (Terzan 5)', { ra: 17.8014, dec: -24.7792, ly: 18000 }, ['j1748'], null, 'bright', 'Najszybciej wirujący znany pulsar, w gromadzie kulistej Terzan 5.'],
  ['j0952', 'PSR J0952−0607', { ra: 9.8690, dec: -6.1231, ly: 20000 }, ['j0952'], null, 'bright', 'Najcięższa znana gwiazda neutronowa.'],
  ['sgr1806', 'Magnetar SGR 1806−20', { ra: 18.1443, dec: -20.4111, ly: 42000 }, ['sgr1806'], null, 'bright', 'Jego rozbłysk w 2004 r. był widoczny z drugiej strony Galaktyki.'],
  ['rxj1856', 'RX J1856.5−3754', { ra: 18.9431, dec: -37.9083, ly: 400 }, ['rxj1856'], null, 'bright', 'Najbliższa samotna gwiazda neutronowa.'],
  ['lp40365', 'LP 40−365', { ra: 14.1098, dec: 74.3161, ly: 2000 }, ['lp40365'], null, 'bright', 'Ocalały kawałek białego karła, wystrzelony z Galaktyki przez supernową.'],
  ['przybylski', 'Gwiazda Przybylskiego', { ra: 11.6270, dec: -46.7097, ly: 356 }, ['przybylski'], null, 'bright', 'Odkrył ją Antoni Przybylski: ma najdziwniejsze znane widmo.'],
  ['tabby', 'Gwiazda Tabby', { ra: 20.1043, dec: 44.4570, ly: 1470 }, ['tabby'], null, 'bright', 'Tajemnicze, nieregularne spadki jasności.'],
  ['wr104', 'WR 104', { ra: 18.0345, dec: -23.6283, ly: 8000 }, ['wr104'], null, 'bright', 'Wiatraczek pyłu wokół pary gwiazd.'],
  ['luhman16', 'Luhman 16', { ra: 10.8219, dec: -53.3194, ly: 6.5 }, ['luhman16a'], null, 'near', 'Najbliższa para brązowych karłów, z pogodą i chmurami.'],
  ['v404', 'V404 Cygni', { ra: 20.4011, dec: 33.8672, ly: 7800 }, ['v404'], null, 'bright', 'Czarna dziura pożerająca towarzyszkę.'],
  ['cygx1', 'Cygnus X-1', { ra: 19.9727, dec: 35.2016, ly: 7200 }, ['cygx1'], null, 'bright', 'Pierwsza potwierdzona czarna dziura.'],
  ['gaiabh3', 'Gaia BH3', { ra: 19.6553, dec: 14.9317, ly: 1926 }, ['gaiabh3'], null, 'bright', 'Najmasywniejsza gwiazdowa czarna dziura w Galaktyce (33 masy Słońca).'],
  ['pso318', 'PSO J318.5−22', { ra: 21.2356, dec: -22.8600, ly: 80 }, [], null, 'planets', 'Samotna planeta bez gwiazdy.', null, ['cat_pso318']],
  ['tres2', 'TrES-2', { ra: 19.1206, dec: 49.3164, ly: 750 }, [], null, 'planets', 'Najciemniejsza znana planeta.', null, ['cat_tres2b']],
  ['k2141', 'K2-141', { ra: 23.3944, dec: -1.1892, ly: 202 }, [], null, 'planets', 'Planeta z oceanem lawy.', null, ['cat_k2141b']],
  ['kepler7', 'Kepler-7', { ra: 19.2388, dec: 41.0898, ly: 3000 }, [], null, 'planets', 'Puszysta planeta lżejsza od styropianu.', null, ['cat_gj1132b']],
  // the farthest planets found: microlensing and transits toward the Galactic bulge, and candidates in other galaxies
  ['ogle390', 'OGLE-2005-BLG-390L', { ra: 17.9053, dec: -30.3772, ly: 21500 }, [], null, 'planets', 'Mroźna superziemia znaleziona dzięki mikrosoczewkowaniu grawitacyjnemu (z udziałem polskiego projektu OGLE).', null, ['cat_ogle390b']],
  ['sweeps', 'SWEEPS-11 i SWEEPS-04', { ra: 17.9819, dec: -29.1986, ly: 27700 }, [], null, 'planets', 'Najdalsze planety odkryte metodą tranzytów (Hubble), w zgrubieniu centralnym Galaktyki.', null, ['cat_sweeps11b', 'cat_sweeps04b']],
  ['pa99n2', 'PA-99-N2 (Andromeda)', { ra: 0.7391, dec: 41.4791, ly: 2.54e6 }, [], null, 'planets', 'Kandydatka na pierwszą planetę w innej galaktyce, w Andromedzie (mikrosoczewkowanie, 1999).', 'm31', ['cat_pa99n2b']],
  ['m51uls1', 'M51-ULS-1 (Galaktyka Wir)', { ra: 13.4954, dec: 47.1930, ly: 2.7e7 }, [], null, 'planets', 'Kandydatka na najdalszą znaną planetę: zaćmiła rentgenowski układ podwójny w Galaktyce Wir (Chandra, 2020).', 'm51', ['cat_m51uls1b']],
];

function eqToEclKm(x, y, z) {
  return [x * PC_KM, (Math.cos(EPS) * y + Math.sin(EPS) * z) * PC_KM, (-Math.sin(EPS) * y + Math.cos(EPS) * z) * PC_KM];
}

export const SYSTEMS = RAW.map(([id, name, p, stars, bin, tag, note, group, solo]) => {
  let xyz;
  if (Array.isArray(p)) xyz = p;
  else { const pc = p.pc ?? p.ly * LY_KM / PC_KM, a = p.ra * Math.PI / 12, d = p.dec * Math.PI / 180; xyz = [pc * Math.cos(d) * Math.cos(a), pc * Math.cos(d) * Math.sin(a), pc * Math.sin(d)]; }
  const pos = eqToEclKm(...xyz);
  return { id, name, pos, stars, bin, tag, note, group: group || id, solo: solo || null, ly: Math.hypot(...pos) / LY_KM };
});
// Every other star within 16 pc (near16.js, HYG v3.8 + brown dwarfs): one travel target per system, unless the
// hand-made list above already has it. Components keep their real offsets; a close pair (under 3000 AU, or with no
// measured separation) gets a Keplerian orbit instead.
{
  const groups = new Map();
  for (const r of NEAR16) { if (!groups.has(r[1])) groups.set(r[1], []); groups.get(r[1]).push(r); }
  const known = SYSTEMS.map((s) => s.pos);
  for (const [g, rows] of groups) {
    rows.sort((a, b) => b[10] - a[10]); // heaviest first
    const P = rows.map((r) => eqToEclKm(r[3], r[4], r[5]));
    if (P.some((p) => known.some((k) => Math.hypot(p[0] - k[0], p[1] - k[1], p[2] - k[2]) < 0.03 * PC_KM))) continue;
    const pos = P[0], AU_KM = 1.495978707e8;
    const sep = rows.length === 2 ? Math.hypot(...P[1].map((v, k) => v - pos[k])) / AU_KM : 0;
    const bin = rows.length === 2 && sep < 3000 ? { a: sep > 2 ? sep : 30, e: 0.3 } : null;
    const starPos = bin ? null : P.map((p, k) => k && Math.hypot(...p.map((v, j) => v - pos[j])) < 2 * AU_KM ? [k * 40 * AU_KM, 0, 0] : p.map((v, j) => v - pos[j]));
    const kinds = [...new Set(rows.map((r) => r[7]))].join(', ');
    const note = rows.length > 1 ? `Układ ${rows.length} ${rows.length < 5 ? 'obiekty' : 'obiektów'}: ${rows.map((r) => r[2]).join(', ')}.` : `${rows[0][7][0].toUpperCase() + rows[0][7].slice(1)}${rows[0][6] ? ', typ widmowy ' + rows[0][6] : ''}.`;
    SYSTEMS.push({ id: 'n16:' + g, name: rows[0][2], pos, stars: rows.map((r) => 'n16_' + r[0]), bin, starPos, tag: 'near16', near16: true, kinds,
      note: note + (rows[0][11] ? ` (${rows[0][11]})` : ''), group: 'n16:' + g, solo: null, ly: Math.hypot(...pos) / LY_KM });
  }
}

// our own system: a target for the way home
export const HOME = { id: 'sol', name: 'Układ Słoneczny', home: true, pos: [0, 0, 0], stars: ['sun'], tag: 'home', note: 'Powrót do domu.', ly: 0 };
