// Real spacecraft: approximate trajectories (flyby waypoints + present-day position) and simple 3D models.
// Positions are approximate: past legs are smooth curves through the real flyby dates, the present position
// comes from published distances and the known direction of travel, extrapolated at constant speed.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { helioAt } from './ephemeris.js';
import { add, sub, scale, norm, dot, len, cross } from './vec.js';

const D = (s) => Date.parse(s + (s.length <= 10 ? 'T12:00:00Z' : ''));
const AU = 149597870.7, DEG = Math.PI / 180, G = 6.6743e-20, EPS = 23.4393 * DEG;
const raDecToEcl = (raDeg, decDeg) => {
  const ra = raDeg * DEG, de = decDeg * DEG;
  const x = Math.cos(de) * Math.cos(ra), y = Math.cos(de) * Math.sin(ra), z = Math.sin(de);
  return [x, y * Math.cos(EPS) + z * Math.sin(EPS), -y * Math.sin(EPS) + z * Math.cos(EPS)];
};

// kind: 'helio' (flyby legs + escape), 'kepler-sun', 'l2', 'earth-orbit', 'jupiter-orbit'
export const PROBES = [
  { id: 'voyager1', name: 'Voyager 1', model: 'voyager', mass: 722, size: 0.008, color: '#ffd27a', aim: 'earth', agency: 'NASA',
    launch: '1977-09-05', status: 'Aktywna · w przestrzeni międzygwiezdnej od 2012',
    note: 'Najdalszy obiekt wysłany przez ludzi. 18 listopada 2026 osiągnęła 1 dzień świetlny od Ziemi (173,1 AU).',
    legs: [['earth', '1977-09-05'], ['jupiter', '1979-03-05'], ['saturn', '1980-11-12']],
    escape: { ra: 258.4, dec: 12.4, fromEarthAU: 173.14, date: '2026-11-18T10:16:00Z', kms: 16.95 } },
  { id: 'voyager2', name: 'Voyager 2', model: 'voyager', mass: 722, size: 0.008, color: '#ffb36b', aim: 'earth', agency: 'NASA',
    launch: '1977-08-20', status: 'Aktywna · w przestrzeni międzygwiezdnej od 2018',
    note: 'Jedyna sonda, która odwiedziła Urana (1986) i Neptuna (1989).',
    legs: [['earth', '1977-08-20'], ['jupiter', '1979-07-09'], ['saturn', '1981-08-26'], ['uranus', '1986-01-24'], ['neptune', '1989-08-25']],
    escape: { ra: 299.3, dec: -57.8, sunAU: 144.0, date: '2026-11-18', kms: 15.3 } },
  { id: 'newhorizons', name: 'New Horizons', model: 'nh', mass: 478, size: 0.0025, color: '#9fd0ff', aim: 'earth', agency: 'NASA',
    launch: '2006-01-19', status: 'Aktywna · Pas Kuipera',
    note: 'Przeleciała obok Plutona (2015) i Arrokoth (2019). 65 AU od Słońca w lipcu 2026.',
    legs: [['earth', '2006-01-19'], ['jupiter', '2007-02-28'], ['pluto', '2015-07-14']],
    escape: { ra: 292.8, dec: -20.6, sunAU: 65.0, date: '2026-07-03', kms: 13.6 } },
  { id: 'pioneer10', name: 'Pioneer 10', model: 'pioneer', mass: 258, size: 0.003, color: '#c9d3e3', aim: 'earth', agency: 'NASA',
    launch: '1972-03-03', status: 'Kontakt utracony w 2003',
    note: 'Pierwsza sonda przy Jowiszu (1973). Leci w stronę Aldebarana. Pozycja szacunkowa.',
    legs: [['earth', '1972-03-03'], ['jupiter', '1973-12-04']],
    escape: { ra: 77.5, dec: 25.9, sunAU: 142, date: '2026-12-01', kms: 11.9 } },
  { id: 'pioneer11', name: 'Pioneer 11', model: 'pioneer', mass: 259, size: 0.003, color: '#b9c4d6', aim: 'earth', agency: 'NASA',
    launch: '1973-04-06', status: 'Kontakt utracony w 1995',
    note: 'Pierwsza sonda przy Saturnie (1979). Pozycja szacunkowa.',
    legs: [['earth', '1973-04-06'], ['jupiter', '1974-12-03'], ['saturn', '1979-09-01']],
    escape: { ra: 283, dec: -8.7, sunAU: 121, date: '2026-12-01', kms: 11.1 } },
  { id: 'parker', name: 'Parker Solar Probe', model: 'parker', mass: 685, size: 0.003, color: '#ff9a40', aim: 'sun', agency: 'NASA',
    launch: '2018-08-12', status: 'Aktywna · najbliżej Słońca w historii',
    note: 'Peryhelium 6,2 mln km od Słońca, prędkość do 192 km/s. Orbita 88 dni (od grudnia 2024). Faza przybliżona.',
    kind: 'kepler-sun', q: 6.16e6, Q: 1.09e8, peri: '2024-12-24T11:53:00Z', lonPeri: 273, inc: 3.4 },
  { id: 'jwst', name: 'Teleskop Jamesa Webba', model: 'jwst', mass: 6161, size: 0.011, color: '#ffcc66', aim: 'sun', agency: 'NASA, ESA, CSA',
    launch: '2021-12-25', arrive: '2022-01-24', status: 'Aktywny · punkt L2, 1,5 mln km od Ziemi',
    note: 'Krąży po orbicie halo wokół punktu L2 układu Słońce–Ziemia (okres ok. 6 miesięcy).', kind: 'l2' },
  { id: 'juno', name: 'Juno', model: 'juno', mass: 3625, size: 0.01, color: '#7ee08a', aim: 'earth', agency: 'NASA',
    launch: '2011-08-05', status: 'Na polarnej orbicie Jowisza od 2016',
    note: 'Wydłużona orbita polarna, przeloty ok. 4000 km nad chmurami. Faza przybliżona.',
    legs: [['earth', '2011-08-05'], ['earth', '2013-10-09'], ['jupiter', '2016-07-05']], kind: 'jupiter-orbit', rp: 75700, period: 53.5 },
  { id: 'iss', name: 'ISS', model: 'iss', mass: 420000, size: 0.055, color: '#e8e26a', aim: 'earth', agency: 'NASA, Roskosmos, ESA, JAXA, CSA',
    launch: '1998-11-20', status: 'Załogowa stacja · ok. 415 km nad Ziemią',
    note: 'Okrąża Ziemię co ok. 93 minuty. Położenie na orbicie przybliżone.', kind: 'earth-orbit', alt: 415, inc: 51.64, node: 0 },
  { id: 'hubble', name: 'Teleskop Hubble’a', model: 'hubble', mass: 11110, size: 0.0066, color: '#6cc7ff', aim: 'earth', agency: 'NASA, ESA',
    launch: '1990-04-24', status: 'Aktywny · ok. 520 km nad Ziemią',
    note: 'Okrąża Ziemię co ok. 95 minut. Położenie na orbicie przybliżone.', kind: 'earth-orbit', alt: 520, inc: 28.47, node: 120 },
  // Tesla Roadster with Starman, still attached to the Falcon Heavy upper stage; heliocentric orbit from JPL osculating
  // elements (Horizons, 2035-04-19), refreshed with a live Horizons state vector when the network allows
  { id: 'roadster', name: 'Tesla Roadster (Starman)', model: 'roadster', mass: 5300, size: 0.0072, color: '#ff4a4a', aim: 'tumble', agency: 'SpaceX',
    launch: '2018-02-07', status: 'Na orbicie wokół Słońca od 2018 · okres 557 dni',
    note: 'Samochód Elona Muska z manekinem w skafandrze, wyniesiony pierwszym lotem Falcona Heavy 6 lutego 2018. Krąży między orbitą Ziemi a za orbitą Marsa (0,99–1,66 AU), wciąż przyczepiony do górnego stopnia rakiety.',
    kind: 'kepler-elements', el: { jd: 2464436.73434, a: 1.325313962984, e: 0.25591503690056, i: 1.0737669848641, node: 316.80045452644, peri: 177.89825115403, M: 99.302874432786 },
    horizons: '-143205' },
  // interstellar visitors on hyperbolic orbits (JPL osculating elements at perihelion)
  { id: 'oumuamua', name: 'ʻOumuamua (1I/2017 U1)', model: 'oumuamua', mass: 8e9, size: 0.115,
    // drawn like the other small bodies (GPU surface, 4K map): about 6:1 cigar, volume-equivalent radius ~32 m,
    // red like irradiated organics of outer Solar System bodies; tumbling (8.67 h) with a 54.5 h precession
    natural: { radius: 0.032, precessH: 54.48, shape: { lobes: [[0, 2.9, 0.5, 0.48]], noise: 0.05, craters: 4, res: [256, 96] },
      surface: { base: '#9a6650', light: '#c28d72', dark: '#4e2c20', thol: 0.45, tholCol: '#7e3e28', crater: 0.45, relief: 0.9, mottle: 0.45, fresh: 0.2 } }, color: '#c98a6a', aim: 'tumble', spin: 8.67 * 3600, tag: 'MIĘDZYGWIEZDNY', agency: 'odkryta przez teleskop Pan-STARRS1 (Hawaje)',
    launch: '1900-01-01', found: '2017-10-19', status: 'Opuszcza Układ Słoneczny · pierwszy znany obiekt spoza niego',
    note: 'Przyleciała z przestrzeni międzygwiezdnej z prędkością 26 km/s i nigdy nie wróci. Wydłużona (ok. 230 × 35 m), czerwonawa, koziołkuje co ok. 8 godzin. Lekko przyspieszała bez widocznej komy; najpewniej przez odgazowanie wodoru. Kształt jest szacunkiem z wahań jasności.',
    kind: 'hyperbolic', el: { q: 0.255912, e: 1.201133, i: 122.7417, node: 24.5969, peri: 241.8105, tp: '2017-09-09T12:10:00Z' }, vinf: 26.3 },
  { id: 'borisov', name: '2I/Borisov', model: 'borisov', mass: 1e12, size: 0.5,
    // an active comet: dark nucleus (Hubble: radius 0.2-0.5 km) inside a coma and dust tail near the Sun
    natural: { radius: 0.4, comet: true, shape: { lobes: [[0, 1.1, 0.95, 0.88]], noise: 0.1, craters: 3 },
      surface: { base: '#33302c', light: '#615b54', dark: '#171412', crater: 0.25, relief: 1.2, mottle: 0.4, comet: 1, smooth: 0.3, ridge: 0.4 } }, color: '#a9c4e8', aim: 'tumble', spin: 6 * 3600, tag: 'MIĘDZYGWIEZDNY', agency: 'odkryta przez Giennadija Borysowa (Krym)',
    launch: '1900-01-01', found: '2019-08-30', status: 'Opuszcza Układ Słoneczny · pierwsza międzygwiezdna kometa',
    note: 'Druga znana przybyszka spoza Układu Słonecznego, tym razem zwykła z wyglądu kometa z komą i warkoczem. Prędkość w nieskończoności 32 km/s.',
    kind: 'hyperbolic', el: { q: 2.006548, e: 3.356476, i: 44.0526, node: 308.1489, peri: 209.1243, tp: '2019-12-08T13:20:00Z' }, vinf: 32.3 },
];
// Rovers and landers on Mars: positions on the surface (planetocentric latitude, east longitude). `sites` are known
// positions [date, lat, lon] held until the next one; a live traverse from NASA's MMGIS maps replaces them.
// sol = Mars day counted from the landing (88 775.244 s).
const MARS_SOL = 88775244;
export const ROVERS = [
  { id: 'perseverance', name: 'Perseverance', model: 'm2020', mass: 1025, size: 0.0018, color: '#f0d9a8', tag: 'ŁAZIK', agency: 'NASA / JPL',
    launch: '2021-02-18T20:55:00Z', status: 'Aktywny · krater Jezero, zachodni brzeg krateru',
    note: 'Szuka śladów dawnego życia w osadach dawnego jeziora i zbiera próbki skał do przywiezienia na Ziemię. Napęd jądrowy (MMRTG).',
    sites: [['2021-02-18T20:55:00Z', 18.4447, 77.4508], ['2026-12-06', 18.44, 77.33, 45280]], approx: 'ostatnia pozycja przybliżona (grudzień 2026, ok. 45 km przejechane)',
    live: ['https://mars.nasa.gov/mmgis-maps/M20/Layers/json/M20_waypoints.json', 'https://mars.nasa.gov/mmgis-maps/M20/Layers/json/M20_waypoints_current.json'] },
  { id: 'curiosity', name: 'Curiosity', model: 'msl', mass: 899, size: 0.0017, color: '#f2c98a', tag: 'ŁAZIK', agency: 'NASA / JPL',
    launch: '2012-08-06T05:17:57Z', status: 'Aktywny · krater Gale, zbocza Góry Sharpa (Aeolis Mons)',
    note: 'Od 2012 r. wspina się na Górę Sharpa i czyta historię wody na Marsie z kolejnych warstw skał. Napęd jądrowy (MMRTG).',
    sites: [['2012-08-06T05:17:57Z', -4.5895, 137.4417], ['2026-10-15', -4.82466475, 137.3876138, 38480]], approx: 'ostatnia znana pozycja z sol 5045 (38,5 km przejechane)',
    live: ['https://mars.nasa.gov/mmgis-maps/MSL/Layers/json/MSL_waypoints.json', 'https://mars.nasa.gov/mmgis-maps/MSL/Layers/json/MSL_waypoints_current.json'] },
  { id: 'ingenuity', name: 'Ingenuity', model: 'ingenuity', mass: 1.8, size: 0.0009, color: '#c8d0dc', tag: 'ŚMIGŁOWIEC', agency: 'NASA / JPL',
    launch: '2021-04-03', status: 'Misja zakończona w styczniu 2024 (uszkodzone łopaty wirnika)',
    note: 'Pierwszy statek, który odbył kontrolowany lot w atmosferze innej planety: 72 loty, 17 km w powietrzu. Stoi w dolinie Neretva Vallis.',
    sites: [['2021-04-03', 18.4447, 77.4508], ['2024-01-18', 18.4486, 77.4172]], approx: 'pozycja przybliżona (dolina Neretva Vallis)' },
  { id: 'zhurong', name: 'Zhurong', model: 'zhurong', mass: 240, size: 0.0015, color: '#dfe6f0', tag: 'ŁAZIK', agency: 'CNSA (Chiny)',
    launch: '2021-05-14T23:18:00Z', status: 'Uśpiony od maja 2022 (pył na panelach)',
    note: 'Pierwszy chiński łazik marsjański, z misji Tianwen-1. Przejechał 1,9 km po równinie Utopia Planitia.',
    sites: [['2021-05-14T23:18:00Z', 25.066, 109.925], ['2022-05-20', 25.034, 109.926]], approx: 'pozycja końcowa przybliżona' },
  { id: 'insight', name: 'InSight', model: 'insight', mass: 358, size: 0.003, color: '#e0b070', tag: 'LĄDOWNIK', agency: 'NASA / JPL',
    launch: '2018-11-26T19:52:59Z', status: 'Misja zakończona w grudniu 2022',
    note: 'Sejsmometr SEIS zarejestrował ponad 1300 trzęsień Marsa i pozwolił zmierzyć jądro planety.',
    sites: [['2018-11-26T19:52:59Z', 4.5024, 135.6234]] },
  { id: 'opportunity', name: 'Opportunity', model: 'mer', mass: 185, size: 0.0011, color: '#9fc1ff', tag: 'ŁAZIK', agency: 'NASA / JPL',
    launch: '2004-01-25T05:05:00Z', status: 'Misja zakończona w 2018 (burza pyłowa)',
    note: 'Planowano 90 dni, jeździł 14 lat i przejechał 45 km: rekord poza Ziemią. Ostatnia wiadomość: dolina Perseverance na brzegu krateru Endeavour.',
    sites: [['2004-01-25T05:05:00Z', -1.9462, -5.5266], ['2018-06-10', -2.19, -5.47]], approx: 'pozycja końcowa przybliżona' },
  { id: 'spirit', name: 'Spirit', model: 'mer', mass: 185, size: 0.0011, color: '#8fb0f0', tag: 'ŁAZIK', agency: 'NASA / JPL',
    launch: '2004-01-04T04:35:00Z', status: 'Misja zakończona w 2010 (ugrzązł w piasku)',
    note: 'Przejechał 7,7 km w kraterze Gusev. Ugrzązł w miękkim gruncie przy Home Plate i tam został.',
    sites: [['2004-01-04T04:35:00Z', -14.5684, 175.4726], ['2009-05-01', -14.605, 175.526]], approx: 'pozycja końcowa przybliżona' },
  { id: 'sojourner', name: 'Sojourner', model: 'sojourner', mass: 11.5, size: 0.0004, color: '#c9c3b6', tag: 'ŁAZIK', agency: 'NASA / JPL',
    launch: '1997-07-04T16:56:55Z', status: 'Misja zakończona w 1997',
    note: 'Pierwszy łazik na innej planecie (misja Mars Pathfinder). Wielkości kuchenki mikrofalowej, oddalił się od lądownika najwyżej o 12 m.',
    sites: [['1997-07-04T16:56:55Z', 19.13, -33.22]] },
  { id: 'phoenix', name: 'Phoenix', model: 'phoenix', mass: 350, size: 0.0028, color: '#e8d6a0', tag: 'LĄDOWNIK', agency: 'NASA / JPL',
    launch: '2008-05-25T23:38:24Z', status: 'Misja zakończona w 2008 (zima polarna)',
    note: 'Wylądował na arktycznej równinie i jako pierwszy dotknął marsjańskiego lodu wodnego tuż pod powierzchnią.',
    sites: [['2008-05-25T23:38:24Z', 68.2188, -125.7492]] },
  { id: 'viking1', name: 'Viking 1', model: 'viking', mass: 572, size: 0.002, color: '#d8c8a8', tag: 'LĄDOWNIK', agency: 'NASA',
    launch: '1976-07-20T11:53:06Z', status: 'Misja zakończona w 1982',
    note: 'Pierwsze udane lądowanie na Marsie z pełną misją. Pierwsze zdjęcie z powierzchni Marsa. Chryse Planitia.',
    sites: [['1976-07-20T11:53:06Z', 22.697, -48.222]] },
  { id: 'viking2', name: 'Viking 2', model: 'viking', mass: 572, size: 0.002, color: '#c8b898', tag: 'LĄDOWNIK', agency: 'NASA',
    launch: '1976-09-03T22:58:20Z', status: 'Misja zakończona w 1980',
    note: 'Utopia Planitia. Sfotografował szron na Marsie.',
    sites: [['1976-09-03T22:58:20Z', 48.269, -134.01]] },
];
for (const r of ROVERS) r.host = 'mars';
// Landers on Venus: positions from the mission reports (uncertain by tens to over a hundred km: the landers were tracked
// only by Doppler during the descent). `worked` = minutes they sent data from the surface (465 °C, 92 bar).
const VENUS = [
  ['venera7', 'Wenera 7', 'venera7', 500, '1970-12-15T05:34:10Z', -5, 351, 23, 'Pierwsze miękkie lądowanie na innej planecie i pierwsze dane z jej powierzchni. Po zerwaniu spadochronu uderzyła w grunt z prędkością 16 m/s i przewróciła się na bok, dlatego sygnał był bardzo słaby. Zmierzyła 475 °C i ok. 90 atmosfer.'],
  ['venera8', 'Wenera 8', 'venera8', 495, '1972-07-22T09:32:00Z', -10.7, 335.25, 50, 'Pierwsza wylądowała na dziennej stronie Wenus. Zmierzyła, że do powierzchni dociera ok. 1% światła słonecznego, i wyrzuciła na grunt drugą antenę.'],
  ['venera9', 'Wenera 9', 'venera', 660, '1975-10-22T05:13:00Z', 31.01, 291.64, 53, 'Pierwsze zdjęcie z powierzchni innej planety: kanciaste, ostre kamienie na stoku. Jej orbiter jako pierwszy krążył wokół Wenus.'],
  ['venera10', 'Wenera 10', 'venera', 660, '1975-10-25T05:17:00Z', 15.42, 291.51, 65, 'Sfotografowała płaskie płyty skalne z zastygłej lawy. Zmierzyła, że skały są podobne do ziemskich bazaltów.'],
  ['venera11', 'Wenera 11', 'venera11', 760, '1978-12-25T03:24:00Z', -14, 299, 95, 'Wykryła wyładowania elektryczne w atmosferze. Pokrywy obiektywów kamer nie odpadły, więc nie zrobiła zdjęć.'],
  ['venera12', 'Wenera 12', 'venera11', 750, '1978-12-21T03:30:00Z', -7, 294, 110, 'Bliźniaczka Wenery 11. Też bez zdjęć (zacięte pokrywy kamer), ale zbadała skład chmur i gazów szlachetnych.'],
  ['venera13', 'Wenera 13', 'venera13', 760, '1982-03-01T03:57:21Z', -7.55, 303.69, 127, 'Pierwsze kolorowe zdjęcia z Wenus. Pracowała 127 minut zamiast planowanych 32. Wiertłem pobrała grunt i zbadała go w środku lądownika: zasadowy bazalt.'],
  ['venera14', 'Wenera 14', 'venera14', 760, '1982-03-05T07:00:10Z', -13.055, 310.19, 57, 'Kolorowe zdjęcia płyt bazaltu. Na pechu: odrzucona pokrywa kamery spadła dokładnie pod ramię penetrometru, który zmierzył ją zamiast gruntu.'],
  ['vega1', 'Vega 1 (lądownik)', 'vega', 750, '1985-06-11T03:02:54Z', 8.1, 176.7, 56, 'Radziecko-francuska misja do Wenus i komety Halleya. Wypuściła balon, który przez 2 dni dryfował w chmurach. Wiertło lądownika uruchomiło się za wcześnie, jeszcze w atmosferze.'],
  ['vega2', 'Vega 2 (lądownik)', 'vega', 750, '1985-06-15T03:00:50Z', -7.14, 177.67, 57, 'Ostatni lądownik na Wenus. Pobrał grunt z wyżyny Aphrodite Terra: skała podobna do anortozytu i troktolitu. Też wypuścił balon atmosferyczny.'],
  ['pvlarge', 'Pioneer Venus: duża sonda', 'pvlarge', 315, '1978-12-09T19:39:53Z', 4.4, 304, 0, 'Największa z czterech sond NASA zrzuconych do atmosfery Wenus. Badała chmury na spadochronie i uderzyła w powierzchnię z prędkością ok. 9 m/s. Nie miała przetrwać lądowania.', 'SONDA'],
  ['pvnorth', 'Pioneer Venus: sonda północna', 'pvsmall', 90, '1978-12-09T19:42:40Z', 59.3, 4.8, 0, 'Mała sonda zrzucona nad wysokie szerokości północne. Uderzyła w powierzchnię i zamilkła.', 'SONDA'],
  ['pvday', 'Pioneer Venus: sonda dzienna', 'pvsmall', 90, '1978-12-09T19:47:59Z', -31.3, 317, 67.6, 'Przetrwała uderzenie w grunt i nadawała jeszcze przez 67 minut z powierzchni, choć nie była do tego zbudowana.', 'SONDA'],
  ['pvnight', 'Pioneer Venus: sonda nocna', 'pvsmall', 90, '1978-12-09T19:52:05Z', -28.7, 56.7, 2, 'Spadła na nocną stronę planety. Po uderzeniu nadawała jeszcze ok. 2 sekund.', 'SONDA'],
];
for (const [id, name, model, mass, t, lat, lon, worked, note, tag] of VENUS) {
  const pv = id.startsWith('pv');
  ROVERS.push({ id, name, model, mass, size: pv ? 0.0006 : 0.0013, color: pv ? '#c8d6e8' : '#f0c890', tag: tag || 'LĄDOWNIK', agency: pv ? 'NASA (Pioneer Venus Multiprobe)' : id.startsWith('vega') ? 'ZSRR / Francja (Ławoczkin)' : 'ZSRR (Ławoczkin)',
    launch: t, host: 'venus', worked, status: worked ? `Pracował na powierzchni ${worked >= 1 ? Math.round(worked) + ' min' : 'kilka sekund'}, potem zniszczył go żar` : 'Zamilkła przy uderzeniu w powierzchnię',
    note, sites: [[t, lat, lon > 180 ? lon - 360 : lon]], approx: 'pozycja z raportów misji, niepewna o kilkadziesiąt do ponad 100 km', groundColor: '#6a5848' });
}
for (const r of ROVERS) { r.kind = 'surface'; r.aim = 'surface'; PROBES.push(r); }
for (const p of PROBES) { p.kind ||= 'helio'; p.t0 = D(p.launch); p.GM = p.mass * G; }
for (const r of ROVERS) r.sites = r.sites.map(([d, lat, lon, dist]) => ({ t: D(d), lat, lon, dist }));
export const probeById = (id) => PROBES.find((p) => p.id === id);

// ---------------------------------------------------------------- trajectories
function prepare(p) {
  if (p.ready) return;
  p.ready = true;
  if (p.legs) {
    p.wp = p.legs.map(([body, date], k) => {
      const t = D(date), st = helioAt(body, t);
      return { t, p: st.pos, v: k === 0 ? st.vel : null };
    });
  }
  if (p.escape) {
    const e = p.escape, u = norm(raDecToEcl(e.ra, e.dec)), t = D(e.date);
    let d = e.sunAU * AU;
    if (e.fromEarthAU) { // solve |d·u − E| = D for the heliocentric distance
      const E = helioAt('earth', t).pos, ue = dot(u, E), Dk = e.fromEarthAU * AU;
      d = ue + Math.sqrt(ue * ue - dot(E, E) + Dk * Dk);
    }
    p.anchor = { t, p: scale(u, d), v: scale(u, e.kms), u };
    p.wp.push({ t, p: p.anchor.p, v: p.anchor.v });
  }
  if (p.wp) { // tangents for cubic Hermite interpolation
    const w = p.wp;
    for (let k = 0; k < w.length; k++) {
      if (w[k].v) continue;
      const a = w[Math.max(0, k - 1)], b = w[Math.min(w.length - 1, k + 1)];
      w[k].v = scale(sub(b.p, a.p), 1000 / (b.t - a.t));
    }
  }
  if (p.kind === 'kepler-sun') {
    p.a = (p.q + p.Q) / 2; p.e = (p.Q - p.q) / (p.Q + p.q);
    p.n = Math.sqrt(1.32712440018e11 / p.a ** 3); p.tp = D(p.peri);
  }
  if (p.kind === 'kepler-elements') {
    const el = p.el, a = el.a * AU, n = Math.sqrt(GM_SUN / a ** 3);
    p.kep = { a, e: el.e, i: el.i * DEG, O: el.node * DEG, w: el.peri * DEG, M0: el.M * DEG, t: (el.jd - 2440587.5) * 86400000, n };
  }
  if (p.kind === 'hyperbolic') {
    const el = p.el, a = el.q * AU / (1 - el.e);
    p.hyp = { a, e: el.e, i: el.i * DEG, O: el.node * DEG, w: el.peri * DEG, tp: D(el.tp), n: Math.sqrt(GM_SUN / (-a) ** 3) };
  }
  if (p.kind === 'jupiter-orbit') {
    const GMJ = 1.26686534e8, P = p.period * 86400;
    p.a = Math.cbrt(GMJ * P * P / (4 * Math.PI * Math.PI)); p.e = 1 - p.rp / p.a; p.n = 2 * Math.PI / P; p.GMJ = GMJ;
  }
}
function hermite(w0, w1, t) {
  const h = (w1.t - w0.t) / 1000, s = (t - w0.t) / (w1.t - w0.t), s2 = s * s, s3 = s2 * s;
  const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
  return [0, 1, 2].map((k) => h00 * w0.p[k] + h10 * h * w0.v[k] + h01 * w1.p[k] + h11 * h * w1.v[k]);
}
function legPos(p, t) { // heliocentric position along the flyby legs / escape line
  const w = p.wp;
  if (t <= w[0].t) return w[0].p;
  for (let k = 0; k < w.length - 1; k++) if (t <= w[k + 1].t) return hermite(w[k], w[k + 1], t);
  const L = w[w.length - 1];
  return add(L.p, scale(L.v, (t - L.t) / 1000));
}
function kepler2D(a, e, M) {
  let E = M;
  for (let k = 0; k < 40; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  return [a * (Math.cos(E) - e), a * Math.sqrt(1 - e * e) * Math.sin(E)];
}
const GM_SUN = 1.32712440018e11;
// heliocentric ecliptic position from classical elements at time t (ms)
function elemPos(k, t) {
  const M = k.M0 + k.n * (t - k.t) / 1000;
  const [x, y] = kepler2D(k.a, k.e, ((M % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI));
  const cO = Math.cos(k.O), sO = Math.sin(k.O), cw = Math.cos(k.w), sw = Math.sin(k.w), ci = Math.cos(k.i), si = Math.sin(k.i);
  const X1 = x * cw - y * sw, Y1 = x * sw + y * cw;
  return [X1 * cO - Y1 * ci * sO, X1 * sO + Y1 * ci * cO, Y1 * si];
}
// universal-variable two-body step (state [x,y,z,vx,vy,vz] km, km/s) — same maths as physics.keplerStep
function stumpC(z) { return z > 1e-8 ? (1 - Math.cos(Math.sqrt(z))) / z : z < -1e-8 ? (Math.cosh(Math.sqrt(-z)) - 1) / -z : 0.5 - z / 24; }
function stumpS(z) { if (z > 1e-8) { const q = Math.sqrt(z); return (q - Math.sin(q)) / (q * q * q); } if (z < -1e-8) { const q = Math.sqrt(-z); return (Math.sinh(q) - q) / (q * q * q); } return 1 / 6 - z / 120; }
function twoBody(st, mu, dt) {
  const r0v = st.slice(0, 3), v0v = st.slice(3), r0 = len(r0v), vr0 = dot(r0v, v0v) / r0, alpha = 2 / r0 - dot(v0v, v0v) / mu, sm = Math.sqrt(mu);
  let t = dt; if (alpha > 0) { const P = 2 * Math.PI / (sm * alpha ** 1.5); t = dt - Math.trunc(dt / P) * P; }
  let X = sm * Math.abs(alpha) * t;
  for (let it = 0; it < 60; it++) {
    const z = alpha * X * X, C = stumpC(z), S = stumpS(z);
    const F = r0 * vr0 / sm * X * X * C + (1 - alpha * r0) * X ** 3 * S + r0 * X - sm * t;
    const dF = r0 * vr0 / sm * X * (1 - alpha * X * X * S) + (1 - alpha * r0) * X * X * C + r0;
    const d = F / dF; X -= d; if (Math.abs(d) < 1e-9) break;
  }
  const z = alpha * X * X, f = 1 - X * X / r0 * stumpC(z), g = t - X ** 3 / sm * stumpS(z);
  return add(scale(r0v, f), scale(v0v, g));
}
// hyperbolic orbit: e sinh H - H = M
function hypPos(k, t) {
  const M = k.n * (t - k.tp) / 1000;
  let H = Math.asinh(M / k.e);
  for (let it = 0; it < 60; it++) { const d = (k.e * Math.sinh(H) - H - M) / (k.e * Math.cosh(H) - 1); H -= d; if (Math.abs(d) < 1e-12) break; }
  const A = -k.a, x = A * (k.e - Math.cosh(H)), y = A * Math.sqrt(k.e * k.e - 1) * Math.sinh(H);
  const cO = Math.cos(k.O), sO = Math.sin(k.O), cw = Math.cos(k.w), sw = Math.sin(k.w), ci = Math.cos(k.i), si = Math.sin(k.i);
  const X1 = x * cw - y * sw, Y1 = x * sw + y * cw;
  return [X1 * cO - Y1 * ci * sO, X1 * sO + Y1 * ci * cO, Y1 * si];
}
// a live state vector (JPL Horizons) replaces the stored elements near its epoch
export function setLiveState(p, t, pos, vel) { p.live = { t, st: [...pos, ...vel] }; }
function keplerElemPos(p, t) {
  if (p.live && Math.abs(t - p.live.t) < 4 * 365.25 * 86400000) return twoBody(p.live.st, GM_SUN, (t - p.live.t) / 1000);
  return elemPos(p.kep, t);
}

// ---------------------------------------------------------------- Mars surface: where a rover is at time t
export const solOf = (p, t) => (t - p.t0) / (p.host === 'venus' ? 86400000 : MARS_SOL);
// parse NASA MMGIS waypoint GeoJSON (points with sol, lat, lon, elevation, distance, yaw) into a sorted traverse
export function parseTraverse(text) {
  let j; try { j = JSON.parse(text); } catch { return null; }
  const feats = Array.isArray(j) ? j : j.features || [];
  const out = [];
  const num = (v) => (v == null || v === '' ? NaN : +v);
  for (const f of feats) {
    const pr = f.properties || f, g = f.geometry;
    const sol = num(pr.sol ?? pr.SOL ?? pr.Sol ?? pr.endSol);
    const pushPt = (lon, lat, z) => { if (isFinite(lat) && isFinite(lon) && Math.abs(lat) <= 90) out.push({ sol, lat, lon: ((lon + 540) % 360) - 180, elev: num(pr.elev_geoid ?? pr.elevation ?? pr.elev ?? z), dist: num(pr.dist_total_m ?? pr.dist_total ?? pr.distTotal), yaw: num(pr.yaw ?? pr.YAW) }); };
    if (isFinite(num(pr.lat)) && isFinite(num(pr.lon))) pushPt(num(pr.lon), num(pr.lat), g?.coordinates?.[2]);
    else if (g?.type === 'Point') pushPt(g.coordinates[0], g.coordinates[1], g.coordinates[2]);
    else if (g?.type === 'LineString') for (const c of g.coordinates) pushPt(c[0], c[1], c[2]);
    else if (g?.type === 'MultiLineString') for (const l of g.coordinates) for (const c of l) pushPt(c[0], c[1], c[2]);
  }
  const pts = out.filter((q) => isFinite(q.sol)).sort((a, b) => a.sol - b.sol);
  return pts.length ? pts : null;
}
// { lat, lon (deg), yaw (deg from north, clockwise), sol, dist (m), elev (m), live } or null before landing
export function roverAt(p, t) {
  if (t < p.t0) return null;
  const sol = solOf(p, t), tr = p.traverse;
  if (tr && tr.length && sol >= tr[0].sol - 1) {
    let k = tr.length - 1;
    if (sol < tr[k].sol + 1) { let lo = 0, hi = k; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (tr[m].sol <= sol) lo = m; else hi = m - 1; } k = lo; }
    const a = tr[k], b = tr[k + 1];
    let lat = a.lat, lon = a.lon, yaw = a.yaw;
    if (b && sol > b.sol - 1 && b.sol > a.sol) { // the drive to the next waypoint happens during its sol
      const f = Math.min(1, Math.max(0, sol - (b.sol - 1)));
      lat = a.lat + (b.lat - a.lat) * f; lon = a.lon + (b.lon - a.lon) * f;
      if (f > 0.02) yaw = Math.atan2((b.lon - a.lon) * Math.cos(lat * DEG), b.lat - a.lat) / DEG;
    }
    if (!isFinite(yaw)) { const q = tr[Math.max(0, k - 1)]; yaw = q === a ? 0 : Math.atan2((a.lon - q.lon) * Math.cos(lat * DEG), a.lat - q.lat) / DEG; }
    return { lat, lon, yaw, sol, dist: a.dist, elev: a.elev, live: true, last: tr[tr.length - 1] };
  }
  let s = p.sites[0];
  for (const q of p.sites) if (q.t <= t) s = q;
  const prev = p.sites[p.sites.indexOf(s) - 1];
  const yaw = prev ? Math.atan2((s.lon - prev.lon) * Math.cos(s.lat * DEG), s.lat - prev.lat) / DEG : 35;
  return { lat: s.lat, lon: s.lon, yaw, sol, dist: s.dist, elev: NaN, live: false, last: null };
}

const eqToEcl = (v) => [v[0], v[1] * Math.cos(EPS) + v[2] * Math.sin(EPS), -v[1] * Math.sin(EPS) + v[2] * Math.cos(EPS)];

// Position relative to the reference body (ref: 'sun' | 'earth' | 'jupiter'). Returns null before launch.
export function probeRel(p, t, sunHelio) {
  prepare(p);
  if (t < p.t0) return null;
  switch (p.kind) {
    case 'helio': return { ref: 'sun', pos: legPos(p, t) };
    case 'kepler-sun': {
      const M = ((p.n * (t - p.tp) / 1000) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
      const [x, y] = kepler2D(p.a, p.e, M), w = p.lonPeri * DEG, i = p.inc * DEG;
      const X = x * Math.cos(w) - y * Math.sin(w), Y = x * Math.sin(w) + y * Math.cos(w);
      return { ref: 'sun', pos: [X, Y * Math.cos(i), Y * Math.sin(i)] };
    }
    case 'kepler-elements': return { ref: 'sun', pos: keplerElemPos(p, t) };
    case 'hyperbolic': return { ref: 'sun', pos: hypPos(p.hyp, t) };
    case 'surface': return { ref: p.host, surface: roverAt(p, t) };
    case 'jupiter-orbit': {
      const tA = D(p.legs[p.legs.length - 1][1]);
      if (t < tA) return { ref: 'sun', pos: legPos(p, t) };
      const M = (p.n * (t - tA) / 1000) % (2 * Math.PI);
      const [x, y] = kepler2D(p.a, p.e, M + Math.PI * 1.02);
      const e1 = norm([0.2, 0, 0.98]); // nearly polar orbit
      return { ref: 'jupiter', pos: add(scale(e1, x), [0, y, 0]) };
    }
    case 'earth-orbit': {
      const r = 6371 + p.alt, P = 2 * Math.PI * Math.sqrt(r ** 3 / 398600.4418);
      const th = 2 * Math.PI * ((t - p.t0) / 1000 / P % 1), i = p.inc * DEG, O = p.node * DEG;
      const xo = r * Math.cos(th), yo = r * Math.sin(th);
      const eq = [xo * Math.cos(O) - yo * Math.cos(i) * Math.sin(O), xo * Math.sin(O) + yo * Math.cos(i) * Math.cos(O), yo * Math.sin(i)];
      return { ref: 'earth', pos: eqToEcl(eq) };
    }
    case 'l2': {
      const E = sunHelio || [AU, 0, 0], u = norm(E), z = [0, 0, 1], e2 = norm(cross(z, u));
      const L2 = scale(u, 1.5e6);
      const tA = D(p.arrive);
      if (t < tA) return { ref: 'earth', pos: scale(L2, (t - p.t0) / (tA - p.t0)) };
      const ph = 2 * Math.PI * (t - tA) / (178 * 86400000);
      return { ref: 'earth', pos: add(L2, add(scale(e2, 8.0e5 * Math.sin(ph)), scale(z, 2.5e5 * Math.cos(ph)))) };
    }
  }
  return null;
}

// Sampled heliocentric path from launch until arrival/now, for drawing (Float32, relative to the Sun).
export function probePath(p, tEnd) {
  prepare(p);
  if (p.kind === 'hyperbolic') { // the whole flyby, out to about 60 AU on both sides
    const N = 720, out = new Float32Array(N * 3), k = p.hyp, Hm = Math.acosh((60 * AU / -k.a + 1) / k.e);
    for (let j = 0; j < N; j++) {
      const H = -Hm + 2 * Hm * j / (N - 1), t = k.tp + (k.e * Math.sinh(H) - H) / k.n * 1000, q = hypPos(k, t);
      out[j * 3] = q[0]; out[j * 3 + 1] = q[2]; out[j * 3 + 2] = -q[1];
    }
    return out;
  }
  if (p.kind === 'kepler-elements') { // the whole orbit around the Sun, one revolution centred on now
    const N = 720, out = new Float32Array(N * 3), P = 2 * Math.PI / p.kep.n * 1000;
    for (let k = 0; k < N; k++) { const q = keplerElemPos(p, tEnd + P * (k / (N - 1) - 0.5)); out[k * 3] = q[0]; out[k * 3 + 1] = q[2]; out[k * 3 + 2] = -q[1]; }
    return out;
  }
  if (!p.wp) return null;
  const tA = p.kind === 'jupiter-orbit' ? D(p.legs[p.legs.length - 1][1]) : tEnd;
  const t1 = Math.min(tEnd, tA);
  if (t1 <= p.t0) return null;
  const N = 720, out = new Float32Array(N * 3);
  for (let k = 0; k < N; k++) {
    const t = p.t0 + (t1 - p.t0) * (k / (N - 1)) ** 1.0;
    const q = legPos(p, t);
    out[k * 3] = q[0]; out[k * 3 + 1] = q[2]; out[k * 3 + 2] = -q[1]; // three.js axes
  }
  return out;
}

// ---------------------------------------------------------------- 3D models
// Built in metres from published dimensions and drawings, then scaled so that 1 unit = the body radius.
// Surfaces use procedural textures whose UVs are scaled to metres, so a blanket seam, a solar cell or a
// truss bay has its real size on every part. Static parts are merged per material (a few draw calls per
// spacecraft); parts that move (ISS solar-array joints, Hubble's arrays) stay separate and track the Sun.

function canvasTex(w, h, draw) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function rngs(seed) { let x = seed; return () => ((x = (x * 16807) % 2147483647) / 2147483647); }
function foilTex(base, hi, lo, seed, seams = true) { // crinkled multi-layer insulation
  return canvasTex(512, 512, (g, w, h) => {
    const R = rngs(seed);
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let k = 0; k < 1400; k++) {
      const x = R() * w, y = R() * h, a = R() * Math.PI, l = 6 + R() * 34, t = 1.5 + R() * 7;
      g.save(); g.translate(x, y); g.rotate(a); g.globalAlpha = 0.14 + R() * 0.32;
      g.fillStyle = R() < 0.5 ? hi : lo; g.beginPath(); g.ellipse(0, 0, l, t, 0, 0, 7); g.fill(); g.restore();
    }
    if (!seams) return;
    g.globalAlpha = 0.55; g.strokeStyle = lo; g.lineWidth = 3; // blanket seams and tape
    for (const y of [0, h / 2]) { g.beginPath(); g.moveTo(0, y + 1); g.lineTo(w, y + 1); g.stroke(); }
    for (const x of [0, w / 2]) { g.beginPath(); g.moveTo(x + 1, 0); g.lineTo(x + 1, h); g.stroke(); }
    g.globalAlpha = 0.35; g.fillStyle = hi;
    for (let k = 0; k < 24; k++) g.fillRect(R() * w, R() * h, 10, 10); // velcro tabs
  });
}
function cellTex(cell, gap, frame, nx, ny, sheen) { // solar array: cells on a substrate, framed into panels
  return canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = frame; g.fillRect(0, 0, w, h);
    const cw = w / nx, ch = h / ny;
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const gr = g.createLinearGradient(i * cw, j * ch, i * cw + cw, j * ch + ch);
      gr.addColorStop(0, cell[0]); gr.addColorStop(0.55, cell[1]); gr.addColorStop(1, cell[2]);
      g.fillStyle = gr; g.fillRect(i * cw + gap, j * ch + gap, cw - 2 * gap, ch - 2 * gap);
      g.strokeStyle = sheen; g.lineWidth = 1; // bus bars
      for (let k = 1; k < 3; k++) { g.beginPath(); g.moveTo(i * cw + gap, j * ch + k * ch / 3); g.lineTo(i * cw + cw - gap, j * ch + k * ch / 3); g.stroke(); }
    }
  });
}
let TEX = null;
function tex() {
  if (TEX) return TEX;
  TEX = {
    chart: canvasTex(256, 64, (g, w, h) => { ['#ffffff', '#c8c8c8', '#808080', '#303030', '#d02020', '#20a040', '#2040d0', '#e0c020'].forEach((c, k) => { g.fillStyle = c; g.fillRect(k * w / 8, 0, w / 8, h); }); }), // Venera colour target
    gold: foilTex('#b08332', '#f2d184', '#6b4612', 7),
    black: foilTex('#1c1d21', '#50535b', '#060607', 11),
    silver: foilTex('#c3c7cd', '#f7f9fb', '#959aa2', 13),
    whiteMli: foilTex('#d9dbdc', '#ffffff', '#9c9fa3', 17), // beta-cloth / silver Teflon
    kapton: foilTex('#a87632', '#e0ad5c', '#5c3a12', 19, false),
    shield: foilTex('#b9aec9', '#ece6f6', '#6d6283', 23, false), // JWST: aluminised, silicon-doped Kapton
    // blue silicon cells (generic probes); ISS legacy arrays look amber-brown; iROSA cells are near black
    cells: cellTex(['#1c2d6e', '#0f1a44', '#283c8f'], 3, '#b9bcc4', 8, 8, 'rgba(210,220,240,0.35)'),
    issCells: cellTex(['#5e4524', '#3d2b14', '#7d5e33'], 2, '#25231f', 4, 16, 'rgba(255,225,180,0.18)'),
    irosa: cellTex(['#141a2a', '#0a0e18', '#1d2740'], 2, '#8c8f96', 6, 10, 'rgba(180,190,220,0.25)'),
    dish: canvasTex(512, 512, (g, w, h) => {
      g.fillStyle = '#eceeef'; g.fillRect(0, 0, w, h);
      const R = rngs(3);
      for (let k = 0; k < 4000; k++) { g.fillStyle = `rgba(${R() < 0.5 ? '255,255,255' : '150,150,160'},0.08)`; g.fillRect(R() * w, R() * h, 2, 2); }
      g.strokeStyle = 'rgba(120,125,135,0.5)'; g.lineWidth = 3; // ribs (lathe u = angle)
      for (let k = 0; k < 16; k++) { const x = k * w / 16; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
      g.lineWidth = 2; for (const y of [0.35, 0.7]) { g.beginPath(); g.moveTo(0, y * h); g.lineTo(w, y * h); g.stroke(); }
    }),
    mmod: canvasTex(512, 512, (g, w, h) => { // US / ESA / JAXA modules: debris-shield panels, bolts, handrails
      const R = rngs(29);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
        const v = 212 + (R() * 26 | 0);
        g.fillStyle = `rgb(${v},${v + 1},${v + 3})`; g.fillRect(i * 128, j * 128, 128, 128);
        g.strokeStyle = 'rgba(80,84,92,0.7)'; g.lineWidth = 2; g.strokeRect(i * 128 + 1, j * 128 + 1, 126, 126);
        g.fillStyle = 'rgba(90,92,100,0.6)';
        for (let k = 0; k < 4; k++) for (let l = 0; l < 4; l++) g.fillRect(i * 128 + 8 + k * 37, j * 128 + 8 + l * 37, 3, 3);
      }
      g.fillStyle = 'rgba(214,170,40,0.9)'; // yellow handrails
      for (let k = 0; k < 3; k++) g.fillRect(R() * 400, R() * 480, 90, 5);
      g.fillStyle = 'rgba(60,62,70,0.6)'; for (let k = 0; k < 12; k++) g.fillRect(R() * w, R() * h, 8 + R() * 24, 6 + R() * 12);
    }),
    ru: canvasTex(512, 512, (g, w, h) => { // Russian modules: quilted white thermal blankets
      const R = rngs(31);
      g.fillStyle = '#d6d8d2'; g.fillRect(0, 0, w, h);
      for (let k = 0; k < 900; k++) { g.globalAlpha = 0.12; g.fillStyle = R() < 0.5 ? '#ffffff' : '#8d918b'; g.beginPath(); g.ellipse(R() * w, R() * h, 10 + R() * 26, 3 + R() * 6, R() * 3, 0, 7); g.fill(); }
      g.globalAlpha = 0.5; g.strokeStyle = '#8a8d86'; g.lineWidth = 2;
      for (let k = 0; k <= 8; k++) { g.beginPath(); g.moveTo(0, k * 64); g.lineTo(w, k * 64); g.stroke(); }
      for (let k = 0; k <= 4; k++) { g.beginPath(); g.moveTo(k * 128, 0); g.lineTo(k * 128, h); g.stroke(); }
      g.globalAlpha = 0.8; g.fillStyle = '#3d4140'; for (let k = 0; k < 10; k++) g.fillRect(R() * w, R() * h, 12 + R() * 30, 8 + R() * 14);
    }),
    radiator: canvasTex(256, 256, (g, w, h) => { // white radiator panels with flow tubes
      g.fillStyle = '#eef0f1'; g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(150,155,160,0.55)'; g.lineWidth = 1;
      for (let k = 0; k < 32; k++) { g.beginPath(); g.moveTo(k * 8 + 4, 0); g.lineTo(k * 8 + 4, h); g.stroke(); }
      g.strokeStyle = 'rgba(90,95,100,0.8)'; g.lineWidth = 4; g.strokeRect(0, 0, w, h);
    }),
    lattice: canvasTex(256, 256, (g, w, h) => { // one square truss bay: frame and X bracing (alpha)
      g.clearRect(0, 0, w, h); g.strokeStyle = '#cfd2d6'; g.lineCap = 'round';
      g.lineWidth = 16; g.strokeRect(8, 8, w - 16, h - 16);
      g.lineWidth = 7; g.beginPath(); g.moveTo(10, 10); g.lineTo(w - 10, h - 10); g.moveTo(w - 10, 10); g.lineTo(10, h - 10); g.stroke();
    }),
    // ---- Mars surface craft and the Roadster
    tread: canvasTex(2048, 256, (g, w, h) => { // aluminium wheel skin: 24 chevron grousers around the rim (u = around, v = across)
      g.fillStyle = '#9da1a6'; g.fillRect(0, 0, w, h);
      const R = rngs(41); for (let k = 0; k < 9000; k++) { g.fillStyle = `rgba(${R() < 0.5 ? '255,250,240' : '60,50,40'},0.07)`; g.fillRect(R() * w, R() * h, 3, 2); }
      g.strokeStyle = '#4b4e53'; g.lineWidth = 10; g.lineCap = 'round';
      for (let k = 0; k < 24; k++) { const x = (k + 0.5) * w / 24; g.beginPath(); g.moveTo(x - 22, 8); g.lineTo(x + 18, h / 2); g.lineTo(x - 22, h - 8); g.stroke(); }
      g.fillStyle = 'rgba(176,112,70,0.35)'; for (let k = 0; k < 700; k++) g.fillRect(R() * w, R() * h, 4 + R() * 14, 2 + R() * 6); // Martian dust
    }),
    deck: canvasTex(512, 512, (g, w, h) => { // white-painted deck panels with seams, rivets and a film of red dust
      const R = rngs(43);
      g.fillStyle = '#ddd6cb'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { const v = 214 + (R() * 18 | 0); g.fillStyle = `rgb(${v},${v - 6},${v - 16})`; g.fillRect(i * 256 + 2, j * 256 + 2, 252, 252); }
      g.strokeStyle = 'rgba(70,62,54,0.7)'; g.lineWidth = 2; for (let k = 0; k <= 2; k++) { g.beginPath(); g.moveTo(k * 256, 0); g.lineTo(k * 256, h); g.moveTo(0, k * 256); g.lineTo(w, k * 256); g.stroke(); }
      g.fillStyle = 'rgba(80,70,60,0.75)'; for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) for (let k = 0; k < 8; k++) { g.fillRect(i * 256 + 8 + k * 31, j * 256 + 6, 3, 3); g.fillRect(i * 256 + 8 + k * 31, j * 256 + 246, 3, 3); }
      g.fillStyle = 'rgba(170,100,60,0.12)'; for (let k = 0; k < 2500; k++) { g.beginPath(); g.arc(R() * w, R() * h, 1 + R() * 5, 0, 7); g.fill(); }
    }),
    cloth: canvasTex(256, 256, (g, w, h) => { // spacesuit fabric with seams
      const R = rngs(47); g.fillStyle = '#e9e9e7'; g.fillRect(0, 0, w, h);
      for (let k = 0; k < 4000; k++) { g.fillStyle = `rgba(${R() < 0.5 ? '255,255,255' : '120,120,125'},0.08)`; g.fillRect(R() * w, R() * h, 2, 2); }
      g.strokeStyle = 'rgba(110,110,118,0.5)'; g.lineWidth = 2; for (const y of [60, 140, 210]) { g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(80, y + 10, 170, y - 10, w, y); g.stroke(); }
    }),
    soyuz: foilTex('#6f7560', '#a2a88f', '#3c4033', 37), // green-grey screen-vacuum insulation
    window: canvasTex(64, 64, (g, w, h) => { g.fillStyle = '#05070b'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(120,150,190,0.35)'; g.fillRect(6, 6, 20, 52); }),
  };
  return TEX;
}

// a faint environment so metals and foils show their sheen instead of rendering black
let ENV = null;
function envMap() {
  if (ENV) return ENV;
  const face = (top, bottom, glow) => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g = cv.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 64); gr.addColorStop(0, top); gr.addColorStop(1, bottom);
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    if (glow) { const r = g.createRadialGradient(32, 32, 0, 32, 32, 34); r.addColorStop(0, glow); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); }
    return cv;
  };
  const side = face('#3a3e46', '#1a1c21');
  ENV = new THREE.CubeTexture([side, side, face('#4d525c', '#4d525c', 'rgba(140,150,170,0.5)'), face('#121318', '#121318'), side, side]);
  ENV.colorSpace = THREE.SRGBColorSpace; ENV.needsUpdate = true;
  return ENV;
}

const MAT = {};
function mat(name) {
  if (MAT[name]) return MAT[name];
  const T = tex();
  const spec = {
    gold: { map: T.gold, metalness: 0.6, roughness: 0.42 },
    kapton: { map: T.kapton, metalness: 0.55, roughness: 0.4 },
    black: { map: T.black, metalness: 0.25, roughness: 0.6 },
    silver: { map: T.silver, metalness: 0.55, roughness: 0.38 },
    whiteMli: { map: T.whiteMli, metalness: 0.15, roughness: 0.55 },
    alu: { color: 0xc6cad0, metalness: 0.7, roughness: 0.35 },
    white: { map: T.mmod, metalness: 0.1, roughness: 0.6 },
    mmod: { map: T.mmod, metalness: 0.2, roughness: 0.55 },
    hst: { map: T.mmod, metalness: 0.55, roughness: 0.32 }, // Hubble: silvered Teflon FOSR panels
    ru: { map: T.ru, metalness: 0.05, roughness: 0.7 },
    soyuz: { map: T.soyuz, metalness: 0.1, roughness: 0.7 },
    radiator: { map: T.radiator, metalness: 0.05, roughness: 0.5 },
    dish: { map: T.dish, metalness: 0.05, roughness: 0.55 },
    dark: { color: 0x2f3238, metalness: 0.45, roughness: 0.55 },
    grey: { color: 0x8a8e95, metalness: 0.4, roughness: 0.5 },
    rtg: { color: 0x4a4a4c, metalness: 0.55, roughness: 0.5 },
    panel: { map: T.cells, metalness: 0.35, roughness: 0.3 },
    issPanel: { map: T.issCells, metalness: 0.3, roughness: 0.35 },
    irosa: { map: T.irosa, metalness: 0.2, roughness: 0.45 },
    panelBack: { color: 0xd8d9d4, metalness: 0.1, roughness: 0.7 },
    shield: { map: T.shield, metalness: 0.75, roughness: 0.22 },
    mirror: { color: 0xf0c060, metalness: 1, roughness: 0.1 },
    truss: { map: T.lattice, metalness: 0.5, roughness: 0.45, alphaTest: 0.5 },
    window: { map: T.window, metalness: 0.6, roughness: 0.15 },
    glass: { color: 0x9fb3c7, metalness: 0.2, roughness: 0.9, transparent: true, opacity: 0.55 },
    tps: { color: 0xf4f3ef, metalness: 0, roughness: 0.9 }, // Parker's white alumina-coated heat shield
    carbon: { color: 0x1a1a1c, metalness: 0.2, roughness: 0.8 },
    tread: { map: T.tread, metalness: 0.75, roughness: 0.4 },
    deck: { map: T.deck, metalness: 0.15, roughness: 0.6 },
    rover: { color: 0xe6ddd0, metalness: 0.1, roughness: 0.62 }, // white paint with a film of Martian dust
    ti: { color: 0x9a9894, metalness: 0.8, roughness: 0.35 },
    lens: { color: 0x07080a, metalness: 0.9, roughness: 0.12 },
    orange: { color: 0xc46a2a, metalness: 0.2, roughness: 0.6 },
    paint: { color: 0xa0101a, metalness: 0.55, roughness: 0.22 }, // Roadster: Multi-Coat Red
    tire: { color: 0x141414, metalness: 0.05, roughness: 0.92 },
    chrome: { color: 0xe6e6e6, metalness: 1, roughness: 0.08 },
    seat: { color: 0x1b1b1d, metalness: 0.1, roughness: 0.7 },
    carGlass: { color: 0x14181c, metalness: 0.4, roughness: 0.05, transparent: true, opacity: 0.45 },
    suit: { map: T.cloth, metalness: 0.02, roughness: 0.8 },
    visor: { color: 0x1a1410, metalness: 1, roughness: 0.06 },
    stage: { color: 0xeff0f0, metalness: 0.2, roughness: 0.45 },
    niobium: { color: 0x3b3a3c, metalness: 0.85, roughness: 0.35 },
    venera: { color: 0xd8d4ca, metalness: 0.35, roughness: 0.5 },
    veneraChart: { map: T.chart, metalness: 0.1, roughness: 0.6 },
    pvShell: { color: 0x5a4632, metalness: 0.1, roughness: 0.8 },
    oumu: { color: 0x8a5a44, metalness: 0.05, roughness: 0.95 }, // reddish, like organics cooked by cosmic rays
    nucleus: { color: 0x4a4744, metalness: 0.02, roughness: 0.95 },
  }[name];
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, ...spec, side: THREE.DoubleSide, envMap: envMap(), envMapIntensity: 0.55 });
  const base = spec.color ?? 0xffffff;
  m.emissive = new THREE.Color(base === 0xffffff ? 0x888888 : base).multiplyScalar(name === 'radiator' || name === 'tps' ? 0.28 : 0.1); // faint fill (earthshine): the night side still reads
  if (spec.map) m.emissiveMap = spec.map;
  return (MAT[name] = m);
}

// ---- primitives with UVs in metres (t = metres per texture tile)
function uvScale(geo, su, sv) { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv); return geo; }
function box(w, h, d, m, t = 2) {
  const geo = new THREE.BoxGeometry(w, h, d), uv = geo.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, uv.getX(i) * dims[f][0] / t, uv.getY(i) * dims[f][1] / t); }
  return new THREE.Mesh(geo, mat(m));
}
function cyl(r1, r2, h, m, seg = 24, open = false, t = 2) {
  const geo = new THREE.CylinderGeometry(r1, r2, h, seg, 1, open);
  return new THREE.Mesh(uvScale(geo, Math.max(1, Math.round(Math.PI * (r1 + r2) / t)), Math.max(0.25, h / t)), mat(m));
}
const sph = (r, m, ws = 24, hs = 16, t = 2) => new THREE.Mesh(uvScale(new THREE.SphereGeometry(r, ws, hs), Math.max(1, Math.round(2 * Math.PI * r / t)), Math.max(0.5, Math.PI * r / t)), mat(m));
function dish(r, depth, m = 'dish', seg = 48) { // paraboloid opening towards +y
  const pts = []; for (let k = 0; k <= 16; k++) { const x = r * k / 16; pts.push(new THREE.Vector2(x, depth * (x / r) ** 2)); }
  return new THREE.Mesh(new THREE.LatheGeometry(pts, seg), mat(m));
}
function poly(pts, depth, m, t = 2) { // flat prism: outline in the x-z plane, thickness along +y
  const s = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const geo = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2); uvScale(geo, 1 / t, 1 / t);
  return new THREE.Mesh(geo, mat(m));
}
const at = (o, x, y, z, rx = 0, ry = 0, rz = 0) => { o.position.set(x, y, z); o.rotation.set(rx, ry, rz); return o; };
const cx = (r1, r2, h, m, seg, open, t) => { const c = cyl(r1, r2, h, m, seg, open, t); c.geometry.rotateZ(-Math.PI / 2); return c; }; // axis along +x
const cz = (r1, r2, h, m, seg, open, t) => { const c = cyl(r1, r2, h, m, seg, open, t); c.geometry.rotateX(Math.PI / 2); return c; }; // axis along +z
function rod(a, b, r, m = 'dark', seg = 6) { // a straight strut from point a to point b
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), L = A.distanceTo(B);
  const c = cyl(r, r, L, m, seg); c.position.copy(A).add(B).multiplyScalar(0.5);
  c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
  return c;
}
function grp(...kids) { const g = new THREE.Group(); for (const k of kids) g.add(k); return g; }
function finnedRTG(len, r, fins = 6) { // GPHS / MHW radioisotope generator: cylinder with radiator fins
  const g = grp(cyl(r, r, len, 'rtg', 16));
  for (let k = 0; k < fins; k++) { const a = k * 2 * Math.PI / fins; g.add(at(box(0.012, len * 0.96, r * 1.1, 'rtg'), Math.cos(a) * r * 1.4, 0, Math.sin(a) * r * 1.4, 0, -a, 0)); }
  g.add(at(cyl(r * 0.7, r * 0.7, 0.04, 'dark', 16), 0, len / 2 + 0.02, 0));
  return g;
}
// a solar panel lying in the x-z plane, cells on +y, a white back on -y
function panel(w, l, cells = 'panel', t = 1.2, back = 'panelBack') {
  const g = new THREE.Group();
  g.add(at(box(w, 0.012, l, cells, t), 0, 0.012, 0));
  g.add(at(box(w, 0.012, l, back, 4), 0, -0.006, 0));
  return g;
}
// lattice truss box: see-through bays plus an inner utility core
function truss(len, w, h, core = 'grey') {
  const g = new THREE.Group();
  g.add(box(len, h, w, 'truss', h));
  g.add(box(len * 0.98, h * 0.35, w * 0.35, core, 3));
  return g;
}

// ---------------------------------------------------------------- spacecraft
function voyager(g) { // bus: 10-sided ring 1.78 m across, 0.47 m tall; HGA 3.66 m; RTG boom; science boom; 13 m magnetometer boom
  g.add(cyl(0.89, 0.89, 0.47, 'silver', 10));
  for (let k = 0; k < 10; k++) { // electronics bays: alternating black and gold blankets, louvers on two
    const a = (k + 0.5) * Math.PI / 5, p = box(0.53, 0.44, 0.03, k % 3 === 0 ? 'gold' : 'black', 0.6);
    g.add(at(p, Math.cos(a) * 0.86, 0, Math.sin(a) * 0.86, 0, Math.PI / 2 - a, 0));
    if (k === 4 || k === 7) for (let l = 0; l < 6; l++) g.add(at(box(0.07, 0.36, 0.005, 'alu'), Math.cos(a) * 0.885 + Math.sin(a) * (l - 2.5) * 0.08, 0, Math.sin(a) * 0.885 - Math.cos(a) * (l - 2.5) * 0.08, 0, Math.PI / 2 - a, 0));
  }
  const rec = cyl(0.155, 0.155, 0.012, 'mirror', 32); rec.rotation.z = Math.PI / 2; rec.position.set(0.905, 0, 0.12); g.add(rec); // the Golden Record
  g.add(at(sph(0.36, 'silver'), 0, -0.25, 0)); // hydrazine tank below the bus
  g.add(at(cyl(0.12, 0.05, 0.25, 'dark', 12), 0, -0.6, 0));
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + 0.4; g.add(at(cyl(0.03, 0.05, 0.12, 'dark', 8), Math.cos(a) * 0.7, -0.29, Math.sin(a) * 0.7)); } // thrusters
  g.add(at(cyl(0.62, 0.78, 0.24, 'dark', 10, true), 0, 0.35, 0)); // dish support cone
  const d = dish(1.83, 0.5); d.position.y = 0.45; g.add(d);
  g.add(at(cyl(1.83, 1.83, 0.04, 'dish', 48, true), 0, 0.97, 0)); // dish rim
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + 0.785; g.add(rod([Math.cos(a) * 1.3, 0.72, Math.sin(a) * 1.3], [0, 1.65, 0], 0.014, 'alu')); } // subreflector quadripod
  g.add(at(cyl(0.22, 0.14, 0.1, 'alu', 16), 0, 1.66, 0)); // subreflector
  g.add(at(cyl(0.05, 0.05, 0.62, 'dish', 12), 0, 0.85, 0)); // X/S-band feed horn
  g.add(at(cyl(0.11, 0.08, 0.12, 'dish', 16), 0, 1.78, 0)); // low-gain antenna on top
  // RTG boom (-x): three MHW-RTGs end to end on a truss
  g.add(rod([-0.85, -0.05, 0.12], [-3.3, -0.2, 0.12], 0.025, 'alu')); g.add(rod([-0.85, -0.05, -0.12], [-3.3, -0.2, -0.12], 0.025, 'alu'));
  for (let k = 0; k < 3; k++) { const r = finnedRTG(0.5, 0.2, 6); r.rotation.z = Math.PI / 2; r.position.set(-1.7 - k * 0.56, -0.2, 0); g.add(r); }
  // science boom (+x): cosmic-ray and LECP instruments, then the scan platform
  g.add(rod([0.85, -0.05, -0.15], [3.1, -0.15, -0.55], 0.04, 'alu')); g.add(rod([0.85, -0.05, 0.15], [3.1, -0.15, -0.35], 0.03, 'alu'));
  g.add(at(box(0.45, 0.42, 0.42, 'gold', 0.6), 1.55, -0.1, -0.2)); // CRS
  g.add(at(cyl(0.16, 0.16, 0.35, 'black', 16), 2.1, 0.12, -0.3)); // LECP drum
  const sp = new THREE.Group(); sp.position.set(3.1, -0.2, -0.5); // scan platform
  sp.add(box(0.5, 0.36, 0.45, 'black', 0.6));
  sp.add(at(cz(0.1, 0.1, 0.95, 'whiteMli', 16), 0.12, 0.12, 0.55)); // narrow-angle camera
  sp.add(at(cz(0.075, 0.075, 0.5, 'whiteMli', 16), -0.14, 0.1, 0.38)); // wide-angle camera
  sp.add(at(box(0.28, 0.26, 0.4, 'gold', 0.6), 0.05, -0.32, 0.1)); // IRIS / UVS / PPS
  sp.add(at(cz(0.25, 0.25, 0.2, 'silver', 20), -0.1, -0.3, 0.42)); // IRIS 0.5 m telescope
  g.add(sp);
  // 13 m Astromast magnetometer boom: a slim triangular lattice, sensors at 6 m and at the tip
  const m0 = new THREE.Vector3(0.1, -0.1, 0.85), m1 = new THREE.Vector3(-2.6, -0.2, 12.9);
  for (let k = 0; k < 3; k++) { const a = k * 2.094, o = new THREE.Vector3(Math.cos(a) * 0.1, Math.sin(a) * 0.1, 0); g.add(rod(m0.clone().add(o).toArray(), m1.clone().add(o).toArray(), 0.008, 'glass', 3)); }
  for (let k = 0; k <= 30; k++) { const p = m0.clone().lerp(m1, k / 30); g.add(at(cyl(0.11, 0.11, 0.01, 'dark', 3), p.x, p.y, p.z, Math.PI / 2, 0, 0)); }
  for (const f of [0.47, 1]) { const p = m0.clone().lerp(m1, f); g.add(at(box(0.14, 0.14, 0.14, 'whiteMli', 0.3), p.x, p.y, p.z)); }
  // two 10 m plasma-wave / planetary-radio antennas in a V
  g.add(rod([0.3, -0.24, -0.6], [6.0, -3.0, -7.0], 0.007, 'alu', 4));
  g.add(rod([-0.3, -0.24, -0.6], [-6.0, -3.0, -7.0], 0.007, 'alu', 4));
}
function pioneer(g) { // hexagonal bus 1.42 m, 0.36 m deep, with an instrument bay; HGA 2.74 m; two RTG trusses; 6.6 m magnetometer boom
  g.add(cyl(0.71, 0.71, 0.36, 'gold', 6));
  g.add(at(cyl(0.38, 0.38, 0.36, 'gold', 6), 0, 0, 0.92)); // instrument compartment
  g.add(at(box(0.6, 0.34, 0.5, 'gold', 0.6), 0, 0, 0.6));
  for (let k = 0; k < 8; k++) g.add(at(box(0.05, 0.3, 0.005, 'alu'), -0.25 + k * 0.07, 0, -0.62)); // thermal louvres
  g.add(at(sph(0.21, 'silver'), 0, -0.16, 0)); // hydrazine tank
  g.add(at(cyl(0.5, 0.65, 0.18, 'dark', 12, true), 0, 0.27, 0));
  const d = dish(1.37, 0.46); d.position.y = 0.3; g.add(d);
  g.add(at(cyl(1.37, 1.37, 0.04, 'dish', 48, true), 0, 0.76, 0));
  for (let k = 0; k < 3; k++) { const a = k * 2.094 + 0.5; g.add(rod([Math.cos(a) * 1.1, 0.6, Math.sin(a) * 1.1], [0, 1.3, 0], 0.012, 'alu')); }
  g.add(at(cyl(0.1, 0.06, 0.25, 'dish', 12), 0, 1.3, 0)); // medium-gain feed
  g.add(at(cyl(0.035, 0.035, 0.9, 'alu', 8), 0, 0.9, 0));
  for (const a of [2.35, 3.95]) { // SNAP-19 RTG pairs on 3 m trusses
    const c = Math.cos(a), s = Math.sin(a), e = [c * 3, -0.1, s * 3];
    g.add(rod([c * 0.6 - s * 0.15, -0.1, s * 0.6 + c * 0.15], e, 0.022, 'alu')); g.add(rod([c * 0.6 + s * 0.15, -0.1, s * 0.6 - c * 0.15], e, 0.022, 'alu'));
    for (const t of [0.72, 0.9]) { const r = finnedRTG(0.28, 0.16, 6); r.rotation.set(0, -a, Math.PI / 2); r.position.set(e[0] * t, -0.1, e[2] * t); g.add(r); }
  }
  g.add(rod([0.6, -0.1, 0.2], [6.6, -0.1, 0.5], 0.018, 'alu', 4)); // magnetometer boom
  g.add(at(box(0.14, 0.14, 0.14, 'whiteMli', 0.3), 6.6, -0.1, 0.5));
  g.add(at(box(0.15, 0.003, 0.23, 'mirror'), 0.45, -0.12, -0.67, 0, 0, Math.PI / 2)); // the Pioneer plaque on an antenna strut
}
function newHorizons(g) { // triangular bus 2.1 m × 2.7 m × 0.7 m in gold MLI; 2.1 m HGA; one GPHS-RTG; seven instruments
  g.add(at(poly([[-1.0, -1.35], [1.0, -1.1], [1.0, 1.1], [-1.0, 1.35], [-1.25, 0]].map(([x, z]) => [x * 0.95, z * 0.85]), 0.7, 'gold', 0.8), 0, -0.35, 0));
  g.add(at(cyl(0.62, 0.62, 0.72, 'black', 24), 0, 0, 0)); // central hydrazine tank adapter
  const d = dish(1.05, 0.32); d.position.y = 0.37; g.add(d);
  g.add(at(cyl(1.05, 1.05, 0.03, 'dish', 48, true), 0, 0.69, 0));
  for (let k = 0; k < 3; k++) { const a = k * 2.094 + 0.3; g.add(rod([Math.cos(a) * 0.75, 0.55, Math.sin(a) * 0.75], [0, 1.0, 0], 0.012, 'alu')); }
  g.add(at(cyl(0.15, 0.1, 0.1, 'alu', 16), 0, 1.02, 0)); // medium-gain / subreflector
  g.add(at(cyl(0.08, 0.08, 0.5, 'dish', 12), 0, 0.75, 0));
  // RTG on a titanium tripod off the +x corner
  g.add(rod([0.9, -0.2, 0.25], [1.6, -0.1, 0], 0.03, 'alu')); g.add(rod([0.9, -0.2, -0.25], [1.6, -0.1, 0], 0.03, 'alu')); g.add(rod([0.9, 0.2, 0], [1.6, -0.1, 0], 0.03, 'alu'));
  const r = finnedRTG(1.14, 0.21, 8); r.rotation.z = Math.PI / 2 - 0.15; r.position.set(2.15, -0.0, 0); g.add(r);
  g.add(at(cz(0.105, 0.105, 0.5, 'black', 20), -0.75, 0.05, 1.05)); // LORRI 20.8 cm telescope
  g.add(at(box(0.45, 0.3, 0.35, 'silver', 0.6), -0.2, 0.05, 1.12)); // Ralph
  g.add(at(box(0.3, 0.2, 0.35, 'gold', 0.6), 0.45, 0.1, 1.05)); // Alice
  g.add(at(cyl(0.16, 0.16, 0.12, 'alu', 20), 0.7, -0.2, -1.0, Math.PI / 2, 0, 0)); // SWAP
  g.add(at(box(0.18, 0.12, 0.18, 'black', 0.4), -0.9, -0.15, -0.9)); // PEPSSI
  g.add(at(box(0.46, 0.03, 0.3, 'white', 0.6), 0.2, -0.36, 0.95, 0, 0, 0)); // Student Dust Counter
  for (const [x, z] of [[0.95, 0.95], [-0.95, -1.0], [-1.1, 0.4]]) g.add(at(cyl(0.04, 0.06, 0.08, 'dark', 8), x, -0.4, z)); // thrusters
}
function parkerProbe(g) { // 2.3 m TPS (white, Sun-facing +y), hexagonal bus, water-cooled solar arrays, FIELDS antennas, mag boom
  g.add(at(cyl(1.15, 1.15, 0.115, 'tps', 48), 0, 1.45, 0)); // Thermal Protection System: 11.4 cm carbon foam
  g.add(at(cyl(1.13, 1.13, 0.02, 'carbon', 48), 0, 1.38, 0));
  for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; g.add(rod([Math.cos(a) * 0.8, 1.37, Math.sin(a) * 0.8], [Math.cos(a) * 0.55, 0.62, Math.sin(a) * 0.55], 0.025, 'carbon')); } // TPS struts
  g.add(at(cyl(0.55, 0.55, 1.1, 'black', 6), 0, 0.1, 0)); // bus in black MLI
  g.add(at(cyl(0.56, 0.56, 0.02, 'alu', 6), 0, 0.66, 0));
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + 0.4; g.add(at(box(0.85, 0.02, 0.6, 'radiator', 0.8), Math.cos(a) * 0.55, 0.85, Math.sin(a) * 0.55, 0, -a, 0.35)); } // cooling radiators (in shadow)
  for (const s of [-1, 1]) { // the two small arrays, mostly folded behind the shield near perihelion
    const w = panel(0.69, 1.12, 'panel', 0.35); w.position.set(s * 1.0, 0.35, 0); w.rotation.set(0, Math.PI / 2, s * 1.15); g.add(w);
    g.add(rod([s * 0.55, 0.3, 0], [s * 0.75, 0.45, 0], 0.03, 'alu'));
  }
  g.add(rod([0, -0.45, 0], [0, -3.3, 0], 0.018, 'carbon', 6)); // magnetometer boom
  for (const y of [-1.9, -2.6, -3.3]) g.add(at(box(0.1, 0.1, 0.1, 'whiteMli', 0.3), 0, y, 0));
  g.add(at(dish(0.3, 0.08), 0.42, -0.3, 0.35, Math.PI / 2, 0, 0)); // HGA (stowed)
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4; g.add(rod([Math.cos(a) * 1.0, 1.35, Math.sin(a) * 1.0], [Math.cos(a) * 3.0, 1.3, Math.sin(a) * 3.0], 0.008, 'alu', 4)); } // FIELDS niobium antennas, 2 m beyond the shield
  g.add(at(cyl(0.12, 0.12, 0.25, 'silver', 16), 0.15, 0.9, -0.45, 0.6, 0, 0)); // Solar Probe Cup peeking past the edge
}
function jwstScope(root) { // 21.2 × 14.2 m five-layer sunshield; 6.5 m primary of 18 gold beryllium hexagons
  const g = new THREE.Group(); g.rotation.x = Math.PI; root.add(g); // bus and array face the Sun (+y); optics on the cold side
  const outline = [[-10.6, 0], [-5.6, -7.1], [5.6, -7.1], [10.6, 0], [5.6, 7.1], [-5.6, 7.1]];
  for (let k = 0; k < 5; k++) { // layers spread wider at the edges than in the centre
    const s = 1 - k * 0.03, l = poly(outline.map(([x, z]) => [x * s, z * s]), 0.01, 'shield', 3);
    l.position.y = 0.15 + k * 0.3; g.add(l);
    if (k === 0) for (const [x, z] of outline) g.add(rod([x * 0.98, 0.1, z * 0.98], [x * 0.9, 1.5, z * 0.9], 0.04, 'black', 4)); // spreader-bar tips
  }
  for (const [a, b] of [[[-10.4, 0.1, 0], [10.4, 0.1, 0]], [[0, 0.1, -7], [0, 0.1, 7]]]) g.add(rod(a, b, 0.08, 'black', 6)); // booms under layer 1
  // spacecraft bus (sun side, below the shield), solar array, momentum trim flap, high-gain antenna
  g.add(at(box(2.0, 1.4, 2.0, 'black', 0.8), 0, -1.0, 0));
  g.add(at(box(2.02, 0.3, 2.02, 'gold', 0.8), 0, -0.25, 0));
  g.add(at(panel(2.5, 5.9, 'panel', 0.6), 0, -1.75, -4.2, Math.PI, 0, 0)); // single 5.9 m array, cells to the Sun
  g.add(rod([0, -1.6, -1.0], [0, -1.75, -1.3], 0.05, 'alu'));
  g.add(at(box(2.5, 0.02, 1.4, 'shield', 1), 0, -0.2, 8.0, -0.35, 0, 0)); // momentum flap
  const hga = dish(0.3, 0.1); hga.rotation.x = Math.PI; hga.position.set(0.7, -1.8, 0.7); g.add(hga);
  // deployable tower and the Optical Telescope Element on the cold side
  g.add(at(cyl(0.3, 0.3, 1.6, 'black', 12), 0, 2.4, -1.2));
  g.add(at(box(2.2, 2.4, 1.5, 'black', 0.8), 0, 4.0, -2.4)); // ISIM behind the primary
  g.add(at(box(6.0, 0.5, 2.0, 'black', 0.8), 0, 2.1, -1.6)); // backplane base
  const mirror = new THREE.Group(); const hexR = 0.76; // 1.32 m flat to flat
  for (let q = -2; q <= 2; q++) for (let r = -2; r <= 2; r++) {
    const s = -q - r; if (Math.max(Math.abs(q), Math.abs(r), Math.abs(s)) > 2 || (q === 0 && r === 0)) continue;
    const hx = cyl(hexR - 0.012, hexR - 0.012, 0.08, 'mirror', 6); hx.rotation.x = Math.PI / 2;
    hx.position.set(1.32 * (q + r / 2) * 0.99, 1.143 * r, -(Math.hypot(q + r / 2, r * 0.866) ** 2) * 0.06); mirror.add(hx); // slight concave
    const back = box(1.0, 1.0, 0.12, 'black', 1); back.position.copy(hx.position).add(new THREE.Vector3(0, 0, -0.12)); mirror.add(back);
  }
  mirror.position.set(0, 5.0, -1.2); mirror.rotation.x = 0.06; g.add(mirror);
  for (const s of [-1, 1]) g.add(rod([s * 2.6, 5.4, -1.0], [0, 5.3, 6.4], 0.05, 'black', 4)); // secondary-mirror support struts
  g.add(rod([0, 8.3, -1.1], [0, 5.3, 6.4], 0.05, 'black', 4));
  g.add(at(cz(0.37, 0.37, 0.12, 'mirror', 6), 0, 5.3, 6.4)); // 0.74 m secondary
  g.add(at(box(0.9, 0.9, 0.2, 'black', 1), 0, 5.3, 6.55));
  g.add(at(box(0.8, 0.8, 0.9, 'black', 1), 0, 5.1, -0.9)); // aft optics
  for (const s of [-1, 1]) g.add(at(box(0.6, 3.6, 0.05, 'shield', 1), s * 3.3, 3.2, -1.2)); // radiator wings beside the ISIM
}
function junoProbe(g) { // hexagonal bus 3.5 m, radiation vault, 2.5 m HGA, three arrays 8.9 × 2.65 m (20 m span), MWR antennas
  g.add(cyl(1.75, 1.75, 1.7, 'gold', 6));
  g.add(at(cyl(1.76, 1.76, 0.08, 'black', 6), 0, 0.85, 0));
  g.add(at(box(1.0, 0.85, 1.0, 'silver', 0.8), 0, 1.25, 0)); // titanium radiation vault (blanketed)
  g.add(at(cyl(0.5, 0.9, 0.5, 'dark', 12, true), 0, 1.55, 0));
  const d = dish(1.25, 0.32); d.position.y = 1.8; g.add(d);
  g.add(at(cyl(1.25, 1.25, 0.04, 'dish', 48, true), 0, 2.12, 0));
  g.add(at(cyl(0.08, 0.08, 0.5, 'dish', 12), 0, 2.2, 0));
  g.add(at(cyl(0.45, 0.6, 0.6, 'dark', 24), 0, -1.15, 0)); // Leros main engine
  g.add(at(cyl(0.3, 0.5, 0.6, 'alu', 24, true), 0, -1.55, 0));
  for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3 + Math.PI / 6; if (k % 2) g.add(at(box(1.4, 1.2, 0.05, 'white', 0.6), Math.cos(a) * 1.55, 0, Math.sin(a) * 1.55, 0, Math.PI / 2 - a, 0)); } // MWR patch arrays
  for (let k = 0; k < 3; k++) {
    const a = k * 2 * Math.PI / 3, arm = new THREE.Group(); arm.rotation.y = -a;
    arm.add(rod([1.5, 0, 0], [2.2, 0, 0], 0.08, 'alu'));
    const n = k === 0 ? 3 : 4;
    for (let s = 0; s < n; s++) arm.add(at(panel(2.06, 2.65, 'panel', 0.5), 3.3 + s * 2.1, 0, 0, 0, Math.PI / 2, 0));
    if (k === 0) { arm.add(at(box(1.6, 0.12, 0.9, 'whiteMli', 0.5), 10.4, 0, 0)); arm.add(at(box(0.3, 0.3, 0.3, 'black', 0.3), 11.0, 0.2, 0)); arm.add(at(box(0.3, 0.3, 0.3, 'black', 0.3), 9.9, 0.2, 0)); } // magnetometer boom with two optical benches
    g.add(arm);
  }
}

// ---- ISS (configuration of late 2026), x = starboard along the truss, y = nadir (towards Earth), z = forward (velocity)
// Pressurised modules: lengths/diameters from NASA/Roscosmos fact sheets. Integrated Truss Structure 109 m;
// eight legacy 35 × 11.6 m solar wings on four SARJ/BGA joints, each now carrying an 18.3 × 6 m iROSA;
// S1/P1 heat-rejection radiators; Canadarm2; visiting Crew Dragon, Cargo Dragon, Soyuz MS and two Progress MS.
function moduleZ(r, len, m = 'mmod', seg = 28) { // a pressurised cylinder along z with end cones / berthing rings
  const g = grp(cz(r, r, len, m, seg, false, 2.5));
  for (const s of [-1, 1]) g.add(at(cz(r * 0.98, r * 0.98, 0.12, 'grey', seg), 0, 0, s * (len / 2 - 0.3)));
  return g;
}
const moduleX = (r, len, m, seg) => { const g = moduleZ(r, len, m, seg); g.rotation.y = Math.PI / 2; return g; };
const moduleY = (r, len, m, seg) => { const g = moduleZ(r, len, m, seg); g.rotation.x = Math.PI / 2; return g; };
function soyuzMS(progress = false) { // along +z from its docking probe (z = 0): orbital module, descent module, service module
  const g = new THREE.Group();
  if (progress) {
    g.add(at(sph(1.1, 'soyuz', 20, 14), 0, 0, 1.15)); // cargo module (same shell as the orbital module)
    g.add(at(cz(1.1, 1.1, 1.6, 'soyuz', 20), 0, 0, 2.7)); // refuelling module
  } else {
    g.add(at(sph(1.12, 'soyuz', 20, 14), 0, 0, 1.15));
    g.add(at(cz(1.1, 1.08, 2.1, 'soyuz', 24), 0, 0, 3.1)); // descent module (bell)
  }
  g.add(at(cz(1.36, 1.36, 2.6, 'soyuz', 24), 0, 0, 5.4)); // service module
  g.add(at(cz(1.36, 1.2, 0.3, 'dark', 24), 0, 0, 6.85));
  g.add(at(cz(0.2, 0.2, 0.2, 'alu', 8), 0, 0, 0.05)); // probe
  for (const s of [-1, 1]) { // two solar wings, 10.6 m span
    g.add(rod([s * 1.36, 0, 5.4], [s * 1.9, 0, 5.4], 0.05, 'alu'));
    g.add(at(panel(3.8, 1.15, 'panel', 0.45), s * 3.85, 0, 5.4, Math.PI / 2, 0, 0));
  }
  g.add(at(dish(0.18, 0.06, 'dish', 16), 0, -1.2, 0.9, Math.PI, 0, 0)); // Kurs antenna
  return g;
}
function dragon(cargo = false) { // Crew/Cargo Dragon 2 along +z from its docking adapter
  const g = new THREE.Group();
  g.add(at(cz(0.55, 0.55, 0.3, 'alu', 20), 0, 0, 0.15)); // docking system
  g.add(at(cyl(0.9, 1.95, 2.9, 'whiteMli', 32, false, 3), 0, 0, 1.75, Math.PI / 2, 0, 0)); // capsule (cone towards the station)
  g.add(at(sph(0.85, 'whiteMli', 20, 10), 0, 0, 0.6)); // nose region under the open cone
  const nose = cyl(0.25, 0.85, 0.6, 'whiteMli', 24); nose.rotation.x = -0.4; nose.position.set(0, -1.3, 0.6); g.add(nose); // hinged nose cone, open
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + 0.6; g.add(at(box(0.35, 0.22, 0.4, 'dark', 0.4), Math.cos(a) * 1.25, Math.sin(a) * 1.25, 1.5)); } // SuperDraco pods
  if (!cargo) for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + 1.3; g.add(at(box(0.3, 0.3, 0.05, 'window', 0.3), Math.cos(a) * 1.2, Math.sin(a) * 1.2, 1.45, 0, 0, a)); }
  g.add(at(cz(1.95, 1.95, 0.3, 'carbon', 32), 0, 0, 3.35)); // PICA-X heat shield rim
  g.add(at(cz(1.85, 1.85, 2.7, 'whiteMli', 32, false, 3), 0, 0, 4.85)); // trunk
  const cells = cz(1.86, 1.86, 2.0, 'panel', 32, true, 0.5); cells.position.set(0, 0, 4.85); cells.geometry.scale(1, 1, 1); g.add(cells); // body-mounted cells
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; g.add(at(box(0.05, 0.9, 1.2, 'whiteMli', 0.6), Math.cos(a) * 2.2, Math.sin(a) * 2.2, 5.8, 0, 0, a + Math.PI / 2)); } // fins
  return g;
}
function issWing(cell = 'issPanel') { // one legacy solar array wing along +z from z = 0, plus its iROSA, cells on +y
  const w = new THREE.Group();
  w.add(at(box(1.3, 0.55, 1.6, 'whiteMli', 0.8), 0, 0, 1.2)); // blanket box (base)
  w.add(at(box(1.0, 0.45, 0.9, 'whiteMli', 0.8), 0, 0, 34.9)); // tip box
  w.add(at(box(0.9, 0.12, 33.2, 'truss', 0.9), 0, -0.25, 18.2)); // FASTMast
  w.add(at(box(0.25, 0.25, 33.2, 'grey', 4), 0, -0.25, 18.2));
  for (const s of [-1, 1]) {
    w.add(at(box(4.6, 0.02, 32.6, cell, 2.3), s * 3.0, 0, 18.2)); // two 4.6 m blankets
    w.add(at(box(4.6, 0.02, 32.6, 'kapton', 6), s * 3.0, -0.03, 18.2)); // amber Kapton back
    w.add(rod([s * 0.6, 0, 1.9], [s * 5.3, 0, 1.9], 0.03, 'alu', 4)); w.add(rod([s * 0.6, 0, 34.5], [s * 5.3, 0, 34.5], 0.03, 'alu', 4)); // tension bars
  }
  // IROSA: 18.3 × 6 m roll-out array on a mast-canister bracket, canted ~10° over the inner half of the wing
  const r = new THREE.Group(); r.position.set(0, 1.4, 2.4); r.rotation.x = -0.17;
  r.add(at(box(6.0, 0.02, 18.3, 'irosa', 1.0), 0, 0, 9.15));
  r.add(at(box(6.0, 0.02, 18.3, 'panelBack', 6), 0, -0.025, 9.15));
  for (const s of [-1, 1]) r.add(at(cz(0.09, 0.09, 18.3, 'carbon', 8), s * 3.05, -0.05, 9.15)); // rolled composite booms
  r.add(at(box(6.3, 0.4, 0.5, 'grey', 1), 0, -0.1, 0)); r.add(at(box(6.3, 0.2, 0.3, 'grey', 1), 0, -0.05, 18.3));
  w.add(r);
  w.add(rod([0, 0.2, 1.2], [0, 1.35, 2.4], 0.08, 'alu', 6)); w.add(rod([0.8, 0.2, 2.4], [0, 1.35, 2.4], 0.05, 'alu', 6));
  return w;
}
function issPVM(x, side) { // a photovoltaic module: integrated equipment assembly + two wings on beta gimbals + a PV radiator
  const g = new THREE.Group(); g.position.x = x;
  g.add(box(5.0, 3.4, 4.0, 'truss', 3.4)); g.add(box(4.6, 2.6, 3.4, 'grey', 2)); // IEA (batteries, DCSU, pumps)
  g.add(at(box(2.2, 3.0, 3.0, 'whiteMli', 1), 0, 0, 0));
  for (const dir of [-1, 1]) {
    g.add(at(cz(0.75, 0.75, 1.3, 'alu', 16), 0, 0, dir * 2.6)); // beta gimbal assembly
    const bga = new THREE.Group(); bga.position.set(0, 0, dir * 3.2); bga.userData.dyn = true; bga.userData.bga = true;
    const w = issWing(); if (dir < 0) w.rotation.y = Math.PI; bga.add(w);
    g.add(bga);
  }
  const pvr = new THREE.Group(); pvr.position.set(-side * 1.2, -1.8, 0); // PV radiator: 7 panels 13.6 × 3.1 m, edge-on to the Sun
  for (let k = 0; k < 7; k++) pvr.add(at(box(0.08, 1.9, 3.12, 'radiator', 3.1), 0, -1.0 - k * 1.95, 0));
  pvr.add(rod([0, 0, 0], [0, -14.6, 0], 0.07, 'alu', 6)); g.add(pvr);
  return g;
}
function issStation(g) {
  const T = -4.7; // truss centre-line height (zenith of Destiny), metres
  // ---------------- Integrated Truss Structure (S0, S1/P1, S3/P3, SARJ, S4/P4, S5/P5, S6/P6)
  g.add(at(truss(13.4, 4.6, 3.2, 'whiteMli'), 0, T, 0)); // S0 with its equipment
  for (const s of [-1, 1]) {
    g.add(at(truss(13.7, 4.4, 2.4), s * 13.55, T, 0)); // S1 / P1
    g.add(at(box(13.2, 0.06, 2.4, 'grey', 3), s * 13.55, T - 1.25, 0.9)); // mobile transporter rails / CETA
    g.add(at(truss(4.0, 4.6, 3.0), s * 22.5, T, 0)); // S3 / P3
    g.add(at(cx(1.65, 1.65, 1.2, 'alu', 24), s * 25.1, T, 0)); // Solar Alpha Rotary Joint
    g.add(at(cx(1.75, 1.75, 0.15, 'dark', 24), s * 25.1, T, 0));
    for (const yy of [-1, 1]) { // ExPRESS Logistics Carriers on S3/P3
      g.add(at(box(4.2, 0.35, 4.4, 'grey', 1.4), s * 22.0, T + yy * 2.0, 0));
      for (const [dx, dz, h, m] of [[-1.2, -1.2, 1.0, 'whiteMli'], [1.0, -0.8, 0.8, 'gold'], [-0.6, 1.3, 0.7, 'black'], [1.3, 1.2, 1.1, 'whiteMli']]) g.add(at(box(1.2, h, 1.3, m, 0.8), s * 22.0 + dx, T + yy * (2.2 + h / 2), dz));
    }
    // rotating outboard truss: SARJ-driven, carrying S4/S5/S6 with two PV modules
    const sarj = new THREE.Group(); sarj.position.set(0, T, 0); sarj.userData.dyn = true; sarj.userData.sarj = true;
    sarj.add(at(truss(15.8, 4.4, 3.0), s * 33.6, 0, 0)); // S4 / P4 (wings at ±32)
    sarj.add(at(truss(3.4, 3.0, 2.4), s * 42.9, 0, 0)); // S5 / P5 spacer
    sarj.add(at(truss(10.6, 4.4, 3.0), s * 49.2, 0, 0)); // S6 / P6 (truss end at ±54.5)
    sarj.add(issPVM(s * 32.0, s)); sarj.add(issPVM(s * 48.0, s));
    g.add(sarj);
    // S1/P1 heat-rejection radiators: three 23 m wings, edge-on, angled to nadir-aft
    const hrs = new THREE.Group(); hrs.position.set(s * 13.5, T + 1.3, -1.0); hrs.rotation.x = 0.55;
    for (let k = 0; k < 3; k++) for (let p = 0; p < 8; p++) hrs.add(at(box(3.2, 2.75, 0.07, 'radiator', 3.1), (k - 1) * 3.4, 1.5 + p * 2.85, 0));
    hrs.add(at(box(10.4, 0.6, 0.6, 'grey', 2), 0, 0.2, 0));
    g.add(hrs);
  }
  // AMS-02 on S3 (zenith)
  g.add(at(cyl(1.6, 1.6, 2.8, 'whiteMli', 24), 20.8, T - 3.2, -0.6)); g.add(at(box(3.6, 0.3, 3.6, 'radiator', 3.6), 20.8, T - 4.7, -0.6));
  // Canadarm2 on the mobile base system, Dextre parked on Destiny
  const mbs = [3.5, T + 0.5, 2.6];
  g.add(at(box(3.0, 1.2, 3.0, 'whiteMli', 1), mbs[0], mbs[1], mbs[2] + 0.6));
  g.add(rod([mbs[0], mbs[1] - 0.8, mbs[2] + 1.6], [mbs[0] + 4.5, mbs[1] - 6.0, mbs[2] + 5.5], 0.18, 'whiteMli', 12));
  g.add(rod([mbs[0] + 4.5, mbs[1] - 6.0, mbs[2] + 5.5], [mbs[0] + 9.5, mbs[1] - 2.0, mbs[2] + 10.5], 0.18, 'whiteMli', 12));
  g.add(at(sph(0.45, 'grey', 12, 8), mbs[0] + 4.5, mbs[1] - 6.0, mbs[2] + 5.5));
  // Z1 truss on Unity: CMGs, Ku-band dish on its boom
  g.add(at(box(4.2, 2.3, 3.8, 'truss', 2.3), 0, -3.4, -7.0)); g.add(at(box(3.6, 1.8, 3.2, 'whiteMli', 1), 0, -3.4, -7.0));
  g.add(rod([1.5, -4.0, -8.5], [3.0, -7.0, -10.5], 0.08, 'alu')); g.add(at(dish(1.0, 0.25), 3.0, -7.3, -10.5, Math.PI, 0, 0.5));
  g.add(rod([-1.5, -4.0, -8.5], [-2.2, -6.5, -9.0], 0.06, 'alu')); g.add(at(dish(0.45, 0.12), -2.2, -6.7, -9.0, Math.PI, 0, 0)); // S-band

  // ---------------- US orbital segment (z from -9.75 forward)
  g.add(moduleZ(2.15, 8.5)); // Destiny, 8.5 × 4.3 m, z −4.25…4.25
  g.add(at(box(0.6, 0.35, 0.6, 'window', 0.6), 0, 2.2, 1.0)); // nadir science window
  g.add(at(moduleZ(2.2, 7.2), 0, 0, 7.85)); // Harmony (Node 2)
  g.add(at(moduleX(2.25, 6.9), 5.65, 0, 7.85)); // Columbus (starboard)
  for (const [yy, zz] of [[-2.3, 6.6], [-2.3, 9.0], [2.3, 7.8]]) g.add(at(box(1.4, 0.5, 1.4, 'gold', 0.8), 7.4, yy, zz)); // Columbus external payloads
  g.add(at(moduleX(2.2, 11.2), -7.8, 0, 7.85)); // Kibo pressurised module (port)
  g.add(at(moduleY(2.2, 4.2), -6.0, -4.3, 7.85)); // Kibo logistics module (zenith)
  g.add(at(box(5.6, 1.0, 5.0, 'grey', 1.4), -16.2, 0.3, 7.85)); // JEM Exposed Facility
  for (const [dx, dz, h, m] of [[-1.8, -1.4, 1.1, 'gold'], [0.4, -1.5, 0.9, 'whiteMli'], [2.0, 1.3, 1.2, 'black'], [-1.2, 1.4, 1.0, 'whiteMli'], [0.8, 0.6, 0.7, 'gold']]) g.add(at(box(1.3, h, 1.4, m, 0.8), -16.2 + dx, -0.2 - h / 2, 7.85 + dz));
  g.add(rod([-11.5, -2.1, 9.8], [-13.5, -4.0, 9.0], 0.12, 'whiteMli', 8)); g.add(rod([-13.5, -4.0, 9.0], [-16.8, -2.4, 8.6], 0.12, 'whiteMli', 8)); // JEM-RMS
  g.add(at(cz(0.95, 1.2, 2.2, 'whiteMli', 20), 0, 0, 12.55)); // PMA-2 + IDA-2
  g.add(at(dragon(false), 0, 0, 13.65)); // Crew Dragon, forward port
  g.add(at(cyl(0.95, 1.2, 2.2, 'whiteMli', 20), 0, -3.3, 7.85)); // PMA-3 + IDA-3 (zenith)
  const cd = dragon(true); cd.rotation.x = Math.PI / 2; cd.position.set(0, -4.4, 7.85); g.add(cd); // Cargo Dragon, zenith
  // Unity, Tranquility + Cupola, PMM, BEAM, Quest
  g.add(at(moduleZ(2.28, 5.5), 0, 0, -7.0)); // Unity (Node 1)
  g.add(at(moduleX(2.25, 6.7), -5.65, 0, -7.0)); // Tranquility (Node 3)
  const cup = new THREE.Group(); cup.position.set(-5.4, 2.25, -7.0); // Cupola on Tranquility's nadir port, 2.95 m, seven windows
  cup.add(at(cyl(1.47, 1.47, 0.8, 'mmod', 7), 0, 0.4, 0));
  cup.add(at(cyl(1.47, 0.95, 0.45, 'window', 7), 0, 1.02, 0));
  cup.add(at(cyl(0.4, 0.4, 0.06, 'window', 24), 0, 1.26, 0));
  g.add(cup);
  g.add(at(moduleZ(2.25, 6.6), -6.5, 0, -1.45)); // Leonardo PMM (Tranquility forward)
  g.add(at(cz(1.6, 1.6, 4.0, 'whiteMli', 20), -6.5, 0, -11.25)); // BEAM (inflatable)
  g.add(at(moduleX(2.0, 3.0), 3.8, 0, -7.0)); g.add(at(moduleX(1.0, 2.3), 6.4, 0, -7.0)); // Quest airlock
  for (const zz of [-8.6, -5.4]) g.add(at(sph(0.6, 'whiteMli', 14, 10), 4.0, -2.3, zz)); // high-pressure gas tanks
  g.add(at(cz(0.95, 1.45, 1.9, 'whiteMli', 20), 0, 0, -10.7)); // PMA-1

  // ---------------- Russian orbital segment (aft)
  const zarya = new THREE.Group(); zarya.position.z = -18.0; // Zarya (FGB), 12.6 m, 4.1 m
  zarya.add(at(sph(1.45, 'ru', 20, 14), 0, 0, 5.3)); // forward pressurised adapter
  zarya.add(at(cz(1.45, 2.05, 2.0, 'ru', 24), 0, 0, 3.7));
  zarya.add(at(cz(2.05, 2.05, 8.6, 'ru', 24, false, 2.5), 0, 0, -1.6));
  for (const s of [-1, 1]) { zarya.add(rod([s * 2.05, 0, -4.5], [s * 2.6, 0, -4.5], 0.08, 'alu')); zarya.add(at(panel(10.7, 3.35, 'panel', 0.8), s * 7.95, 0, -4.5)); }
  g.add(zarya);
  g.add(at(moduleY(1.17, 6.0, 'ru', 20), 0, 4.45, -12.8)); // Rassvet (MRM-1) on Zarya nadir
  const soy = soyuzMS(false); soy.rotation.x = -Math.PI / 2; soy.position.set(0, 7.5, -12.8); g.add(soy); // Soyuz MS on Rassvet
  const zv = new THREE.Group(); zv.position.z = -25.4; // Zvezda service module, 13.1 m
  zv.add(sph(1.3, 'ru', 20, 14)); // transfer compartment (node)
  zv.add(at(cz(1.45, 1.45, 3.8, 'ru', 24), 0, 0, -3.1));
  zv.add(at(cz(1.45, 2.07, 0.9, 'ru', 24), 0, 0, -5.4));
  zv.add(at(cz(2.07, 2.07, 5.6, 'ru', 24, false, 2.5), 0, 0, -8.6));
  zv.add(at(cz(1.1, 2.07, 0.9, 'ru', 24), 0, 0, -11.85));
  for (const s of [-1, 1]) { // two solar wings, 29.7 m span, four panels each
    zv.add(rod([s * 2.07, 0, -9.0], [s * 2.9, 0, -9.0], 0.1, 'alu'));
    for (let k = 0; k < 4; k++) zv.add(at(panel(2.95, 3.3, 'panel', 0.8), s * (4.45 + k * 3.05), 0, -9.0));
  }
  zv.add(at(box(0.6, 1.5, 2.4, 'radiator', 1.5), 0, -2.1, -8.6)); zv.add(at(box(0.6, 1.5, 2.4, 'radiator', 1.5), 0, 2.1, -8.6)); // body radiators
  zv.add(at(dish(0.7, 0.2), 0.9, -2.3, -6.0, Math.PI, 0, 0.6)); // Lira dish
  g.add(zv);
  const prog = soyuzMS(true); prog.rotation.y = Math.PI; prog.position.set(0, 0, -38.0); g.add(prog); // Progress MS, Zvezda aft
  g.add(at(moduleY(1.27, 4.05, 'ru', 20), 0, -3.3, -25.4)); // Poisk (MRM-2), zenith
  const prog2 = soyuzMS(true); prog2.rotation.x = Math.PI / 2; prog2.position.set(0, -5.35, -25.4); g.add(prog2); // Progress MS on Poisk
  g.add(at(moduleY(2.12, 13.1, 'ru', 28), 0, 7.85, -25.4)); // Nauka (MLM), nadir
  for (const s of [-1, 1]) g.add(at(box(0.08, 4.0, 2.4, 'radiator', 2.4), s * 2.5, 6.5, -25.4)); // Nauka radiator / airlock
  g.add(rod([2.1, 4.0, -24.0], [5.5, 9.0, -22.5], 0.12, 'whiteMli', 8)); g.add(rod([5.5, 9.0, -22.5], [3.0, 13.0, -21.5], 0.12, 'whiteMli', 8)); // ERA arm
  g.add(at(sph(1.65, 'ru', 20, 14), 0, 16.0, -25.4)); // Prichal node
}
function hubbleScope(root) { // 13.2 m long, 4.2 m diameter; aperture away from Earth (-y) with door; SA3 arrays track the Sun
  const g = new THREE.Group(); g.rotation.x = Math.PI; root.add(g); // built aperture-up, flown aperture to the sky
  g.add(at(cyl(2.1, 2.1, 7.2, 'hst', 40, true, 1.6), 0, 3.0, 0)); // light shield + forward shell: silver-aluminised Teflon
  for (let k = 0; k < 6; k++) g.add(at(cyl(2.13, 2.13, 0.06, 'alu', 40, true), 0, -0.3 + k * 1.3, 0)); // bands
  g.add(at(cyl(2.12, 2.12, 0.6, 'whiteMli', 40, true), 0, 6.3, 0));
  const door = new THREE.Group(); door.position.set(2.0, 6.6, 0); door.rotation.z = -1.25; // aperture door, open
  door.add(at(cyl(2.15, 2.15, 0.12, 'silver', 40), -2.05, 0, 0)); g.add(door);
  g.add(at(cyl(2.12, 2.12, 1.6, 'black', 40, true), 0, 6.55, 0, Math.PI, 0, 0)); // dark interior baffle
  g.add(at(cyl(2.1, 2.1, 0.02, 'black', 40), 0, 6.0, 0));
  // Support Systems Module equipment section: ring of 10 bays
  g.add(at(cyl(2.15, 2.15, 1.6, 'silver', 10, false, 2), 0, -1.35, 0));
  for (let k = 0; k < 10; k++) { const a = (k + 0.5) * Math.PI / 5; g.add(at(box(1.25, 1.4, 0.04, k % 2 ? 'whiteMli' : 'silver', 1.3), Math.cos(a) * 2.07, -1.35, Math.sin(a) * 2.07, 0, Math.PI / 2 - a, 0)); }
  g.add(at(cyl(2.15, 2.15, 3.2, 'hst', 40, false, 1.6), 0, -3.55, 0)); // aft shroud (instrument bays)
  g.add(at(cyl(2.15, 1.9, 0.35, 'alu', 40), 0, -5.3, 0));
  for (const s of [-1, 1]) for (let k = 0; k < 7; k++) g.add(rod([s * 2.17, -4.8 + k * 0.9, -0.5], [s * 2.17, -4.8 + k * 0.9, 0.5], 0.025, 'gold', 4)); // handrails
  for (const s of [-1, 1]) { // two high-gain antennas on 4.8 m masts
    g.add(rod([0, 2.0, s * 2.1], [0, 2.0, s * 4.6], 0.05, 'alu'));
    const d = dish(0.65, 0.2); d.position.set(0, 2.0, s * 4.75); d.rotation.x = s * Math.PI / 2; g.add(d);
  }
  for (const s of [-1, 1]) { // SA3 rigid solar arrays, 7.1 × 2.6 m, rotating about the mast (x)
    g.add(rod([s * 2.1, -1.35, 0], [s * 3.1, -1.35, 0], 0.12, 'alu'));
    const w = new THREE.Group(); w.position.set(s * 3.1, 1.35, 0); w.userData.dyn = true; w.userData.hstArray = true; // in the flown frame
    w.add(at(panel(7.1, 2.45, 'panel', 0.55), s * 3.65, 0, 0));
    w.add(at(box(7.1, 0.08, 0.08, 'alu'), s * 3.65, 0, 0));
    root.add(w);
  }
}

// ---------------------------------------------------------------- Mars rovers and landers (metres; +x forward, +y up, +z right; y = 0 is the ground)
function wheel(r, w, side, spokes = 6, curved = true) { // axis along z; spokes on the outer face (side = +1 right, -1 left)
  const g = new THREE.Group();
  g.userData.dyn = true; g.userData.wheel = r; // baked on its own so a driven rover can spin it about its axle
  const skin = new THREE.CylinderGeometry(r, r, w, 64, 1, true); skin.rotateX(Math.PI / 2);
  g.add(new THREE.Mesh(skin, mat('tread')));
  const inner = new THREE.CylinderGeometry(r * 0.965, r * 0.965, w * 0.98, 48, 1, true); inner.rotateX(Math.PI / 2);
  g.add(new THREE.Mesh(inner, mat('ti')));
  g.add(at(cz(r * 0.97, r * 0.97, 0.008, 'ti', 40), 0, 0, -side * w * 0.46)); // closed inner face
  g.add(at(cz(r * 0.2, r * 0.2, w * 0.7, 'alu', 24), 0, 0, -side * w * 0.1)); // hub and drive motor
  g.add(at(cz(r * 0.12, r * 0.12, 0.02, 'dark', 16), 0, 0, side * w * 0.26));
  for (let k = 0; k < spokes; k++) { // titanium flexures, curved on Curiosity
    const a0 = k * 2 * Math.PI / spokes, pts = [];
    for (let j = 0; j <= 4; j++) { const f = j / 4, rr = r * (0.2 + 0.76 * f), a = a0 + (curved ? 0.55 * Math.sin(f * Math.PI) : 0); pts.push([Math.cos(a) * rr, Math.sin(a) * rr, side * w * 0.22]); }
    for (let j = 0; j < 4; j++) g.add(rod(pts[j], pts[j + 1], r * 0.035, 'ti', 6));
  }
  return g;
}
// six wheels on a rocker-bogie: front and rear wheels steer
function rockerBogie(g, o) {
  const { r, w, xF, xM, xR, zw, yPivot, zPivot } = o;
  for (const s of [-1, 1]) {
    const zi = s * (zw - w * 0.62), P0 = [o.xPivot || 0, yPivot, s * zPivot];
    const top = r + (o.forkH || 0.32);
    const B = [(xM + xR) / 2, r + (o.bogieH || 0.22), zi];
    g.add(at(cz(0.07, 0.07, 0.12, 'ti', 16), P0[0], P0[1], s * (zPivot + 0.04))); // differential pivot
    g.add(rod(P0, [xF, top, zi], o.tube || 0.035, 'ti', 8)); // rocker to the front wheel
    g.add(rod(P0, B, o.tube || 0.035, 'ti', 8)); // rocker to the bogie
    g.add(rod(B, [xM, r + 0.05, zi], (o.tube || 0.035) * 0.9, 'ti', 8)); g.add(rod(B, [xR, top, zi], (o.tube || 0.035) * 0.9, 'ti', 8));
    g.add(at(cz(0.05, 0.05, 0.08, 'dark', 12), B[0], B[1], zi));
    for (const [x, steer] of [[xF, 1], [xM, 0], [xR, 1]]) {
      g.add(at(wheel(r, w, s, o.spokes ?? 6, o.curved ?? true), x, r, s * zw));
      if (steer) { g.add(at(cyl(0.055, 0.055, 0.1, 'dark', 16), x, top, zi)); g.add(rod([x, top, zi], [x, r + 0.02, zi], 0.03, 'ti', 8)); }
      g.add(rod([x, r, zi], [x, r, s * (zw - w * 0.45)], 0.03, 'alu', 8)); // axle into the hub
    }
  }
  // differential bar across the top of the body
  if (o.diffY) { g.add(at(cx(0.025, 0.025, 1.0, 'ti', 8), 0, o.diffY, 0)); g.add(at(box(0.04, 0.04, zPivot * 2, 'ti'), 0.5, o.diffY, 0)); }
}
function camHead(w, h, d, lenses) { // a camera box with lenses on its +x face
  const g = grp(box(w, h, d, 'rover', 0.5));
  for (const [y, z, rr] of lenses) { g.add(at(cx(rr, rr, 0.03, 'dark', 20), w / 2 + 0.012, y, z)); g.add(at(cx(rr * 0.7, rr * 0.7, 0.01, 'lens', 20), w / 2 + 0.03, y, z)); }
  return g;
}
function mslRover(g, perseverance = false) { // Curiosity (MSL) and Perseverance (Mars 2020): 3 m long, 2.7 m wide, 2.2 m tall
  const r = perseverance ? 0.2625 : 0.25, w = perseverance ? 0.38 : 0.4;
  rockerBogie(g, { r, w, xF: 1.07, xM: 0.12, xR: -0.98, zw: 1.18, yPivot: 0.88, zPivot: 0.66, xPivot: 0.1, diffY: 1.2, tube: 0.04 });
  // warm electronics box and deck
  g.add(at(box(1.95, 0.5, 1.28, 'rover', 1), 0.1, 0.9, 0));
  g.add(at(box(2.0, 0.025, 1.32, 'deck', 1), 0.1, 1.16, 0));
  g.add(at(box(1.9, 0.04, 1.2, 'dark', 1), 0.1, 0.64, 0)); // belly pan
  for (const s of [-1, 1]) g.add(at(box(1.8, 0.36, 0.01, 'silver', 0.6), 0.1, 0.92, s * 0.645)); // side thermal panels
  // MMRTG at the back, tilted, with its finned housing and radiator tubes
  const rtg = finnedRTG(0.66, 0.2, 8); g.add(at(rtg, -1.08, 1.16, 0, 0, 0, 0.95));
  for (const s of [-1, 1]) g.add(at(box(0.35, 0.02, 0.5, 'radiator', 0.5), -0.92, 1.05, s * 0.42, 0, 0, 0.6));
  // remote sensing mast, front right
  const mx = 0.78, mz = 0.42, top = 2.0;
  g.add(at(cyl(0.065, 0.075, top - 1.17, 'rover', 20), mx, (top + 1.17) / 2, mz));
  g.add(at(cyl(0.1, 0.1, 0.08, 'dark', 20), mx, 1.2, mz));
  const head = new THREE.Group();
  head.add(at(box(0.28, 0.22, 0.42, 'rover', 0.5), 0, 0, 0));
  if (perseverance) { // SuperCam: one big round aperture; Mastcam-Z zoom pair
    head.add(at(cx(0.09, 0.09, 0.16, 'rover', 28), 0.12, 0.12, 0)); head.add(at(cx(0.07, 0.07, 0.02, 'lens', 28), 0.2, 0.12, 0));
    for (const z of [-0.13, 0.13]) { head.add(at(box(0.16, 0.08, 0.09, 'dark', 0.5), 0.08, -0.03, z)); head.add(at(cx(0.03, 0.03, 0.03, 'lens', 16), 0.17, -0.03, z)); }
  } else { // ChemCam laser telescope above two Mastcams
    head.add(at(cx(0.07, 0.07, 0.24, 'rover', 28), 0.08, 0.12, 0)); head.add(at(cx(0.055, 0.055, 0.02, 'lens', 28), 0.2, 0.12, 0));
    for (const z of [-0.08, 0.08]) { head.add(at(box(0.12, 0.07, 0.07, 'dark', 0.5), 0.1, -0.02, z)); head.add(at(cx(0.022, 0.022, 0.02, 'lens', 16), 0.165, -0.02, z)); }
  }
  for (const z of [-0.19, 0.19]) for (const y of [-0.06, 0.05]) head.add(at(cx(0.016, 0.016, 0.02, 'lens', 12), 0.15, y, z)); // Navcam pairs
  g.add(at(head, mx + 0.02, top + 0.12, mz));
  // weather booms on the mast
  for (const s of [-1, 1]) g.add(rod([mx, 1.62, mz], [mx + 0.05 * s, 1.62, mz + s * 0.22], 0.012, 'ti', 6));
  // high-gain antenna (hexagonal) on a two-axis gimbal, UHF and low-gain antennas
  g.add(at(cyl(0.035, 0.035, 0.2, 'dark', 12), -0.45, 1.27, -0.42));
  g.add(at(cyl(0.15, 0.15, 0.03, 'rover', 6), -0.45, 1.4, -0.42, 0.5, 0, 0.3));
  g.add(at(cyl(0.035, 0.05, 0.3, 'rover', 12), -0.55, 1.32, 0.38));
  g.add(at(cyl(0.02, 0.02, 0.28, 'ti', 8), -0.2, 1.31, -0.1));
  // instruments on the deck: sample inlets, RAD, the weather station electronics
  g.add(at(box(0.3, 0.1, 0.22, 'gold', 0.4), 0.45, 1.22, -0.2)); g.add(at(box(0.22, 0.08, 0.2, 'black', 0.4), 0.0, 1.21, 0.25));
  g.add(at(box(0.2, 0.12, 0.2, 'rover', 0.5), -0.2, 1.23, -0.35));
  for (const z of [-0.3, 0.3]) g.add(at(cyl(0.04, 0.04, 0.04, 'dark', 12), 0.6, 1.2, z));
  // hazard cameras front and back
  for (const x of [1.08, -0.86]) for (const z of [-0.22, 0.22]) g.add(at(cx(0.025, 0.025, 0.05, 'lens', 12), x, 0.75, z));
  // robotic arm, stowed across the front, and its turret of tools
  const sh = [1.1, 0.98, -0.45], el = [1.22, 0.86, 0.48], wr = [1.32, 0.95, -0.05];
  g.add(at(cyl(0.07, 0.07, 0.12, 'ti', 16), ...sh)); g.add(rod(sh, el, 0.05, 'ti', 12)); g.add(rod(el, wr, 0.045, 'ti', 12));
  const tur = new THREE.Group();
  tur.add(cyl(0.13, 0.13, 0.2, 'rover', 10));
  if (perseverance) { tur.add(at(cyl(0.05, 0.03, 0.38, 'ti', 16), 0.12, -0.18, 0)); tur.add(at(box(0.16, 0.16, 0.14, 'gold', 0.3), -0.14, -0.02, 0)); }
  else { tur.add(at(cyl(0.025, 0.012, 0.3, 'ti', 12), 0.12, -0.16, 0)); tur.add(at(box(0.12, 0.1, 0.1, 'black', 0.3), -0.12, 0, 0.05)); }
  tur.add(at(box(0.08, 0.08, 0.08, 'dark', 0.3), 0, 0.02, 0.16)); tur.add(at(cyl(0.04, 0.04, 0.06, 'silver', 12), 0, 0.02, -0.16));
  g.add(at(tur, wr[0] + 0.05, wr[1] - 0.15, wr[2]));
  if (perseverance) { // adaptive caching assembly bulge in the belly and the sample-tube carousel at the front
    g.add(at(box(0.6, 0.28, 0.9, 'rover', 0.5), 0.85, 0.78, 0)); g.add(at(cx(0.2, 0.2, 0.08, 'ti', 24), 1.17, 0.85, 0.2));
  }
}
function ingenuity(g) { // 0.49 m tall, rotors 1.2 m across; one blade tip broken off on the last flight
  g.add(at(box(0.136, 0.163, 0.195, 'gold', 0.2), 0, 0.27, 0));
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { g.add(rod([x * 0.05, 0.22, z * 0.07], [x * 0.24, 0.01, z * 0.24], 0.007, 'carbon', 6)); g.add(at(cyl(0.025, 0.025, 0.01, 'carbon', 12), x * 0.24, 0.005, z * 0.24)); }
  g.add(at(cyl(0.012, 0.012, 0.2, 'ti', 10), 0, 0.44, 0));
  for (const [y, a0, broken] of [[0.4, 0.3, 0], [0.45, 1.6, 1]]) {
    g.add(at(cyl(0.04, 0.04, 0.03, 'dark', 16), 0, y, 0));
    for (const s of [1, -1]) { const L = broken && s < 0 ? 0.42 : 0.6; const b = box(L, 0.006, 0.075, 'carbon', 0.3); b.geometry.translate(L / 2, 0, 0); g.add(at(b, 0, y, 0, 0, a0 + (s < 0 ? Math.PI : 0), 0.03)); }
  }
  g.add(at(box(0.425, 0.006, 0.165, 'panel', 0.4), 0, 0.555, 0));
}
function merRover(g) { // Spirit / Opportunity: 1.6 m long, 2.3 m wide across the solar wings, 1.5 m tall
  rockerBogie(g, { r: 0.125, w: 0.16, xF: 0.62, xM: 0.0, xR: -0.6, zw: 0.62, yPivot: 0.42, zPivot: 0.36, tube: 0.025, forkH: 0.16, bogieH: 0.12, spokes: 6, curved: true });
  g.add(at(box(1.05, 0.32, 0.72, 'rover', 0.6), 0, 0.52, 0));
  g.add(at(box(1.05, 0.3, 0.01, 'gold', 0.4), 0, 0.52, 0.365)); g.add(at(box(1.05, 0.3, 0.01, 'gold', 0.4), 0, 0.52, -0.365));
  const wings = [[0.62, -0.45], [0.62, 0.45], [0.2, 1.12], [-0.5, 1.08], [-0.92, 0.42], [-0.92, -0.42], [-0.5, -1.08], [0.2, -1.12]];
  g.add(at(poly(wings, 0.025, 'panelBack', 1), 0, 0.69, 0)); g.add(at(poly(wings, 0.004, 'panel', 0.6), 0, 0.716, 0));
  // Pancam mast assembly
  g.add(at(cyl(0.04, 0.05, 0.75, 'rover', 16), 0.48, 1.1, 0.12));
  const bar = grp(box(0.12, 0.1, 0.36, 'rover', 0.4));
  for (const z of [-0.13, 0.13, -0.05, 0.05]) bar.add(at(cx(0.02, 0.02, 0.03, 'lens', 12), 0.065, 0, z));
  g.add(at(bar, 0.5, 1.5, 0.12));
  g.add(at(cyl(0.025, 0.025, 0.18, 'dark', 10), -0.15, 0.81, -0.3)); g.add(at(cyl(0.14, 0.14, 0.02, 'rover', 24), -0.15, 0.91, -0.3, 0.4, 0, 0));
  g.add(at(cyl(0.008, 0.008, 0.6, 'ti', 6), -0.6, 1.0, 0.35));
  g.add(rod([0.55, 0.45, -0.25], [0.7, 0.42, 0.2], 0.025, 'ti', 8)); g.add(at(cyl(0.07, 0.07, 0.1, 'rover', 10), 0.72, 0.36, 0.2)); // instrument arm, stowed
}
function sojourner(g) { // 0.65 m long, 0.48 m wide, 0.3 m tall
  rockerBogie(g, { r: 0.065, w: 0.07, xF: 0.24, xM: 0.0, xR: -0.24, zw: 0.21, yPivot: 0.17, zPivot: 0.17, tube: 0.01, forkH: 0.08, bogieH: 0.06, spokes: 0 });
  g.add(at(box(0.42, 0.1, 0.3, 'rover', 0.3), 0, 0.19, 0));
  g.add(at(box(0.48, 0.008, 0.36, 'panel', 0.3), 0, 0.245, 0));
  g.add(at(cyl(0.004, 0.004, 0.25, 'ti', 6), -0.16, 0.37, 0.12));
  for (const z of [-0.05, 0.05]) g.add(at(cx(0.01, 0.01, 0.02, 'lens', 10), 0.215, 0.18, z));
  g.add(at(box(0.06, 0.06, 0.06, 'gold', 0.2), -0.22, 0.17, 0)); // APXS at the back
}
function zhurong(g) { // 1.85 m tall, four butterfly-wing solar panels
  rockerBogie(g, { r: 0.15, w: 0.2, xF: 0.72, xM: 0.0, xR: -0.72, zw: 0.78, yPivot: 0.5, zPivot: 0.48, tube: 0.03, forkH: 0.18, bogieH: 0.14 });
  g.add(at(box(1.35, 0.38, 0.92, 'whiteMli', 0.5), 0, 0.68, 0));
  g.add(at(box(1.4, 0.02, 0.96, 'gold', 0.5), 0, 0.88, 0));
  for (const s of [-1, 1]) {
    const f = grp(at(panel(1.05, 0.62, 'panel', 0.5), 0, 0, s * 0.31)); f.position.set(0.2, 0.9, s * 0.48); f.rotation.x = s * 0.45; g.add(f);
    const b = grp(at(panel(0.8, 0.5, 'panel', 0.5), 0, 0, s * 0.25)); b.position.set(-0.45, 0.9, s * 0.48); b.rotation.x = s * 0.65; g.add(b);
  }
  g.add(at(cyl(0.04, 0.05, 0.85, 'rover', 12), 0.55, 1.32, 0));
  g.add(at(camHead(0.16, 0.14, 0.38, [[0, -0.12, 0.03], [0, 0.12, 0.03], [0.04, 0, 0.02]]), 0.56, 1.8, 0));
  g.add(at(dish(0.22, 0.07, 'dish', 32), -0.55, 1.0, 0, 0.25, 0, -0.5));
}
function landerLegs(g, yDeck, R, n = 3) {
  for (let k = 0; k < n; k++) {
    const a = k * 2 * Math.PI / n + Math.PI / n, x = Math.cos(a), z = Math.sin(a);
    g.add(rod([x * R * 0.55, yDeck, z * R * 0.55], [x * R, 0.08, z * R], 0.04, 'ti', 8));
    g.add(rod([x * R * 0.3, yDeck - 0.05, z * R * 0.3], [x * R * 0.95, 0.2, z * R * 0.95], 0.025, 'ti', 8));
    g.add(at(cyl(0.16, 0.18, 0.06, 'alu', 20), x * R, 0.03, z * R));
  }
}
function ultraflex(R) { // decagonal fan-fold solar array
  const g = grp(at(cyl(R, R, 0.012, 'panel', 10, false, 0.6), 0, 0.006, 0), at(cyl(R * 1.01, R * 1.01, 0.008, 'panelBack', 10), 0, -0.004, 0));
  for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5; g.add(at(box(R, 0.01, 0.012, 'ti'), Math.cos(a) * R / 2, 0.014, -Math.sin(a) * R / 2, 0, a, 0)); }
  return g;
}
function insight(g) { // deck 1.56 m, two 2.15 m solar arrays (6 m span), SEIS under its dome, HP3 beside the lander
  const y = 0.95;
  landerLegs(g, y, 1.0);
  g.add(at(cyl(0.78, 0.78, 0.16, 'rover', 6), 0, y, 0, 0, Math.PI / 6, 0));
  g.add(at(cyl(0.76, 0.76, 0.2, 'gold', 6), 0, y - 0.17, 0, 0, Math.PI / 6, 0));
  for (const s of [-1, 1]) g.add(at(ultraflex(1.075), 0, y + 0.1, s * 1.9, s * -0.05, 0, 0));
  g.add(at(box(0.3, 0.2, 0.25, 'gold', 0.3), -0.3, y + 0.18, 0.1)); g.add(at(cyl(0.05, 0.05, 0.3, 'rover', 12), 0.2, y + 0.23, -0.35));
  // instrument arm reaching forward
  g.add(rod([0.55, y + 0.12, 0], [1.2, y + 0.4, 0.1], 0.035, 'ti', 10)); g.add(rod([1.2, y + 0.4, 0.1], [1.55, y - 0.25, 0.1], 0.03, 'ti', 10));
  g.add(at(box(0.12, 0.15, 0.12, 'dark', 0.2), 1.57, y - 0.33, 0.1));
  // SEIS wind and thermal shield (a shiny dome on the ground) and the HP3 mole support structure
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.36, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat('silver')); g.add(at(dome, 1.65, 0, 0.55));
  g.add(at(cyl(0.38, 0.4, 0.06, 'dark', 32), 1.65, 0.03, 0.55));
  g.add(at(box(0.32, 0.4, 0.28, 'gold', 0.3), 1.5, 0.2, -0.7)); for (const [dx, dz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) g.add(rod([1.5 + dx * 0.14, 0.02, -0.7 + dz * 0.12], [1.5 + dx * 0.1, 0.2, -0.7 + dz * 0.1], 0.015, 'ti', 6));
}
function phoenix(g) { // deck 1.5 m, two 2.1 m decagonal arrays, camera mast 2 m, robotic arm with scoop
  const y = 1.0;
  landerLegs(g, y, 0.95);
  g.add(at(cyl(0.75, 0.75, 0.16, 'rover', 6), 0, y, 0, 0, Math.PI / 6, 0));
  g.add(at(cyl(0.73, 0.73, 0.22, 'gold', 6), 0, y - 0.18, 0, 0, Math.PI / 6, 0));
  for (const s of [-1, 1]) g.add(at(ultraflex(1.05), 0, y + 0.1, s * 1.82));
  g.add(at(cyl(0.03, 0.03, 1.0, 'ti', 10), 0.3, y + 0.58, -0.3));
  g.add(at(camHead(0.14, 0.18, 0.3, [[0.03, -0.08, 0.03], [0.03, 0.08, 0.03]]), 0.33, y + 1.15, -0.3));
  g.add(at(cyl(0.012, 0.012, 1.0, 'ti', 6), -0.4, y + 0.6, 0.3)); g.add(at(box(0.01, 0.1, 0.02, 'gold', 0.2), -0.4, y + 1.05, 0.31)); // MET mast and telltale
  g.add(rod([0.6, y + 0.1, 0.25], [1.4, y + 0.35, 0.5], 0.035, 'ti', 10)); g.add(rod([1.4, y + 0.35, 0.5], [1.9, 0.15, 0.6], 0.03, 'ti', 10));
  g.add(at(box(0.15, 0.08, 0.2, 'alu', 0.2), 1.95, 0.1, 0.6));
  g.add(at(box(0.35, 0.18, 0.3, 'gold', 0.3), -0.25, y + 0.17, -0.25)); // TEGA ovens
}
function viking(g) { // hexagonal body, three legs, two RTGs under wind covers, S-band dish, camera towers, sample arm
  const y = 0.85;
  landerLegs(g, y - 0.1, 1.35);
  g.add(at(cyl(0.75, 0.75, 0.42, 'rover', 6), 0, y, 0));
  g.add(at(cyl(0.77, 0.77, 0.04, 'grey', 6), 0, y + 0.22, 0));
  for (const s of [-1, 1]) { g.add(at(box(0.45, 0.3, 0.4, 'grey', 0.5), -0.25, y + 0.38, s * 0.45)); g.add(at(finnedRTG(0.4, 0.14, 6), -0.25, y + 0.4, s * 0.45)); }
  g.add(at(cyl(0.03, 0.03, 0.9, 'ti', 10), -0.3, y + 0.67, 0)); g.add(at(dish(0.38, 0.12, 'dish', 40), -0.3, y + 1.12, 0, 0, 0, 0.7));
  for (const z of [-0.4, 0.4]) { g.add(at(cyl(0.11, 0.11, 0.55, 'grey', 20), 0.45, y + 0.48, z)); g.add(at(box(0.06, 0.1, 0.05, 'lens', 0.2), 0.56, y + 0.62, z)); }
  g.add(rod([0.6, y + 0.1, 0.0], [2.0, 0.35, 0.3], 0.04, 'ti', 10)); g.add(at(box(0.2, 0.12, 0.15, 'alu', 0.2), 2.05, 0.3, 0.3)); // sample arm and collector head
  g.add(rod([-0.5, y + 0.2, -0.5], [-0.9, y + 0.8, -0.9], 0.015, 'ti', 6)); g.add(at(box(0.12, 0.05, 0.05, 'dark', 0.2), -0.92, y + 0.82, -0.92)); // weather boom
  g.add(at(cyl(0.3, 0.3, 0.05, 'orange', 6), 0, y - 0.24, 0));
}

// ---------------------------------------------------------------- Venus landers
// Venera 9-14 and Vega: 2 m tall. From the ground up: the crushable landing ring (Venera 13/14 and Vega with damping
// teeth), a conical skirt, the spherical pressure vessel with two camera ports looking down at the ground, the flat
// aerobrake disk (2.1 m) and the helical antenna on top.
function veneraLander(g, o) {
  const R = 0.82;
  g.add(at(new THREE.Mesh(new THREE.TorusGeometry(R, 0.11, 18, 72), mat('grey')), 0, 0.11, 0, Math.PI / 2, 0, 0));
  g.add(at(cyl(R + 0.05, R + 0.05, 0.08, 'grey', 72), 0, 0.2, 0));
  if (o.teeth) for (let k = 0; k < 36; k++) { const a = k * 2 * Math.PI / 36; g.add(at(cyl(0.0, 0.045, 0.12, 'dark', 6), Math.cos(a) * (R + 0.11), 0.06, Math.sin(a) * (R + 0.11), 0, 0, Math.cos(a) > 0 ? -0.6 : 0.6)); }
  g.add(at(cyl(0.36, R, 0.42, 'venera', 64, true), 0, 0.45, 0)); // skirt
  for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6; g.add(rod([Math.cos(a) * R * 0.95, 0.24, Math.sin(a) * R * 0.95], [Math.cos(a) * 0.36, 0.68, Math.sin(a) * 0.36], 0.018, 'ti', 6)); }
  g.add(at(sph(0.49, 'venera', 64, 40), 0, 1.0, 0)); // pressure vessel, titanium under insulation
  g.add(at(new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.025, 10, 64), mat('ti')), 0, 1.0, 0, Math.PI / 2, 0, 0)); // the flange where the halves bolt
  g.add(at(cyl(1.05, 1.05, 0.035, 'venera', 96), 0, 1.4, 0)); // aerobrake disk
  g.add(at(new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.03, 8, 96), mat('grey')), 0, 1.4, 0, Math.PI / 2, 0, 0));
  for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8; g.add(rod([Math.cos(a) * 0.3, 1.37, Math.sin(a) * 0.3], [Math.cos(a) * 1.0, 1.385, Math.sin(a) * 1.0], 0.012, 'grey', 6)); } // ribs under the disk
  g.add(at(cyl(0.2, 0.24, 0.55, 'venera', 40), 0, 1.7, 0)); g.add(at(sph(0.2, 'grey', 32, 12), 0, 1.97, 0)); // antenna radome
  for (let k = 0; k < 7; k++) g.add(at(new THREE.Mesh(new THREE.TorusGeometry(0.215, 0.008, 6, 40), mat('ti')), 0, 1.47 + k * 0.07, 0, Math.PI / 2, 0, 0.08));
  if (o.cams) for (const s of [-1, 1]) { // camera ports: periscope windows low on the sphere, looking down and out
    const cm = grp(box(0.22, 0.18, 0.2, 'venera', 0.3)); cm.add(at(cx(0.06, 0.06, 0.04, 'lens', 24), s * 0.12, -0.03, 0)); cm.add(at(box(0.24, 0.02, 0.22, 'dark', 0.3), 0, 0.1, 0));
    g.add(at(cm, s * 0.47, 0.78, 0, 0, 0, s * 0.5));
    if (o.caps) { const cap = new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 10, 0, 2 * Math.PI, 0, Math.PI / 2), mat('venera')); g.add(at(cap, s * (o.capFar || 1.4), 0.02, s * 0.5, Math.PI, 0, 0.25)); } // the ejected lens covers
  }
  if (o.chart) g.add(at(box(0.3, 0.02, 0.1, 'veneraChart', 0.3), 0.75, 0.25, 0.35, 0, 0.3, 0)); // colour calibration strip on the ring
  if (o.drill) { // soil sampler: a drill tube from the base down to the ground beside the ring
    g.add(rod([0.25, 0.5, -0.55], [0.55, 0.04, -0.95], 0.05, 'ti', 12)); g.add(at(cyl(0.09, 0.09, 0.18, 'grey', 16), 0.42, 0.25, -0.78, 0.3, 0, 0.55));
  }
  if (o.arm) { // PrOP-V penetrometer: a hinged arm folded out from the ring onto the ground
    g.add(rod([-0.7, 0.25, 0.45], [-1.15, 0.12, 0.75], 0.025, 'ti', 8)); g.add(rod([-1.15, 0.12, 0.75], [-1.55, 0.03, 0.95], 0.02, 'ti', 8));
    g.add(at(cyl(0.05, 0.05, 0.06, 'dark', 12), -1.55, 0.03, 0.95));
  }
}
function venera(g) { veneraLander(g, { cams: true }); }
function venera11(g) { veneraLander(g, { cams: true, drill: true }); }
function venera13(g) { veneraLander(g, { cams: true, caps: true, teeth: true, chart: true, drill: true, arm: true }); }
function venera14(g) { veneraLander(g, { cams: true, caps: true, teeth: true, chart: true, drill: true, arm: true, capFar: 1.5 }); }
function vegaLander(g) { veneraLander(g, { teeth: true, drill: true }); }
function venera7(g) { // a 1 m sphere that came to rest on its side after a hard landing
  const s = grp(sph(0.5, 'venera', 48, 32)); s.add(at(new THREE.Mesh(new THREE.TorusGeometry(0.505, 0.03, 10, 64), mat('ti')), 0, 0.05, 0, Math.PI / 2, 0, 0));
  s.add(at(cyl(0.12, 0.15, 0.25, 'grey', 24), 0, 0.58, 0)); s.add(at(cyl(0.02, 0.02, 0.3, 'ti', 8), 0, 0.82, 0));
  s.add(at(cyl(0.25, 0.25, 0.04, 'dark', 32), 0, -0.48, 0)); // heat-shield base plate
  g.add(at(s, 0, 0.46, 0, 0, 0.6, 1.25));
}
function venera8(g) { // the sphere upright on its base ring, and the second antenna it threw onto the ground
  g.add(at(cyl(0.38, 0.45, 0.15, 'grey', 48), 0, 0.075, 0)); g.add(at(sph(0.5, 'venera', 48, 32), 0, 0.6, 0));
  g.add(at(new THREE.Mesh(new THREE.TorusGeometry(0.505, 0.03, 10, 64), mat('ti')), 0, 0.62, 0, Math.PI / 2, 0, 0));
  g.add(at(cyl(0.12, 0.15, 0.25, 'grey', 24), 0, 1.15, 0)); g.add(at(cyl(0.02, 0.02, 0.3, 'ti', 8), 0, 1.4, 0));
  g.add(at(cyl(0.2, 0.2, 0.05, 'venera', 32), 2.2, 0.03, 0.8)); g.add(at(cyl(0.02, 0.02, 0.16, 'ti', 8), 2.2, 0.12, 0.8));
  g.add(rod([0.4, 0.15, 0.2], [1.3, 0.02, 0.5], 0.008, 'dark', 4)); g.add(rod([1.3, 0.02, 0.5], [2.05, 0.02, 0.75], 0.008, 'dark', 4)); // cable
}
function pvLarge(g) { // titanium pressure sphere (0.73 m) with an equatorial flange and instrument windows
  g.add(at(sph(0.365, 'ti', 48, 32), 0, 0.33, 0));
  g.add(at(cyl(0.45, 0.45, 0.04, 'ti', 48), 0, 0.33, 0));
  for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; g.add(at(cx(0.04, 0.04, 0.03, 'lens', 16), Math.cos(a) * 0.36, 0.45, Math.sin(a) * 0.36, 0, -a, 0)); }
  g.add(at(cyl(0.04, 0.04, 0.12, 'dark', 12), 0, 0.72, 0));
}
function pvSmall(g) { // 0.76 m probe that kept its 45-degree aeroshell; nose down in the ground after the impact
  const p = grp(at(cyl(0.38, 0.12, 0.3, 'pvShell', 48), 0, 0.15, 0), at(sph(0.12, 'pvShell', 24, 12), 0, 0.0, 0), at(cyl(0.38, 0.38, 0.02, 'venera', 48), 0, 0.31, 0));
  p.add(at(sph(0.23, 'ti', 32, 16), 0, 0.33, 0));
  for (const a of [0, 2.1, 4.2]) p.add(at(box(0.16, 0.015, 0.1, 'venera', 0.3), Math.cos(a) * 0.3, 0.45, Math.sin(a) * 0.3, 0, -a, 0.9)); // instrument doors, opened
  g.add(at(p, 0, 0.12, 0, 0.35, 0, 0.1));
}

// ---------------------------------------------------------------- interstellar objects
function lumpy(sx, sy, sz, seed, m) { // a rough, irregular body: displaced icosphere
  const geo = new THREE.IcosahedronGeometry(1, 5), p = geo.attributes.position, R = rngs(seed);
  const bumps = Array.from({ length: 40 }, () => { const u = 2 * R() - 1, t = R() * 6.283, s = Math.sqrt(1 - u * u); return [s * Math.cos(t), s * Math.sin(t), u, 0.15 + R() * 0.35, (R() - 0.55) * 0.18]; });
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i); let f = 1;
    for (const [bx, by, bz, w, a] of bumps) { const d = 1 - (x * bx + y * by + z * bz); f += a * Math.exp(-d * d / (w * w * 0.05)); }
    p.setXYZ(i, x * f * sx, y * f * sy, z * f * sz);
  }
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, mat(m));
}
function oumuamua(g) { g.add(lumpy(115, 18, 20, 61, 'oumu')); }
function borisovNucleus(g) { g.add(lumpy(500, 420, 450, 67, 'nucleus')); }

// ---------------------------------------------------------------- Tesla Roadster with Starman, on the Falcon Heavy upper stage
// 2008 Tesla Roadster (Lotus Elise based): 3.95 m long, 1.85 m wide, wheelbase 2.35 m, open top.
// Model frame: x forward, y up, z to the right; the driver sits on the left (-z).
const lerpTab = (T, x) => { if (x >= T[0][0]) return T[0][1]; for (let k = 1; k < T.length; k++) if (x >= T[k][0]) { const [x0, y0] = T[k - 1], [x1, y1] = T[k], t = (x - x1) / (x0 - x1), u = t * t * (3 - 2 * t); return y1 + (y0 - y1) * u; } return T[T.length - 1][1]; };
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const CAR = {
  hw: [[1.95, 0.42], [1.8, 0.7], [1.5, 0.83], [1.1, 0.86], [0.6, 0.83], [0, 0.8], [-0.5, 0.84], [-1.0, 0.885], [-1.5, 0.875], [-1.85, 0.81], [-2.02, 0.74]], // half width
  ctr: [[1.95, 0.4], [1.8, 0.52], [1.5, 0.63], [1.0, 0.7], [0.75, 0.76], [0.42, 0.82], [-0.62, 0.86], [-0.8, 0.96], [-1.3, 0.95], [-1.85, 0.9], [-2.02, 0.86]], // top along the centre line
  fen: [[1.95, 0.42], [1.75, 0.62], [1.4, 0.76], [1.1, 0.8], [0.75, 0.8], [0.42, 0.86], [-0.62, 0.88], [-1.0, 0.95], [-1.3, 0.97], [-1.85, 0.92], [-2.02, 0.87]], // top over the wheels
  axle: 1.176, wr: [0.3, 0.318],
};
function carBottom(x) {
  let y = 0.17 + 0.16 * sstep(1.55, 1.95, x) + 0.14 * sstep(-1.75, -2.02, -x) * 0 + 0.12 * sstep(1.8, 2.02, -x);
  for (const ax of [CAR.axle, -CAR.axle]) { const d = x - ax; if (Math.abs(d) < 0.4) y = Math.max(y, 0.31 + Math.sqrt(0.4 * 0.4 - d * d) * 0.95); } // wheel arches
  return y;
}
function carTop(x, z, w) {
  const a = Math.abs(z), t = sstep(0.25 * w, 0.85 * w, a);
  let y = lerpTab(CAR.ctr, x) * (1 - t) + lerpTab(CAR.fen, x) * t;
  const inX = sstep(-0.66, -0.58, x) * (1 - sstep(0.38, 0.46, x)), inZ = 1 - sstep(w - 0.17, w - 0.11, a);
  return y + (0.3 - y) * inX * inZ; // the open cockpit
}
function carHull() {
  const NX = 120, M = 112, pos = [], idx = [];
  const xs = Array.from({ length: NX }, (_, i) => 1.95 - 3.97 * (0.5 - 0.5 * Math.cos(Math.PI * i / (NX - 1)))); // denser at the ends
  for (const x of xs) {
    const w = lerpTab(CAR.hw, x), yb = carBottom(x);
    for (let j = 0; j < M; j++) {
      const th = j / M * 2 * Math.PI, c = Math.cos(th), sn = Math.sin(th);
      const z = w * Math.sign(c) * Math.abs(c) ** 0.45, sv = Math.sign(sn) * Math.abs(sn) ** 0.45;
      const yt = carTop(x, z, w), ym = yb + (yt - yb) * 0.42;
      const y = sv >= 0 ? ym + (yt - ym) * sv : ym + (ym - yb) * sv;
      pos.push(x, y, z * (sv < 0 ? 1 - 0.06 * -sv : 1));
    }
  }
  for (let i = 0; i < NX - 1; i++) for (let j = 0; j < M; j++) {
    const a = i * M + j, b = i * M + (j + 1) % M, c = a + M, d = b + M;
    idx.push(a, c, b, b, c, d);
  }
  for (const [i, flip] of [[0, false], [NX - 1, true]]) { // end caps
    const ci = pos.length / 3; let cy = 0; for (let j = 0; j < M; j++) cy += pos[(i * M + j) * 3 + 1] / M;
    pos.push(xs[i], cy, 0);
    for (let j = 0; j < M; j++) { const a = i * M + j, b = i * M + (j + 1) % M; if (flip) idx.push(ci, b, a); else idx.push(ci, a, b); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx);
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); // the merge in bake() needs the same attributes everywhere
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, mat('paint'));
}
let DONT_PANIC = null;
function dontPanic() {
  DONT_PANIC ||= new THREE.MeshBasicMaterial({ map: canvasTex(256, 96, (g, w, h) => { g.fillStyle = '#10141a'; g.fillRect(0, 0, w, h); g.fillStyle = '#9fe0ff'; g.font = 'bold 40px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText("DON'T PANIC!", w / 2, h / 2); }) });
  return DONT_PANIC;
}
function starman() { // SpaceX suit and helmet; right hand on the wheel, left elbow on the open door sill
  const g = new THREE.Group(), z = -0.4;
  g.add(at(new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.3, 6, 16), mat('suit')), -0.42, 0.72, z, 0, 0, 0.3)); // torso leaning back into the seat
  g.add(at(new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.05, 4, 12), mat('suit')), -0.5, 0.98, z, 0, 0, 0.3)); // neck ring
  g.add(at(sph(0.16, 'suit', 28, 18), -0.53, 1.13, z));
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.163, 28, 14, -Math.PI / 2.5, Math.PI / 1.25, Math.PI * 0.3, Math.PI * 0.32), mat('visor'));
  g.add(at(visor, -0.53, 1.13, z, 0, Math.PI / 2, 0));
  for (const s of [-1, 1]) { // thighs nearly level, shins down to the pedals
    const hz = z + s * 0.11; g.add(rod([-0.38, 0.48, hz], [0.15, 0.55, hz], 0.08, 'suit', 10)); g.add(rod([0.15, 0.55, hz], [0.5, 0.33, hz], 0.065, 'suit', 10));
    g.add(at(box(0.24, 0.1, 0.11, 'seat', 0.2), 0.56, 0.32, hz));
  }
  const sh = [-0.4, 0.92]; // shoulders
  g.add(rod([sh[0], sh[1], z - 0.2], [-0.2, 0.86, -0.8], 0.06, 'suit', 10)); g.add(rod([-0.2, 0.86, -0.8], [0.05, 0.9, -0.84], 0.055, 'suit', 10)); // left arm out on the sill
  g.add(rod([sh[0], sh[1], z + 0.2], [-0.12, 0.74, z + 0.16], 0.06, 'suit', 10)); g.add(rod([-0.12, 0.74, z + 0.16], [0.13, 0.85, z + 0.08], 0.055, 'suit', 10)); // right hand to the wheel
  for (const p of [[0.08, 0.9, -0.84], [0.14, 0.86, z + 0.07]]) g.add(at(sph(0.052, 'seat', 12, 8), ...p));
  return g;
}
function roadsterCar() {
  const car = new THREE.Group();
  car.add(carHull());
  // cockpit tub: dark interior walls and floor, seats, dashboard, wheel, the screen on the dash
  car.add(at(box(1.0, 0.04, 1.4, 'seat', 0.5), -0.1, 0.31, 0));
  for (const s of [-1, 1]) {
    car.add(at(box(0.5, 0.12, 0.48, 'seat', 0.3), -0.3, 0.38, s * 0.4)); // cushion
    const back = new THREE.Group(); back.add(box(0.12, 0.66, 0.5, 'seat', 0.3)); back.add(at(box(0.1, 0.5, 0.08, 'seat', 0.3), 0.05, 0, 0.24)); back.add(at(box(0.1, 0.5, 0.08, 'seat', 0.3), 0.05, 0, -0.24)); // bucket wings
    car.add(at(back, -0.6, 0.7, s * 0.4, 0, 0, 0.28));
  }
  car.add(at(box(0.32, 0.22, 1.5, 'seat', 0.4), 0.36, 0.7, 0)); // dashboard
  car.add(at(box(0.012, 0.07, 0.19, 'seat'), 0.21, 0.82, 0.02, 0, 0, 0.5)); car.children[car.children.length - 1].material = dontPanic();
  car.add(at(new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.022, 10, 32), mat('seat')), 0.16, 0.84, -0.4, 0, Math.PI / 2, -0.45));
  car.add(at(cx(0.02, 0.025, 0.25, 'seat', 8), 0.27, 0.8, -0.4, 0, 0, -0.45));
  // windscreen in a black frame, raked back
  const ws = new THREE.Group(); ws.add(box(0.015, 0.5, 1.42, 'carGlass', 1));
  ws.add(at(box(0.035, 0.035, 1.48, 'seat'), 0, 0.26, 0)); for (const s of [-1, 1]) ws.add(at(box(0.035, 0.53, 0.035, 'seat'), 0, 0, s * 0.73));
  car.add(at(ws, 0.6, 1.0, 0, 0, 0, 0.88));
  for (const s of [-1, 1]) {
    // headlight pods on the front of the fenders, tail lights on the rear panel, mirrors on the doors
    const hl = at(new THREE.Mesh(new THREE.SphereGeometry(0.16, 20, 12), mat('carGlass')), 1.66, 0.6, s * 0.58, 0, 0, -0.45); hl.scale.set(1.3, 0.42, 0.75); car.add(hl);
    const lamp = at(new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), mat('chrome')), 1.68, 0.6, s * 0.6); car.add(lamp);
    for (const dz of [0.42, 0.6]) { const tl = at(cx(0.07, 0.07, 0.03, 'paint', 20), -2.02, 0.68, s * dz); tl.material = new THREE.MeshStandardMaterial({ color: 0x5a0606, emissive: 0x6a0000, roughness: 0.3 }); car.add(tl); }
    car.add(at(box(0.16, 0.1, 0.05, 'paint', 0.3), 0.36, 0.95, s * 0.95)); car.add(at(box(0.02, 0.08, 0.04, 'chrome', 0.3), 0.29, 0.95, s * 0.95));
    car.add(rod([0.42, 0.86, s * 0.8], [0.38, 0.93, s * 0.93], 0.012, 'seat', 6));
    // the big side air intake ahead of each rear wheel
    const intake = poly([[-0.42, 0], [-0.86, 0], [-0.9, 0.2], [-0.52, 0.22]], 0.02, 'seat', 1); intake.rotation.x = s > 0 ? -Math.PI / 2 : Math.PI / 2; intake.position.set(0, 0.48, s * 0.845); car.add(intake);
  }
  car.add(at(box(0.05, 0.12, 0.9, 'seat', 0.5), 1.93, 0.34, 0)); // lower front intake
  car.add(at(box(0.3, 0.1, 1.2, 'seat', 0.5), -1.9, 0.28, 0)); // rear diffuser
  // wheels: 16 inch front, 17 inch rear, five-spoke forged alloys
  for (const [x, r, w] of [[CAR.axle, 0.3, 0.18], [-CAR.axle, 0.318, 0.23]]) for (const s of [-1, 1]) {
    const zt = s * (x > 0 ? 0.732 : 0.75);
    car.add(at(cz(r, r, w, 'tire', 36), x, r, zt));
    car.add(at(cz(r * 0.68, r * 0.68, w * 0.9, 'dark', 24), x, r, zt)); // shadowed wheel well behind the spokes
    car.add(at(new THREE.Mesh(new THREE.TorusGeometry(r * 0.66, 0.025, 8, 36), mat('alu')), x, r, zt + s * w * 0.46));
    car.add(at(cz(r * 0.16, r * 0.16, 0.05, 'alu', 16), x, r, zt + s * w * 0.47));
    for (let k = 0; k < 5; k++) { const a = k * 2 * Math.PI / 5; for (const da of [-0.12, 0.12]) car.add(at(box(0.045, r * 0.5, 0.03, 'alu', 0.3), x + Math.sin(a + da) * r * 0.4, r + Math.cos(a + da) * r * 0.4, zt + s * w * 0.45, 0, 0, -a - da * 0.6)); } // five split spokes
  }
  car.add(starman());
  return car;
}
function roadster(g) {
  // upper stage: 3.66 m wide, about 12.6 m long with the Merlin Vacuum engine
  g.add(at(cyl(1.83, 1.83, 0.3, 'carbon', 48), 0, -0.95, 0));
  g.add(at(cyl(1.83, 1.83, 8.6, 'stage', 48), 0, -5.4, 0));
  g.add(at(cyl(1.84, 1.84, 0.25, 'carbon', 48), 0, -9.7, 0));
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + 0.4; g.add(at(box(0.18, 0.5, 0.12, 'dark', 0.3), Math.cos(a) * 1.85, -1.4, Math.sin(a) * 1.85)); } // cold-gas thruster pods
  g.add(at(cyl(0.6, 1.2, 1.2, 'dark', 32), 0, -10.4, 0));
  g.add(at(cyl(0.45, 1.6, 2.6, 'niobium', 48, true), 0, -12.3, 0));
  // payload adapter: the standard conical fitting, then a custom frame holding the car inclined, nose up
  g.add(at(cyl(0.8, 1.55, 0.6, 'carbon', 40), 0, -0.5, 0));
  g.add(at(cyl(0.8, 0.8, 0.08, 'ti', 40), 0, -0.17, 0));
  const tilt = 0.42, car = roadsterCar();
  const mount = new THREE.Group(); mount.position.set(0, 0.55, 0); mount.rotation.z = tilt; g.add(mount);
  car.position.set(0.05, 0.08, 0); mount.add(car);
  mount.add(at(box(2.4, 0.06, 1.1, 'ti', 0.5), 0, 0.12, 0)); // cradle under the floor
  // struts from the adapter ring up to the cradle corners
  const m = new THREE.Matrix4().makeRotationZ(tilt), base = (a) => [Math.cos(a) * 0.78, -0.13, Math.sin(a) * 0.78];
  const corner = (x, z) => new THREE.Vector3(x, 0.55 + 0.09, z).sub(new THREE.Vector3(0, 0.55, 0)).applyMatrix4(m).add(new THREE.Vector3(0, 0.55, 0)).toArray();
  for (const [x, z, a] of [[1.1, 0.5, 0.5], [1.1, -0.5, -0.5], [-1.1, 0.5, 2.6], [-1.1, -0.5, -2.6], [0, 0.5, 1.57], [0, -0.5, -1.57]]) g.add(rod(base(a), corner(x, z), 0.045, 'ti', 8));
  // three camera booms (tubular structures on the adapter): ahead of the car, at the driver's side, behind
  const cam = (p) => { const c = grp(box(0.16, 0.12, 0.12, 'dark', 0.2)); c.add(at(cx(0.035, 0.035, 0.05, 'lens', 10), 0.1, 0, 0)); c.position.set(...p); return c; };
  const booms = [[[0.7, -0.12, -0.6], [2.6, 1.7, -1.0]], [[-0.2, -0.12, -0.78], [-0.4, 1.6, -2.2]], [[-0.7, -0.12, 0.6], [-2.4, 1.9, 0.7]]];
  for (const [a, b] of booms) {
    g.add(rod(a, b, 0.035, 'ti', 8));
    const c = cam(b); c.lookAt(new THREE.Vector3(0, 1.1, -0.2)); c.rotateY(-Math.PI / 2); g.add(c);
  }
}

// merge every static mesh per material; moving sub-assemblies (userData.dyn) are merged on their own
function bake(root) {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), buckets = new Map(), dyn = [], drop = [];
  const walk = (o) => {
    for (const c of o.children) {
      if (c.userData.dyn) { dyn.push(c); continue; }
      if (c.isMesh) {
        let geo = c.geometry.index ? c.geometry.toNonIndexed() : c.geometry.clone();
        geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, c.matrixWorld));
        for (const k of Object.keys(geo.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') geo.deleteAttribute(k);
        geo.clearGroups();
        if (!buckets.has(c.material)) buckets.set(c.material, []);
        buckets.get(c.material).push(geo); c.geometry.dispose();
      }
      walk(c);
    }
  };
  walk(root);
  for (const c of [...root.children]) if (!c.userData.dyn) drop.push(c);
  for (const d of dyn) { root.attach(d); bake(d); }
  for (const c of drop) root.remove(c);
  for (const [m, list] of buckets) { const merged = mergeGeometries(list, false); if (merged) root.add(new THREE.Mesh(merged, m)); for (const l of list) l.dispose(); }
  return root;
}

const BUILD = { voyager, pioneer, nh: newHorizons, parker: parkerProbe, jwst: jwstScope, juno: junoProbe, iss: issStation, hubble: hubbleScope,
  msl: (g) => mslRover(g, false), m2020: (g) => mslRover(g, true), ingenuity, mer: merRover, sojourner, zhurong, insight, phoenix, viking, roadster, oumuamua, borisov: borisovNucleus,
  venera, venera7, venera8, venera11, venera13, venera14, vega: vegaLander, pvlarge: pvLarge, pvsmall: pvSmall };
// the ground right around a craft standing on a planet: regolith with ripples and pebbles, scattered rocks,
// fading out into the globe's own surface; tinted with the colour of the map at that place
let REGOLITH = null;
function regolithTex() {
  if (REGOLITH) return REGOLITH;
  REGOLITH = canvasTex(1024, 1024, (g, w, h) => {
    const R = rngs(53);
    g.fillStyle = '#c8c8c8'; g.fillRect(0, 0, w, h);
    for (let k = 0; k < 40; k++) { const y = R() * h, a = 0.05 + R() * 0.06; g.strokeStyle = `rgba(255,255,255,${a})`; g.lineWidth = 6 + R() * 10; g.beginPath(); for (let x = -20; x <= w + 20; x += 20) g.lineTo(x, y + Math.sin(x * 0.013 + k) * 14); g.stroke(); g.strokeStyle = `rgba(0,0,0,${a * 0.8})`; g.lineWidth = 3; g.stroke(); }
    for (let k = 0; k < 26000; k++) { const v = 150 + R() * 100 | 0; g.fillStyle = `rgba(${v},${v},${v},0.5)`; g.fillRect(R() * w, R() * h, 1 + R() * 2, 1 + R() * 2); }
    for (let k = 0; k < 1400; k++) { const x = R() * w, y = R() * h, r = 1.5 + R() * R() * 9, v = 70 + R() * 90 | 0; g.fillStyle = `rgba(0,0,0,0.25)`; g.beginPath(); g.ellipse(x + r * 0.3, y + r * 0.3, r, r * 0.8, 0, 0, 7); g.fill(); g.fillStyle = `rgb(${v},${v * 0.95 | 0},${v * 0.9 | 0})`; g.beginPath(); g.ellipse(x, y, r, r * (0.6 + R() * 0.4), R() * 3, 0, 7); g.fill(); }
  });
  return REGOLITH;
}
export function buildGroundPatch(color, seed = 1, clear = 2.5, radius = 70, slabs = false) {
  const g = new THREE.Group();
  const geo = new THREE.RingGeometry(0.01, radius, 96, 40); geo.rotateX(-Math.PI / 2);
  const uv = geo.attributes.uv, pos = geo.attributes.position, col = new Float32Array(pos.count * 4);
  const R = rngs(seed * 7919 + 13);
  const blobs = Array.from({ length: 14 }, () => [(R() - 0.5) * radius * 1.6, (R() - 0.5) * radius * 1.6, 6 + R() * 20, R() < 0.5 ? 0.82 : 1.12]);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), r = Math.hypot(x, z);
    uv.setXY(i, x / 6, z / 6); // one texture tile = 6 m
    let k = 1; for (const [bx, bz, br, f] of blobs) k *= 1 + (f - 1) * Math.exp(-((x - bx) ** 2 + (z - bz) ** 2) / (br * br));
    k *= 1 - 0.5 * Math.exp(-((r / (clear * 0.75)) ** 2)); // contact shadow under the craft
    const a = 1 - THREE.MathUtils.smoothstep(r, radius * 0.45, radius);
    col.set([k, k, k, a], i * 4);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
  color = new THREE.Color(color).multiplyScalar(1.6); // the texture averages ~0.6 (linear): match the map's brightness
  // The globe's vertices carry float32 errors of a few tenths of a metre at this scale, enough to bury a small rover.
  // Close up, the patch is drawn over the globe with an always-passing depth test (a disabled test would not
  // write depth either) and writes the true ground depth, so what
  // stands on it is clipped by this plane, not by the globe's rounding (blended, but kept in the opaque queue
  // so it is drawn after the globe and before the craft).
  const m = new THREE.MeshStandardMaterial({ map: regolithTex(), color, vertexColors: true, transparent: false, depthWrite: true, depthTest: true, depthFunc: THREE.AlwaysDepth, roughness: 0.95, metalness: 0,
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  m.emissive = color.clone().multiplyScalar(0.04);
  const disc = new THREE.Mesh(geo, m); disc.position.y = 0.01; disc.renderOrder = 1; g.add(disc);
  // rocks: jagged, half buried, more of the small ones
  const parts = [];
  for (let k = 0; k < 160; k++) {
    const ang = R() * 2 * Math.PI, rr = clear * (slabs ? 0.7 : 1) + Math.sqrt(R()) * (radius * 0.55 - clear), s = 0.04 + 0.5 * R() ** 3;
    const rg = new THREE.IcosahedronGeometry(1, 1); const p = rg.attributes.position;
    for (let i = 0; i < p.count; i++) { const f = 0.7 + 0.5 * R(); p.setXYZ(i, p.getX(i) * f, p.getY(i) * f * 0.7, p.getZ(i) * f); }
    if (slabs) { // Venus: flat plates of layered basalt with fine dark soil between them (Venera 10, 13, 14)
      const sides = 5 + (R() * 4 | 0), cg = new THREE.CylinderGeometry(1, 1.08, 1, sides, 1), cp = cg.attributes.position, jit = Array.from({ length: sides + 1 }, () => 0.75 + 0.5 * R());
      for (let i = 0; i < cp.count; i++) { const a = Math.atan2(cp.getZ(i), cp.getX(i)), k = Math.round(((a / (2 * Math.PI)) % 1 + 1) % 1 * sides) % sides; cp.setX(i, cp.getX(i) * jit[k]); cp.setZ(i, cp.getZ(i) * jit[k]); }
      rg.copy(cg.toNonIndexed()); rg.deleteAttribute('normal');
      const w = 0.4 + 2.2 * R() ** 2; rg.scale(w * (0.7 + R() * 0.6), 0.08 + 0.12 * R(), w * (0.7 + R() * 0.6)); rg.rotateZ((R() - 0.5) * 0.12); rg.rotateY(R() * 6.3); rg.translate(Math.cos(ang) * rr, 0.03, Math.sin(ang) * rr);
    } else { rg.scale(s * (0.8 + R() * 0.6), s, s * (0.8 + R() * 0.6)); rg.rotateY(R() * 6.3); rg.translate(Math.cos(ang) * rr, s * 0.25, Math.sin(ang) * rr); }
    parts.push(rg);
  }
  const rocks = mergeGeometries(parts.map((q) => { q.deleteAttribute('uv'); return q; }), false); rocks.computeVertexNormals();
  const rm = new THREE.MeshStandardMaterial({ color: color.clone().multiplyScalar(slabs ? 1.15 : 0.5), roughness: 0.9, flatShading: true });
  rm.emissive = color.clone().multiplyScalar(0.03);
  const rk = new THREE.Mesh(rocks, rm); rk.renderOrder = 2; g.add(rk);
  if (slabs) { // Venus: a thick orange haze closes the view at a few km and hides the stars (shown only from inside it)
    const dg = new THREE.SphereGeometry(1500, 48, 24), dp = dg.attributes.position, dc = new Float32Array(dp.count * 3);
    const hor = new THREE.Color('#b8642a'), zen = new THREE.Color('#d9a35a'), low = new THREE.Color('#5a3418'), c = new THREE.Color();
    for (let i = 0; i < dp.count; i++) { const y = dp.getY(i) / 1500; if (y >= 0) c.copy(hor).lerp(zen, Math.pow(y, 0.6)); else c.copy(hor).lerp(low, Math.min(1, -y * 8)); dc.set([c.r, c.g, c.b], i * 3); }
    dg.setAttribute('color', new THREE.BufferAttribute(dc, 3));
    const dome = new THREE.Mesh(dg, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, toneMapped: true }));
    dome.position.y = -40; dome.renderOrder = 0; g.add(dome); g.userData.haze = dome;
  }
  g.userData.ground = true;
  return g;
}

export function buildProbeModel(kind, radiusKm = 0.01, opts = {}) {
  const g = new THREE.Group(), inner = new THREE.Group();
  (BUILD[kind] || voyager)(inner);
  bake(inner);
  if (opts.ground) { inner.traverse((o) => { if (o.isMesh) o.renderOrder = 2; }); const gp = buildGroundPatch(opts.ground, opts.seed || 1, opts.clear || 2.5, 70, !!opts.slabs); inner.add(gp); g.userData.ground = gp; }
  inner.scale.setScalar(1 / (radiusKm * 1000)); // metres → body radii
  g.add(inner);
  const sarj = [], bga = [], hst = [];
  inner.traverse((o) => { if (o.userData.sarj) sarj.push(o); if (o.userData.bga) bga.push(o); if (o.userData.hstArray) hst.push(o); });
  g.userData.joints = { sarj, bga, hst };
  return g;
}
// point the arrays at the Sun; sunLocal = unit vector to the Sun in the model's frame (THREE.Vector3)
export function trackSun(model, sunLocal) {
  const J = model.userData.joints; if (!J) return;
  const sx = sunLocal.x, sy = sunLocal.y, sz = sunLocal.z, c = Math.hypot(sy, sz);
  for (const j of J.sarj) j.rotation.x = Math.atan2(sz, sy); // ISS: the outboard truss turns about the truss axis
  for (const b of J.bga) b.rotation.z = Math.atan2(-sx, c); // then each wing about its own mast (beta angle)
  for (const h of J.hst) h.rotation.x = Math.atan2(sz, sy); // Hubble: arrays turn about their masts
}
