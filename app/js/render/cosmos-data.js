// More of the real universe: galaxy clusters, named galaxies, compact groups, superclusters, walls and voids.
// Positions are real (RA/Dec J2000); distances are comoving distances today, from the redshift z where it is given
// (flat Lambda-CDM, H0 = 67.7 km/s/Mpc, Omega_m = 0.31), otherwise from distance measurements in millions of ly.
// The shapes of the objects are generated from their type, size and orientation; inner structure is procedural.

// ---------------------------------------------------------------- cosmology
const C_H0_LY = 299792.458 / 67.7 * 3.26156e6; // Hubble distance c/H0 in light years
const OM = 0.31, OL = 0.69;
const E = (z) => Math.sqrt(OM * (1 + z) ** 3 + OL);
// Simpson's rule in u = ln(1 + z), which stays accurate out to very high redshift
function integ(f, z) { const n = 400, U = Math.log1p(z), h = U / n, g = (u) => { const x = Math.expm1(u); return f(x) * (1 + x); }; let s = g(0) + g(U); for (let i = 1; i < n; i++) s += (i % 2 ? 4 : 2) * g(i * h); return s * h / 3; }
export const comovingLy = (z) => C_H0_LY * integ((x) => 1 / E(x), z);
export const lookbackYr = (z) => C_H0_LY * integ((x) => 1 / ((1 + x) * E(x)), z); // light years of light travel = years
export function fmtLy(ly, unit = 'lat św.') {
  if (ly < 1e9) return `${Math.round(ly / 1e6)} mln ${unit}`;
  return `${(ly / 1e9).toFixed(ly < 1e10 ? 2 : 1).replace('.', ',').replace(/,?0+$/, '')} mld ${unit}`;
}
export const zText = (z) => String(+z.toPrecision(3)).replace('.', ',');
const hms = (s) => { const [h, m = 0, x = 0] = s.split(' ').map(Number); return h + m / 60 + x / 3600; };
const dms = (s) => { const neg = s.trim().startsWith('-'); const [d, m = 0, x = 0] = s.replace('-', '').replace('+', '').split(' ').map(Number); return (neg ? -1 : 1) * (d + m / 60 + x / 3600); };
function distOf(v) { // number: millions of light years; 'z0.05': redshift
  if (typeof v === 'string' && v[0] === 'z') { const z = +v.slice(1); return { ly: comovingLy(z), z }; }
  return { ly: v * 1e6, z: null };
}
const travel = (z, ly) => z ? ` Światło leciało do nas ${fmtLy(lookbackYr(z), 'lat')}; dziś ${z > 0.08 ? 'przez rozszerzanie się Wszechświata ' : ''}jest ok. ${fmtLy(ly)} stąd.` : '';

// ---------------------------------------------------------------- galaxy clusters: [id, name, RA, Dec, z, richness 1-3, note]
const CLUSTERS = [
  ['ursamajorcl', 'Gromada w Wielkiej Niedźwiedzicy', '11 56', '+49 00', 'm62', 1, 'Luźna gromada ok. 80 galaktyk, prawie bez eliptycznych: młoda, jeszcze się zbiera.'],
  ['eridanuscl', 'Gromada w Erydanie', '03 30', '-21 00', 'm75', 1, 'Grupa ok. 200 galaktyk wokół NGC 1407, sąsiadka Gromady w Piecu.'],
  ['antliacl', 'Gromada w Pompie', '10 30', '-35 20', 'm132', 1.5, 'Najbliższa gromada z dwiema olbrzymimi galaktykami eliptycznymi (NGC 3268 i NGC 3258) w środku.'],
  ['pavo2', 'Gromada w Pawiu (Abell S0805)', '18 47', '-63 20', 'z0.014', 1.2, 'Gromada w supergromadzie Pawia–Indianina.'],
  ['a262', 'Abell 262', '01 52 46', '+36 09', 'z0.0163', 1.3, 'Najbliższa część supergromady Perseusza–Ryb, z galaktyką NGC 708 w środku.'],
  ['a194', 'Abell 194', '01 25 54', '-01 22', 'z0.018', 1, 'Wydłużona gromada wzdłuż włókna kosmicznej sieci, z radiogalaktyką 3C 40.'],
  ['a3581', 'Abell 3581', '14 07 30', '-27 01', 'z0.023', 1, ''],
  ['a400', 'Abell 400', '02 57 41', '+06 01', 'z0.024', 1.2, 'W środku dwie zderzające się galaktyki z dżetami radiowymi (3C 75): dwie czarne dziury krążą wokół siebie.'],
  ['a2877', 'Abell 2877', '01 10 00', '-45 56', 'z0.024', 1, ''],
  ['a539', 'Abell 539', '05 16 37', '+06 27', 'z0.029', 1.2, ''],
  ['a2199', 'Abell 2199', '16 28 38', '+39 33', 'z0.030', 2, 'W środku NGC 6166, jedna z największych znanych galaktyk eliptycznych.'],
  ['a4038', 'Abell 4038 (Klemola 44)', '23 47 45', '-28 08', 'z0.030', 1.2, ''],
  ['a2634', 'Abell 2634', '23 38 29', '+27 01', 'z0.031', 1.5, 'Gromada w supergromadzie Perseusza–Ryb, z radiogalaktyką 3C 465 o zgiętych dżetach.'],
  ['a496', 'Abell 496', '04 33 38', '-13 15', 'z0.033', 1.5, ''],
  ['a1185', 'Abell 1185', '11 10 38', '+28 40', 'z0.033', 1.2, ''],
  ['a2052', 'Abell 2052', '15 16 44', '+07 01', 'z0.035', 1.5, 'Dżety z centralnej galaktyki wydmuchały w gorącym gazie gromady wielkie bąble.'],
  ['a2063', 'Abell 2063', '15 23 05', '+08 36', 'z0.035', 1.3, ''],
  ['a2147', 'Abell 2147', '16 02 17', '+15 58', 'z0.035', 1.8, 'Jedna z trzech gromad supergromady w Herkulesie.'],
  ['a2152', 'Abell 2152', '16 05 30', '+16 26', 'z0.041', 1.2, ''],
  ['a3571', 'Abell 3571', '13 47 28', '-32 51', 'z0.039', 2, 'Część supergromady Shapleya.'],
  ['a576', 'Abell 576', '07 21 30', '+55 46', 'z0.039', 1.3, ''],
  ['a2657', 'Abell 2657', '23 44 57', '+09 11', 'z0.040', 1.2, ''],
  ['a2589', 'Abell 2589', '23 24 00', '+16 49', 'z0.041', 1.2, ''],
  ['a548', 'Abell 548', '05 47 00', '-25 37', 'z0.041', 1.2, ''],
  ['a119', 'Abell 119', '00 56 16', '-01 15', 'z0.044', 1.5, ''],
  ['a168', 'Abell 168', '01 15 12', '+00 20', 'z0.045', 1.2, ''],
  ['a1736', 'Abell 1736', '13 26 49', '-27 10', 'z0.046', 1.5, 'Część supergromady Shapleya.'],
  ['a3376', 'Abell 3376', '06 02 10', '-39 57', 'z0.046', 1.5, 'Po zderzeniu dwóch gromad: na jej krańcach świecą dwa olbrzymie łuki fali uderzeniowej w falach radiowych.'],
  ['a1644', 'Abell 1644', '12 57 11', '-17 24', 'z0.047', 1.5, ''],
  ['a3558', 'Abell 3558', '13 27 57', '-31 30', 'z0.048', 2.5, 'Najbogatsza gromada w sercu supergromady Shapleya.'],
  ['a3395', 'Abell 3395', '06 27 00', '-54 27', 'z0.050', 1.5, ''],
  ['a754', 'Abell 754', '09 09 08', '-09 41', 'z0.054', 1.8, 'Dwie gromady w trakcie zderzenia.'],
  ['a2626', 'Abell 2626', '23 36 30', '+21 09', 'z0.055', 1.3, ''],
  ['a3667', 'Abell 3667', '20 12 30', '-56 49', 'z0.056', 2, 'Zderzenie gromad z dwoma świecącymi w radiu łukami szerokimi na miliony lat świetlnych.'],
  ['a2319', 'Abell 2319', '19 21 00', '+43 57', 'z0.056', 2, 'Jedna z najgorętszych i najjaśniejszych gromad w promieniach X.'],
  ['a133', 'Abell 133', '01 02 42', '-21 52', 'z0.056', 1.3, ''],
  ['a2256', 'Abell 2256', '17 04 00', '+78 38', 'z0.058', 2, 'Gromada, w którą właśnie wpada inna: zderzenie widać w falach radiowych jako długie świecące „relikty”.'],
  ['a3266', 'Abell 3266', '04 31 13', '-61 27', 'z0.059', 2, 'Jedna z największych gromad na południowym niebie.'],
  ['a1795', 'Abell 1795', '13 48 53', '+26 35', 'z0.062', 2, 'Za centralną galaktyką ciągnie się świecące włókno gazu długie na 150 000 lat św.'],
  ['a2065', 'Abell 2065', '15 22 24', '+27 42', 'z0.072', 1.5, 'Największa gromada supergromady Korony Północnej.'],
  ['a399', 'Abell 399', '02 57 53', '+13 03', 'z0.072', 1.5, 'Para z Abell 401: obie łączy most gorącego gazu długi na 10 mln lat św.'],
  ['a1775', 'Abell 1775', '13 41 50', '+26 22', 'z0.072', 1.3, ''],
  ['a401', 'Abell 401', '02 58 57', '+13 34', 'z0.074', 2, ''],
  ['a3112', 'Abell 3112', '03 17 57', '-44 14', 'z0.075', 1.5, ''],
  ['a2255', 'Abell 2255', '17 12 31', '+64 04', 'z0.081', 1.5, ''],
  ['a2597', 'Abell 2597', '23 25 20', '-12 07', 'z0.085', 1.3, 'Czarna dziura w centralnej galaktyce działa jak fontanna: wyrzuca gaz, który potem opada z powrotem.'],
  ['a478', 'Abell 478', '04 13 25', '+10 28', 'z0.088', 2, ''],
  ['a2142', 'Abell 2142', '15 58 20', '+27 14', 'z0.091', 2.5, 'Jedna z najmasywniejszych pobliskich gromad, ok. 10¹⁵ mas Słońca, z śladami kilku dawnych zderzeń.'],
  ['a3827', 'Abell 3827', '22 01 53', '-59 57', 'z0.099', 2, 'W środku zlewają się cztery olbrzymie galaktyki; wokół nich łuki światła soczewkowanego galaktyki tła.'],
  ['a2204', 'Abell 2204', '16 32 47', '+05 34', 'z0.152', 2, ''],
  ['a3411', 'Abell 3411', '08 41 55', '-17 29', 'z0.169', 1.8, ''],
  ['a1914', 'Abell 1914', '14 26 03', '+37 49', 'z0.171', 2, ''],
  ['a2218', 'Abell 2218', '16 35 49', '+66 12', 'z0.171', 2.2, 'Klasyczna soczewka grawitacyjna: obrazy galaktyk tła rozciągnięte w łuki wokół gromady.'],
  ['a665', 'Abell 665', '08 30 57', '+65 50', 'z0.182', 2, ''],
  ['a1689', 'Abell 1689', '13 11 30', '-01 20', 'z0.183', 3, 'Jedna z najmasywniejszych znanych gromad i najsilniejsza soczewka grawitacyjna: ponad 100 łuków z obrazami galaktyk tła.'],
  ['a383', 'Abell 383', '02 48 03', '-03 32', 'z0.187', 1.5, ''],
  ['sausage', 'Gromada Kiełbasa (CIZA J2242.8+5301)', '22 42 50', '+53 01', 'z0.192', 2, 'Po czołowym zderzeniu dwóch gromad fala uderzeniowa świeci w radiu jako cienki łuk długi na 6 mln lat św.'],
  ['a520', 'Abell 520 (Katastrofa Kolejowa)', '04 54 10', '+02 55', 'z0.203', 2, 'Chaotyczne zderzenie kilku gromad; ciemna materia ułożyła się tu w zagadkowy sposób.'],
  ['a2163', 'Abell 2163', '16 15 49', '-06 09', 'z0.203', 3, 'Jedna z najgorętszych znanych gromad, gaz ma ok. 150 mln K.'],
  ['a209', 'Abell 209', '01 31 53', '-13 36', 'z0.206', 2, ''],
  ['a222', 'Abell 222 i 223', '01 37 34', '-12 59', 'z0.21', 2, 'Para gromad połączona włóknem ciemnej materii, które sfotografowano dzięki soczewkowaniu.'],
  ['a2261', 'Abell 2261', '17 22 27', '+32 07', 'z0.224', 2.5, 'W środku galaktyka z najbardziej rozmytym znanym jądrem; jej czarna dziura mogła zostać wystrzelona z centrum.'],
  ['a2390', 'Abell 2390', '21 53 37', '+17 42', 'z0.228', 2.5, ''],
  ['a2667', 'Abell 2667', '23 51 39', '-26 05', 'z0.230', 2, ''],
  ['a2146', 'Abell 2146', '15 56 09', '+66 21', 'z0.234', 1.8, 'Dwie gromady tuż po zderzeniu, z falami uderzeniowymi jak przed naddźwiękowym samolotem.'],
  ['a1835', 'Abell 1835', '14 01 02', '+02 52', 'z0.253', 2.5, ''],
  ['a1758', 'Abell 1758', '13 32 39', '+50 33', 'z0.279', 2.5, 'Podwójna gromada: obie połowy same są w trakcie zderzeń.'],
  ['zw3146', 'Zwicky 3146', '10 23 39', '+04 11', 'z0.29', 2, ''],
  ['bullet', 'Gromada Pocisk (1E 0657-56)', '06 58 38', '-55 57', 'z0.296', 2.5, 'Najsłynniejszy dowód na ciemną materię: po przejściu jednej gromady przez drugą gorący gaz został w środku, a masa (widziana dzięki soczewkowaniu) przeleciała dalej razem z galaktykami.'],
  ['a2744', 'Gromada Pandora (Abell 2744)', '00 14 19', '-30 23', 'z0.308', 3, 'Zderzenie co najmniej czterech gromad. Teleskop Webba oglądał przez nią, jak przez lupę, galaktyki z pierwszych 500 mln lat.'],
  ['a1063s', 'Abell S1063', '22 48 44', '-44 31', 'z0.348', 2.5, 'Jedno z pól Hubble Frontier Fields: masywna soczewka powiększająca odległe galaktyki.'],
  ['a370', 'Abell 370', '02 39 53', '-01 34', 'z0.375', 2.5, 'W 1987 r. odkryto tu pierwszy łuk grawitacyjny, czyli obraz galaktyki tła rozciągnięty przez gromadę. Łuk nazwano „Smokiem”.'],
  ['smacs0723', 'SMACS 0723', '07 23 19', '-73 27', 'z0.39', 2, 'Gromada z pierwszego zdjęcia Teleskopu Webba (lipiec 2022): tysiące galaktyk, wiele z nich powiększonych i wygiętych w łuki.'],
  ['macs0416', 'MACS J0416.1-2403', '04 16 09', '-24 04', 'z0.396', 2.5, 'Soczewka, przez którą Webb wypatrzył dziesiątki pojedynczych gwiazd z odległych galaktyk.'],
  ['macs1206', 'MACS J1206.2-0847', '12 06 12', '-08 48', 'z0.439', 2.5, ''],
  ['rxj1347', 'RX J1347.5-1145', '13 47 31', '-11 45', 'z0.451', 3, 'Jedna z najjaśniejszych gromad w promieniach X we Wszechświecie.'],
  ['macs1149', 'MACS J1149.5+2223', '11 49 36', '+22 24', 'z0.544', 2.5, 'Tu obserwowano supernową Refsdal, której światło dotarło do nas cztery razy, różnymi drogami wokół gromady, i gwiazdę Ikar powiększoną ponad 2000 razy.'],
  ['macs0717', 'MACS J0717.5+3745', '07 17 33', '+37 45', 'z0.546', 3, 'Zderzenie czterech gromad na końcu włókna galaktyk; jedna z najsilniejszych znanych soczewek.'],
  ['whl0137', 'WHL0137-08', '01 37 25', '-08 27', 'z0.566', 2, 'Gromada, która jak lupa powiększa gwiazdę Earendel, najdalszą znaną pojedynczą gwiazdę.'],
  ['macs0025', 'Mały Pocisk (MACS J0025.4-1222)', '00 25 29', '-12 23', 'z0.586', 2, 'Drugi, mniejszy „Pocisk”: znów gaz rozdzielony od ciemnej materii po zderzeniu gromad.'],
  ['macs0647', 'MACS J0647.7+7015', '06 47 50', '+70 15', 'z0.591', 2.5, ''],
  ['elgordo', 'El Gordo (ACT-CL J0102-4915)', '01 02 53', '-49 15', 'z0.870', 3, 'Grubas: najmasywniejsza znana gromada z czasów, gdy Wszechświat miał połowę obecnego wieku, ok. 3·10¹⁵ mas Słońca. Dwie gromady zderzają się z prędkością kilku tysięcy km/s.'],
  ['spt0546', 'SPT-CL J0546-5345', '05 46 37', '-53 45', 'z1.07', 2, ''],
  ['spt2106', 'SPT-CL J2106-5844', '21 06 05', '-58 44', 'z1.132', 2.5, 'Najmasywniejsza znana gromada z epoki, gdy Wszechświat miał ok. 5,5 mld lat.'],
  ['xmmxcs2215', 'XMMXCS J2215.9-1738', '22 15 58', '-17 38', 'z1.46', 1.5, 'Przez lata najdalsza znana gromada świecąca w promieniach X.'],
  ['idcs1426', 'IDCS J1426.5+3508', '14 26 33', '+35 08', 'z1.75', 1.5, 'Bardzo masywna jak na swój wiek: istniała już 3,9 mld lat po Wielkim Wybuchu.'],
  ['jkcs041', 'JKCS 041', '02 26 44', '-04 41', 'z1.80', 1.3, ''],
  ['cl1001', 'CL J1001+0220', '10 01 00', '+02 20', 'z2.51', 1, 'Najdalsza znana gromada galaktyk (2,6 mld lat po Wielkim Wybuchu): w jej środku galaktyki wciąż masowo rodzą gwiazdy.'],
];

// ---------------------------------------------------------------- named galaxies: [id, name, RA, Dec, distance (Mly or 'z'), type, radius (kly), inclination, position angle, note]
// types: S spiral, SB barred spiral, S0 lenticular, E elliptical, Irr irregular, dE dwarf spheroidal, UDG ultra-diffuse,
// M merging pair, J jellyfish (gas tail), T tadpole (one long tail), R radio galaxy (elliptical with jets and lobes)
const GALAXIES = [
  // Local Group
  ['ic10', 'IC 10', '00 20 17', '+59 18', 2.2, 'Irr', 2.5, 40, 0, 'Jedyna galaktyka gwiazdotwórcza (starburst) w Grupie Lokalnej, schowana za pyłem Drogi Mlecznej.'],
  ['wlm', 'Wolf–Lundmark–Melotte (WLM)', '00 01 58', '-15 27', 3.0, 'Irr', 4, 70, 4, 'Samotna galaktyka karłowata na skraju Grupy Lokalnej.'],
  ['ngc185', 'NGC 185', '00 38 58', '+48 20', 2.0, 'dE', 3, 40, 35, 'Satelita Andromedy.'],
  ['ngc147', 'NGC 147', '00 33 12', '+48 30', 2.5, 'dE', 5, 60, 25, 'Satelita Andromedy, rozciągany jej grawitacją.'],
  ['and2', 'Andromeda II', '01 16 30', '+33 25', 2.2, 'dE', 2, 30, 0, ''],
  ['leo2', 'Leo II', '11 13 29', '+22 09', 0.69, 'dE', 1, 20, 0, 'Jedna z najdalszych satelitarnych galaktyk Drogi Mlecznej.'],
  ['sextd', 'Karzeł w Sekstancie', '10 13 03', '-01 36', 0.29, 'dE', 2, 50, 56, ''],
  ['bootes1', 'Karzeł w Wolarzu I', '14 00 06', '+14 30', 0.21, 'dE', 0.7, 50, 0, 'Jedna z najciemniejszych znanych galaktyk: zaledwie kilkadziesiąt tysięcy gwiazd.'],
  ['phoenixd', 'Karzeł w Feniksie', '01 51 06', '-44 27', 1.44, 'Irr', 1, 40, 0, ''],
  ['tucanad', 'Karzeł w Tukanie', '22 41 50', '-64 25', 2.87, 'dE', 1, 50, 0, 'Samotna, wyizolowana galaktyka karłowata.'],
  ['pegdig', 'Karzeł w Pegazie', '23 28 36', '+14 45', 3.0, 'Irr', 2, 60, 120, ''],
  ['antlia2', 'Antlia 2', '09 35 33', '-36 46', 0.42, 'UDG', 7, 40, 150, 'Galaktyka-duch: rozmiarami jak Wielki Obłok Magellana, ale 10 000 razy ciemniejsza. Odkryta w 2018 r. dzięki satelicie Gaia.'],
  ['sexta', 'Sextans A', '10 11 00', '-04 41', 4.3, 'Irr', 2.5, 30, 0, 'Karłowata galaktyka o niemal kwadratowym kształcie.'],
  ['ngc3109', 'NGC 3109', '10 03 07', '-26 09', 4.3, 'Irr', 12, 80, 93, ''],
  // nearby groups
  ['ngc55', 'NGC 55', '00 14 54', '-39 11', 6.5, 'SB', 35, 80, 108, 'Spirala Magellaniczna widziana prawie z boku, w Grupie Rzeźbiarza.'],
  ['ngc300', 'NGC 300', '00 54 54', '-37 41', 6.1, 'S', 47, 40, 111, 'Spirala podobna do M33, w Grupie Rzeźbiarza.'],
  ['ngc247', 'NGC 247', '00 47 08', '-20 46', 11, 'S', 35, 75, 174, 'Spirala z wielką pustą dziurą w dysku po jednej stronie.'],
  ['ngc7793', 'NGC 7793', '23 57 50', '-32 35', 12.7, 'S', 25, 50, 98, 'Kłaczkowata spirala z Grupy Rzeźbiarza.'],
  ['ic342', 'IC 342 (Ukryta Galaktyka)', '03 46 48', '+68 06', 10.7, 'S', 37, 31, 153, 'Duża spirala widziana z góry, ale schowana za pyłem Drogi Mlecznej.'],
  ['maffei1', 'Maffei 1', '02 36 35', '+59 39', 9.8, 'E', 40, 60, 84, 'Najbliższa olbrzymia galaktyka eliptyczna, odkryta dopiero w 1968 r., bo zasłania ją pył Drogi Mlecznej.'],
  ['ngc4945', 'NGC 4945', '13 05 27', '-49 28', 12.5, 'SB', 40, 85, 43, 'Spirala z aktywnym jądrem w Grupie Centaura A.'],
  ['ngc4449', 'NGC 4449', '12 28 11', '+44 06', 12.5, 'Irr', 10, 60, 45, 'Karłowata galaktyka z bardzo intensywnym rodzeniem gwiazd.'],
  ['ngc1569', 'NGC 1569', '04 30 49', '+64 51', 10.6, 'Irr', 5, 60, 120, ''],
  ['ngc4214', 'NGC 4214', '12 15 39', '+36 20', 10, 'Irr', 8, 40, 0, ''],
  ['m94', 'M94 (Galaktyka Oko Krokodyla)', '12 50 53', '+41 07', 16, 'S', 25, 35, 115, 'Spirala z jasnym pierścieniem rodzących się gwiazd wokół jądra.'],
  ['m106', 'M106', '12 18 58', '+47 18', 24, 'SB', 70, 64, 150, 'Spirala z aktywnym jądrem; widać w niej dwa dodatkowe „widmowe” ramiona gorącego gazu.'],
  ['ngc4631', 'Galaktyka Wieloryb (NGC 4631)', '12 42 08', '+32 32', 25, 'SB', 40, 85, 86, 'Spirala widziana z boku, przypominająca wieloryba.'],
  ['ngc6946', 'Galaktyka Fajerwerk (NGC 6946)', '20 34 52', '+60 09', 25, 'SB', 40, 33, 62, 'Rekordzistka w supernowych: dziesięć w ciągu stulecia.'],
  ['ngc891', 'NGC 891', '02 22 33', '+42 21', 30, 'S', 50, 89, 22, 'Spirala widziana dokładnie z boku: tak wyglądałaby Droga Mleczna z zewnątrz.'],
  ['ngc2903', 'NGC 2903', '09 32 10', '+21 30', 30, 'SB', 50, 60, 17, ''],
  // Leo group
  ['m65', 'M65', '11 18 56', '+13 05', 35, 'S', 45, 76, 174, 'Część Tripletu Lwa.'],
  ['m66', 'M66', '11 20 15', '+12 59', 36, 'SB', 47, 65, 173, 'Część Tripletu Lwa; jej ramiona są zniekształcone przez sąsiadki.'],
  ['ngc3628', 'Galaktyka Hamburger (NGC 3628)', '11 20 17', '+13 35', 35, 'S', 50, 87, 104, 'Trzecia z Tripletu Lwa, widziana z boku, z grubym pasem pyłu i ogonem gwiazd wyrwanym przez sąsiadki.'],
  ['m95', 'M95', '10 43 58', '+11 42', 33, 'SB', 40, 40, 13, ''],
  ['m96', 'M96', '10 46 46', '+11 49', 31, 'S', 50, 50, 170, ''],
  ['m105', 'M105', '10 47 50', '+12 35', 32, 'E', 27, 40, 70, ''],
  ['ngc2841', 'NGC 2841', '09 22 03', '+50 59', 46, 'S', 60, 64, 147, 'Kłaczkowata spirala ze starym, spokojnym centrum.'],
  ['ngc7331', 'NGC 7331', '22 37 04', '+34 25', 40, 'S', 60, 75, 171, 'Uważana za bliźniaczkę Drogi Mlecznej.'],
  ['ngc4565', 'Galaktyka Igła (NGC 4565)', '12 36 21', '+25 59', 42, 'S', 70, 88, 136, 'Najsłynniejsza spirala widziana dokładnie z boku: cienka jak igła, z pasem pyłu przez środek.'],
  ['ngc1232', 'NGC 1232', '03 09 45', '-20 35', 47, 'S', 100, 30, 108, 'Wielka spirala widziana z góry.'],
  ['ngc1097', 'NGC 1097', '02 46 19', '-30 17', 45, 'SB', 50, 46, 130, 'Spirala z poprzeczką i pierścieniem gwiazd wokół aktywnego jądra.'],
  ['ngc1512', 'NGC 1512', '04 03 54', '-43 21', 38, 'SB', 35, 40, 83, ''],
  ['ngc1672', 'NGC 1672', '04 45 42', '-59 15', 50, 'SB', 37, 37, 170, ''],
  ['ngc2997', 'NGC 2997', '09 45 39', '-31 11', 40, 'S', 55, 45, 110, ''],
  ['m77', 'M77 (NGC 1068)', '02 42 41', '-00 01', 47, 'S', 50, 35, 70, 'Najjaśniejsza galaktyka Seyferta: jej jądro zasłania gruby torus pyłu.'],
  ['m108', 'M108 (Galaktyka Deska Surfingowa)', '11 11 31', '+55 40', 46, 'SB', 55, 80, 79, ''],
  ['m109', 'M109', '11 57 36', '+53 23', 83, 'SB', 90, 55, 82, ''],
  ['m102', 'Galaktyka Wrzeciono (NGC 5866)', '15 06 30', '+55 46', 50, 'S0', 30, 85, 128, 'Soczewkowata galaktyka widziana z boku, z cienkim pasem pyłu.'],
  ['ngc5907', 'Galaktyka Drzazga (NGC 5907)', '15 15 54', '+56 20', 55, 'S', 75, 87, 155, ''],
  ['ngc4414', 'NGC 4414', '12 26 27', '+31 13', 62, 'S', 28, 55, 155, ''],
  ['izw18', 'I Zwicky 18', '09 34 02', '+55 14', 59, 'Irr', 3, 40, 0, 'Bardzo prymitywna galaktyka, prawie bez cięższych pierwiastków: podobna do pierwszych galaktyk.'],
  ['ngc1052df2', 'NGC 1052-DF2', '02 41 46', '-08 24', 65, 'UDG', 8, 30, 0, 'Galaktyka prawie bez ciemnej materii, odkrycie z 2018 r., wciąż dyskutowane.'],
  // Virgo cluster
  ['m49', 'M49', '12 29 47', '+08 00', 56, 'E', 80, 50, 155, 'Najjaśniejsza galaktyka Gromady w Pannie.'],
  ['m60', 'M60', '12 43 40', '+11 33', 57, 'E', 60, 40, 105, 'Olbrzymia eliptyczna z czarną dziurą ok. 4,5 mld mas Słońca.'],
  ['m84', 'M84', '12 25 04', '+12 53', 60, 'E', 50, 30, 135, ''],
  ['m86', 'M86', '12 26 12', '+12 57', 52, 'E', 60, 50, 128, 'Leci przez Gromadę w Pannie tak szybko, że gorący gaz gromady zdmuchuje z niej gaz.'],
  ['m89', 'M89', '12 35 40', '+12 33', 50, 'E', 40, 10, 0, 'Prawie idealnie kulista.'],
  ['m59', 'M59', '12 42 02', '+11 39', 60, 'E', 45, 60, 165, ''],
  ['m85', 'M85', '12 25 24', '+18 11', 60, 'S0', 60, 40, 12, ''],
  ['m58', 'M58', '12 37 44', '+11 49', 62, 'SB', 50, 48, 95, ''],
  ['m61', 'M61', '12 21 55', '+04 28', 52, 'SB', 50, 20, 162, ''],
  ['m88', 'M88', '12 31 59', '+14 25', 47, 'S', 65, 64, 140, ''],
  ['m90', 'M90', '12 36 50', '+13 10', 58, 'S', 80, 64, 22, 'Jedna z niewielu galaktyk, które się do nas zbliżają.'],
  ['m91', 'M91', '12 35 27', '+14 30', 63, 'SB', 50, 38, 110, ''],
  ['m98', 'M98', '12 13 48', '+14 54', 44, 'S', 60, 80, 153, ''],
  ['m99', 'M99', '12 18 50', '+14 25', 50, 'S', 40, 32, 0, ''],
  ['m100', 'M100', '12 22 55', '+15 49', 55, 'S', 54, 30, 30, 'Wielka spirala z dwoma wyraźnymi ramionami.'],
  ['ngc4216', 'NGC 4216', '12 15 54', '+13 09', 55, 'S', 50, 85, 19, ''],
  // Fornax and beyond
  ['ngc1316', 'Fornax A (NGC 1316)', '03 22 42', '-37 12', 62, 'R', 50, 50, 50, 'Radiogalaktyka po połknięciu mniejszej galaktyki, z dwoma olbrzymimi płatami radiowymi.'],
  ['ngc1399', 'NGC 1399', '03 38 29', '-35 27', 66, 'E', 65, 30, 0, 'Olbrzymia eliptyczna w centrum Gromady w Piecu.'],
  ['ngc1427a', 'NGC 1427A', '03 40 09', '-35 37', 52, 'Irr', 10, 30, 0, 'Galaktyka wpadająca do Gromady w Piecu.'],
  ['ngc2207', 'NGC 2207 i IC 2163', '06 16 22', '-21 22', 80, 'M', 60, 35, 0, 'Dwie spirale w początkach zderzenia.'],
  ['ngc2770', 'NGC 2770', '09 09 34', '+33 08', 88, 'S', 50, 80, 148, 'Galaktyka supernowych.'],
  ['ngc3370', 'NGC 3370', '10 47 04', '+17 16', 98, 'S', 50, 55, 148, ''],
  ['ngc3311', 'NGC 3311', '10 36 43', '-27 32', 160, 'E', 70, 30, 0, 'Olbrzymia eliptyczna w centrum Gromady w Hydrze.'],
  ['ngc6872', 'Galaktyka Kondor (NGC 6872)', '20 16 57', '-70 46', 212, 'SB', 260, 60, 66, 'Jedna z największych znanych spiral: ponad 500 000 lat św. rozpiętości, rozciągnięta przez sąsiadkę.'],
  ['eso137', 'ESO 137-001 (galaktyka meduza)', '16 13 27', '-60 45', 220, 'J', 30, 60, 10, 'Galaktyka-meduza: pędzi przez gromadę w Węgielnicy, a gorący gaz gromady wyrywa z niej ogony gazu długie na 260 000 lat św.'],
  ['ugc2885', 'Galaktyka Rubin (UGC 2885)', '03 53 02', '+35 35', 232, 'S', 230, 50, 40, 'Jedna z największych spiral, 2,5 razy szersza od Drogi Mlecznej. Nazwana na cześć Very Rubin.'],
  ['ngc1275', 'Perseusz A (NGC 1275)', '03 19 48', '+41 30', 237, 'R', 60, 40, 0, 'Centralna galaktyka Gromady w Perseuszu, otoczona siecią czerwonych włókien gazu. Dźwięk jej czarnej dziury to najniższa znana nuta: si bemol 57 oktaw poniżej środkowego C.'],
  ['arp220', 'Arp 220', '15 34 57', '+23 30', 250, 'M', 40, 50, 0, 'Dwie galaktyki w ostatniej fazie zlewania; rodzą się tu gwiazdy setki razy szybciej niż w Drodze Mlecznej.'],
  ['arp273', 'Arp 273 (Róża)', '02 21 28', '+39 22', 300, 'M', 60, 30, 0, 'Para galaktyk, której większa przypomina różę.'],
  ['mice', 'Myszy (NGC 4676)', '12 46 10', '+30 44', 300, 'M', 80, 60, 0, 'Dwie zderzające się galaktyki z długimi ogonami jak u myszy.'],
  ['dragonfly44', 'Dragonfly 44', '13 00 58', '+26 58', 330, 'UDG', 30, 30, 0, 'Ultra-rozmyta galaktyka w Gromadzie w Warkoczu: rozmiarami jak Droga Mleczna, ale ma 100 razy mniej gwiazd.'],
  ['tadpole', 'Galaktyka Kijanka (UGC 10214)', '16 06 04', '+55 25', 420, 'T', 50, 60, 30, 'Mniejsza galaktyka przeleciała obok i wyrwała ogon gwiazd długi na 280 000 lat św.'],
  ['ic2497', 'IC 2497 i Voorwerp Hanny', '09 41 04', '+34 43', 650, 'S', 40, 60, 0, 'Obok galaktyki świeci zielony obłok gazu, oświetlony przez kwazar, który zgasł zaledwie 100 000 lat temu. Odkryła go nauczycielka Hanny van Arkel w projekcie Galaxy Zoo.'],
  ['cyga', 'Łabędź A (Cygnus A)', '19 59 28', '+40 44', 'z0.0561', 'R', 70, 60, 110, 'Najjaśniejsza radiogalaktyka na niebie: dżety z czarnej dziury pompują energię w płaty radiowe oddalone o 300 000 lat św.'],
  ['malin1', 'Malin 1', '12 36 59', '+14 20', 'z0.0827', 'S', 325, 38, 50, 'Olbrzymia spirala o bardzo niskiej jasności: dysk ma ok. 650 000 lat św. średnicy, ponad 6 razy więcej niż Droga Mleczna.'],
  ['hera', 'Herkules A', '16 51 08', '+04 59', 'z0.155', 'R', 80, 80, 100, 'Radiogalaktyka z dżetami na 1,5 mln lat św., zasilana czarną dziurą ok. 2,5 mld mas Słońca.'],
  // v0.18: more nearby spirals, dwarfs, peculiar and colliding galaxies, rings, radio galaxies, blazars and quasars,
  // and the farthest galaxies seen by JWST (types H early clumpy galaxy, Q quasar, O ring, RG giant radio galaxy)
  ['ngc2403', 'NGC 2403', '07 36 51', '+65 36', 10, 'S', 25, 60, 124, 'Jasna spirala w Żyrafie, podobna do M33.'],
  ['ngc2976', 'NGC 2976', '09 47 15', '+67 55', 12, 'S', 6, 65, 143, 'Mała spirala w grupie M81, bez wyraźnych ramion.'],
  ['ngc3077', 'NGC 3077', '10 03 19', '+68 44', 12.8, 'Irr', 8, 40, 45, 'Zaburzona galaktyka w grupie M81, połączona z nią mostem gazu.'],
  ['holm2', 'Holmberg II', '08 19 05', '+70 43', 11, 'Irr', 10, 40, 15, 'Karłowata galaktyka z wielkimi bąblami gazu wydmuchanymi przez supernowe.'],
  ['ic2574', 'Galaktyka Coddingtona (IC 2574)', '10 28 23', '+68 25', 13, 'Irr', 25, 70, 50, ''],
  ['ngc4236', 'NGC 4236', '12 16 42', '+69 28', 14, 'SB', 40, 75, 162, ''],
  ['ngc6503', 'NGC 6503 (zagubiona w kosmosie)', '17 49 27', '+70 09', 18, 'S', 15, 75, 123, 'Samotna spirala na skraju Pustki Lokalnej.'],
  ['ngc5474', 'NGC 5474', '14 05 02', '+53 40', 21, 'S', 12, 30, 0, 'Spirala z jądrem przesuniętym od środka przez grawitację M101.'],
  ['ngc3344', 'NGC 3344', '10 43 31', '+24 55', 22.5, 'SB', 20, 25, 0, ''],
  ['ngc3521', 'NGC 3521', '11 05 49', '-00 02', 26, 'S', 40, 63, 163, 'Kłaczkowata spirala z rozległą otoczką strumieni gwiazd.'],
  ['ngc4559', 'NGC 4559', '12 35 58', '+27 58', 29, 'S', 55, 65, 150, ''],
  ['ngc925', 'NGC 925', '02 27 17', '+33 35', 30, 'SB', 45, 55, 102, ''],
  ['ngc2683', 'Galaktyka UFO (NGC 2683)', '08 52 41', '+33 25', 30, 'SB', 35, 83, 44, 'Spirala widziana prawie z boku, podobna do latającego spodka.'],
  ['ngc6744', 'NGC 6744', '19 09 46', '-63 51', 30, 'SB', 85, 50, 15, 'Jedna z galaktyk najbardziej podobnych do Drogi Mlecznej, tylko dwa razy większa.'],
  ['ngc7090', 'NGC 7090', '21 36 29', '-54 33', 30, 'S', 25, 89, 128, ''],
  ['ngc3115', 'Galaktyka Wrzeciono (NGC 3115)', '10 05 14', '-07 43', 32, 'S0', 30, 85, 43, 'Soczewkowata galaktyka z czarną dziurą ok. 1 mld mas Słońca.'],
  ['ngc1023', 'NGC 1023', '02 40 24', '+39 04', 36, 'S0', 35, 75, 87, ''],
  ['ngc7424', 'NGC 7424', '22 57 18', '-41 04', 37.5, 'SB', 50, 30, 0, ''],
  ['ngc1566', 'Hiszpańska Tancerka (NGC 1566)', '04 20 00', '-54 56', 40, 'S', 50, 35, 60, 'Spirala z aktywnym jądrem, którego jasność zmienia się w ciągu miesięcy.'],
  ['ngc3184', 'NGC 3184', '10 18 17', '+41 25', 40, 'S', 35, 15, 135, ''],
  ['ngc1792', 'NGC 1792', '05 05 14', '-37 59', 40, 'S', 30, 63, 137, ''],
  ['ngc7814', 'Małe Sombrero (NGC 7814)', '00 03 15', '+16 09', 40, 'S', 40, 88, 135, ''],
  ['ngc4725', 'NGC 4725', '12 50 27', '+25 30', 41, 'SB', 60, 45, 35, 'Rzadka spirala z jednym ramieniem.'],
  ['ngc1433', 'NGC 1433', '03 42 01', '-47 13', 46, 'SB', 40, 30, 94, ''],
  ['ngc2442', 'Galaktyka Hak (NGC 2442)', '07 36 24', '-69 32', 50, 'SB', 50, 30, 40, 'Dwa zniekształcone ramiona w kształcie haka na mięso.'],
  ['ngc1559', 'NGC 1559', '04 17 36', '-62 47', 50, 'SB', 40, 60, 64, ''],
  ['ngc3079', 'NGC 3079', '10 01 58', '+55 41', 50, 'SB', 40, 85, 165, 'Z jej centrum wyrasta gorący bąbel gazu wydmuchany przez gwiazdy i czarną dziurę.'],
  ['ngc7217', 'NGC 7217', '22 07 52', '+31 22', 52, 'S', 30, 30, 85, ''],
  ['ngc4535', 'NGC 4535', '12 34 20', '+08 12', 54, 'SB', 45, 45, 0, ''],
  ['ngc4013', 'NGC 4013', '11 58 31', '+43 57', 55, 'S', 30, 89, 66, ''],
  ['ngc5643', 'NGC 5643', '14 32 41', '-44 10', 55, 'SB', 50, 30, 0, ''],
  ['ngc4762', 'NGC 4762', '12 52 56', '+11 14', 58, 'S0', 50, 88, 32, ''],
  ['ngc3310', 'NGC 3310', '10 38 46', '+53 30', 59, 'S', 20, 40, 0, 'Spirala w trakcie wybuchu gwiazdotwórczego, po zderzeniu z mniejszą galaktyką.'],
  ['ngc5033', 'NGC 5033', '13 13 28', '+36 36', 60, 'S', 50, 65, 170, ''],
  ['ngc5005', 'NGC 5005', '13 10 56', '+37 03', 60, 'SB', 45, 65, 65, ''],
  ['ngc5247', 'NGC 5247', '13 38 03', '-17 53', 60, 'S', 50, 30, 20, ''],
  ['ngc4651', 'Galaktyka Parasol (NGC 4651)', '12 43 43', '+16 24', 62, 'T', 30, 50, 80, 'Z boku ciągnie się strumień gwiazd rozerwanej galaktyki-satelity, jak rączka parasola.'],
  ['ngc1398', 'NGC 1398', '03 38 52', '-26 20', 65, 'SB', 68, 45, 100, ''],
  ['ngc2768', 'NGC 2768', '09 11 38', '+60 02', 65, 'E', 50, 50, 90, ''],
  ['ngc2525', 'NGC 2525', '08 05 38', '-11 26', 70, 'SB', 30, 50, 70, ''],
  ['ngc7742', 'Jajko Sadzone (NGC 7742)', '23 44 16', '+10 46', 72, 'S', 15, 10, 0, 'Spirala z jasnym pierścieniem wokół żółtego jądra, wygląda jak jajko sadzone.'],
  ['ngc6814', 'NGC 6814', '19 42 41', '-10 19', 75, 'SB', 40, 20, 0, ''],
  ['ngc1350', 'NGC 1350', '03 31 08', '-33 38', 85, 'SB', 65, 60, 0, ''],
  ['ngc4027', 'NGC 4027', '11 59 30', '-19 16', 85, 'SB', 30, 40, 0, ''],
  ['ngc7479', 'NGC 7479', '23 04 57', '+12 19', 110, 'SB', 70, 40, 25, 'Spirala z poprzeczką, której dżet radiowy kręci się w przeciwną stronę niż ramiona.'],
  ['leoa', 'Leo A', '09 59 26', '+30 45', 2.6, 'Irr', 2, 40, 0, ''],
  ['sagdig', 'Karzeł Nieregularny w Strzelcu', '19 29 59', '-17 41', 3.4, 'Irr', 1.5, 40, 0, ''],
  ['crater2', 'Krater II', '11 49 14', '-18 24', 0.38, 'UDG', 3.5, 30, 0, 'Jedna z największych i najbardziej rozmytych satelitarnych galaktyk Drogi Mlecznej.'],
  ['cetusd', 'Karzeł w Wielorybie', '00 26 11', '-11 02', 2.5, 'dE', 2, 50, 63, ''],
  ['and1', 'Andromeda I', '00 45 40', '+38 02', 2.4, 'dE', 1.5, 40, 0, ''],
  ['and3', 'Andromeda III', '00 35 34', '+36 30', 2.4, 'dE', 1, 50, 0, ''],
  ['piscesd', 'Karzeł w Rybach (LGS 3)', '01 03 55', '+21 53', 2.0, 'Irr', 0.6, 40, 0, ''],
  ['ngc4567', 'Bliźnięta Syjamskie (NGC 4567/4568)', '12 36 33', '+11 15', 60, 'M', 40, 50, 0, 'Dwie spirale w Pannie, które na niebie zachodzą na siebie.'],
  ['eyes', 'Oczy (NGC 4435/4438)', '12 27 45', '+13 02', 52, 'M', 40, 50, 0, 'Para galaktyk w Pannie; NGC 4438 jest mocno rozszarpana.'],
  ['m194', 'Galaktyka Meduza (NGC 4194)', '12 14 09', '+54 31', 130, 'M', 25, 40, 0, ''],
  ['arp299', 'Arp 299 (NGC 3690)', '11 28 32', '+58 33', 134, 'M', 30, 50, 0, 'Dwie zlewające się galaktyki; w ostatnich dekadach wybuchło tu kilkanaście supernowych.'],
  ['ngc922', 'NGC 922', '02 25 04', '-24 47', 150, 'O', 40, 30, 0, 'Pierścień gwiazd powstały po przelocie karłowatej galaktyki przez środek.'],
  ['ngc4650a', 'NGC 4650A (galaktyka z pierścieniem biegunowym)', '12 44 49', '-40 43', 130, 'O', 25, 70, 0, 'Pierścień gwiazd i gazu krąży nad biegunami galaktyki, prostopadle do jej dysku.'],
  ['ngc660', 'NGC 660', '01 43 02', '+13 38', 45, 'O', 25, 60, 0, 'Galaktyka z pierścieniem biegunowym, w której jądro w 2012 r. rozbłysło tysiąc razy.'],
  ['arp142', 'Pingwin i Jajko (Arp 142)', '09 37 44', '+02 45', 326, 'M', 70, 40, 0, 'Spirala rozciągnięta w kształt pingwina obok jajowatej galaktyki eliptycznej.'],
  ['arp87', 'Arp 87', '11 40 44', '+22 26', 300, 'M', 60, 50, 0, 'Most gwiazd i gazu łączący dwie galaktyki.'],
  ['arp240', 'Arp 240 (NGC 5257/5258)', '13 39 55', '+00 50', 300, 'M', 60, 30, 0, ''],
  ['ngc6240', 'NGC 6240', '16 52 59', '+02 24', 400, 'M', 50, 50, 0, 'Zlewające się galaktyki z dwiema (a może trzema) supermasywnymi czarnymi dziurami w środku.'],
  ['arp107', 'Arp 107', '10 52 15', '+30 04', 465, 'M', 50, 40, 0, ''],
  ['mayall', 'Obiekt Mayalla (Arp 148)', '11 03 54', '+40 51', 500, 'M', 40, 40, 0, 'Pierścień i „trzonek” po zderzeniu dwóch galaktyk.'],
  ['iizw96', 'II Zw 96', '20 57 24', '+17 07', 500, 'M', 40, 40, 0, ''],
  ['arp147', 'Arp 147', '03 11 18', '+01 18', 430, 'O', 30, 30, 0, 'Para galaktyk: jedna przebiła drugą i zostawiła niebieski pierścień rodzących się gwiazd.'],
  ['am0644', 'Pierścień Lindsaya–Shapleya (AM 0644-741)', '06 43 06', '-74 13', 300, 'O', 75, 50, 0, 'Pierścień gwiazd szeroki na 150 000 lat św.'],
  ['ugc12591', 'UGC 12591', '23 25 21', '+29 00', 400, 'S0', 115, 80, 75, 'Najszybciej wirująca znana galaktyka: dysk kręci się z prędkością ok. 500 km/s.'],
  ['ngc6166', 'NGC 6166', '16 28 38', '+39 33', 'z0.030', 'R', 150, 50, 35, 'Olbrzymia eliptyczna w centrum Abell 2199, z dżetami radiowymi (3C 338).'],
  ['ngc4874', 'NGC 4874', '12 59 36', '+27 58', 320, 'E', 80, 30, 0, 'Druga olbrzymia galaktyka w centrum Gromady w Warkoczu, otoczona tysiącami gromad kulistych.'],
  ['eso383', 'ESO 383-76', '13 47 28', '-32 51', 'z0.039', 'E', 220, 50, 20, 'Centralna galaktyka Abell 3571, jedna z największych znanych galaktyk.'],
  ['comet', 'Galaktyka Kometa', '23 51 40', '-26 05', 'z0.096', 'J', 30, 50, 60, 'Spirala pędząca przez gromadę Abell 2667 z prędkością 3,5 mln km/h, z ogonem gazu długim na 600 000 lat św.'],
  ['ngc383', '3C 31 (NGC 383)', '01 07 25', '+32 25', 'z0.017', 'R', 50, 60, 70, 'Radiogalaktyka z dżetami długimi na ok. 3 mln lat św.'],
  ['pictora', 'Pictor A', '05 19 50', '-45 47', 'z0.035', 'R', 60, 70, 100, 'Radiogalaktyka z dżetem uderzającym w gorący punkt oddalony o 800 000 lat św.'],
  ['mrk421', 'Markarian 421', '11 04 27', '+38 12', 'z0.031', 'R', 40, 0, 0, 'Blazar: patrzymy dokładnie wzdłuż jego dżetu, dlatego świeci aż w promieniach gamma.'],
  ['mrk231', 'Markarian 231', '12 56 14', '+56 52', 'z0.042', 'M', 40, 40, 0, 'Najbliższy kwazar, w galaktyce po zderzeniu; może mieć w środku dwie czarne dziury.'],
  ['3c236', '3C 236', '10 06 02', '+34 54', 'z0.1', 'RG', 7500, 75, 120, 'Olbrzymia radiogalaktyka: płaty radiowe rozpięte na ok. 15 mln lat św.'],
  ['alcyoneus', 'Alcyoneus', '08 14 22', '+52 24', 'z0.247', 'RG', 8000, 70, 60, 'Jedna z największych znanych radiogalaktyk (2022): dżety i płaty na ok. 16 mln lat św.'],
  ['oj287', 'OJ 287', '08 54 49', '+20 06', 'z0.306', 'Q', 25, 20, 0, 'Blazar z parą supermasywnych czarnych dziur: mniejsza co 12 lat przebija dysk większej i wywołuje rozbłysk.'],
  ['3c279', '3C 279', '12 56 11', '-05 47', 'z0.536', 'Q', 25, 10, 0, 'Jeden z najjaśniejszych blazarów w promieniach gamma.'],
  ['twinqso', 'Podwójny Kwazar (QSO 0957+561)', '10 01 21', '+55 54', 'z1.41', 'Q', 20, 40, 0, 'Pierwsza odkryta soczewka grawitacyjna (1979): jeden kwazar widziany podwójnie przez galaktykę na pierwszym planie.'],
  ['einsteincross', 'Krzyż Einsteina (Q2237+030)', '22 40 30', '+03 21', 'z1.695', 'Q', 20, 40, 0, 'Kwazar, którego obraz galaktyka na pierwszym planie rozszczepia na cztery, ułożone w krzyż.'],
  ['horseshoe', 'Kosmiczna Podkowa', '11 48 33', '+19 30', 'z2.38', 'H', 10, 40, 0, 'Galaktyka rozciągnięta w niemal pełny pierścień Einsteina przez masywną galaktykę na pierwszym planie.'],
  ['cloverleaf', 'Kwazar Koniczyna (H1413+117)', '14 15 46', '+11 29', 'z2.56', 'Q', 25, 30, 0, 'Kwazar widziany jako cztery obrazy dzięki soczewce grawitacyjnej.'],
  ['apm08279', 'APM 08279+5255', '08 31 42', '+52 45', 'z3.91', 'Q', 30, 30, 0, 'Kwazar otoczony największym znanym zbiornikiem wody: 140 bilionów razy więcej niż we wszystkich ziemskich oceanach.'],
  ['spt0418', 'SPT0418-47', '04 18 40', '-47 52', 'z4.225', 'S', 15, 30, 0, 'Spokojny dysk podobny do Drogi Mlecznej, choć Wszechświat miał zaledwie 1,4 mld lat; widziany jako pierścień Einsteina.'],
  ['wolfedisk', 'Dysk Wolfe', '08 17 41', '+13 52', 'z4.26', 'S', 35, 40, 0, 'Masywny, wirujący dysk z czasów, gdy Wszechświat miał 1,5 mld lat. Zaskoczył astronomów, bo tak wcześnie nie spodziewano się tak uporządkowanych galaktyk.'],
  ['babyboom', 'Galaktyka Baby Boom', '10 00 55', '+02 35', 'z4.55', 'H', 6, 40, 0, 'Rekordowy „wyż demograficzny”: rodzi ok. 1000 gwiazd rocznie, Droga Mleczna tylko kilka.'],
  ['sdssj0100', 'SDSS J0100+2802', '01 00 13', '+28 02', 'z6.33', 'Q', 25, 30, 0, 'Najjaśniejszy kwazar wczesnego Wszechświata, z czarną dziurą 12 mld mas Słońca już 900 mln lat po Wielkim Wybuchu.'],
  ['a1689zd1', 'A1689-zD1', '13 11 30', '-01 19', 'z7.13', 'H', 3, 30, 0, 'Wczesna galaktyka powiększona soczewką gromady Abell 1689; już zawiera pył.'],
  ['ulas1342', 'ULAS J1342+0928', '13 42 08', '+09 29', 'z7.54', 'Q', 20, 30, 0, 'Kwazar z czarną dziurą 800 mln mas Słońca, widziany 690 mln lat po Wielkim Wybuchu.'],
  ['maisie', 'Galaktyka Maisie', '14 19 46', '+52 57', 'z11.4', 'H', 1.2, 30, 0, 'Jedna z pierwszych galaktyk odkrytych przez Webba (2022), nazwana na cześć córki odkrywcy.'],
  ['jadesz13', 'JADES-GS-z13-0', '03 32 36', '-27 46', 'z13.2', 'H', 1, 30, 0, 'Galaktyka z widmem potwierdzonym przez Webba, 320 mln lat po Wielkim Wybuchu.'],
  ['hd1', 'HD1 (kandydatka)', '10 01 51', '+02 33', 'z13.27', 'H', 1.5, 30, 0, 'Kandydatka na jedną z najdalszych galaktyk; odległość nie jest jeszcze potwierdzona widmem.'],
];

// ---------------------------------------------------------------- compact groups: [id, name, RA, Dec, distance (Mly), members (S spiral, E elliptical, I irregular), radius (kly), note]
const GROUPS = [
  ['stephan', 'Kwintet Stephana', '22 35 58', '+33 57', 290, 'SSSES', 150, 'Pierwsza odkryta zwarta grupa galaktyk (1877). Cztery z nich zderzają się; piąta, NGC 7320, jest dużo bliżej i tylko przypadkiem stoi na tej samej linii.'],
  ['seyfert6', 'Sekstet Seyferta', '15 59 11', '+20 45', 190, 'SSES', 50, 'Jedna z najgęstszych znanych grup: cztery galaktyki w obszarze mniejszym niż Droga Mleczna. Piąty członek to galaktyka tła, a szósty to tylko ogon gwiazd.'],
  ['copeland', 'Septet Copelanda', '11 37 50', '+21 59', 490, 'SSSESSS', 120, 'Zwarta grupa siedmiu galaktyk w Lwie.'],
  ['roberts', 'Kwartet Roberta', '00 21 30', '-64 50', 160, 'SSSI', 80, 'Cztery oddziałujące galaktyki, w których rodzą się nowe gwiazdy.'],
  ['wild3', 'Tryplet Wilda', '11 46 45', '-03 51', 200, 'SSS', 60, 'Trzy galaktyki połączone mostami gwiazd.'],
  ['hcg87', 'Zwarta grupa Hicksona 87', '20 48 11', '-19 50', 400, 'SSE', 80, 'Trzy galaktyki tak blisko, że za kilkaset milionów lat zleją się w jedną.'],
  ['hcg7', 'Zwarta grupa Hicksona 7', '00 39 23', '+00 52', 190, 'SSSS', 100, ''],
  ['hcg40', 'Zwarta grupa Hicksona 40', '09 38 54', '-04 51', 300, 'ESSSS', 60, 'Pięć galaktyk w obszarze 2 razy mniejszym niż Droga Mleczna.'],
  ['hcg31', 'Zwarta grupa Hicksona 31', '05 01 38', '-04 15', 166, 'SIIS', 50, 'Galaktyki karłowate w trakcie zlewania się, pełne młodych gwiazd.'],
];

// ---------------------------------------------------------------- superclusters, walls, quasar groups, voids:
// [id, name, RA, Dec, distance (Mly or 'z'), radius (Mly), shape, kind, note]
// shape: nodes count and flags: c chain, s sheet, v void (shell), r ring; axes a:x,y,z
const SUPERS = [
  ['localvoid', 'Pustka Lokalna', '18 38', '+18 00', 90, 75, 'v', 'void', 'Pusta przestrzeń tuż obok Grupy Lokalnej. Jej „wypychanie” odpowiada za część ruchu Drogi Mlecznej.'],
  ['southsc', 'Supergromada Południowa', '03 30', '-30 00', 65, 45, '10 s a:1,0.5,0.3', 'super', 'Gromady w Piecu, Erydanie i Złotej Rybie: sąsiedni płat galaktyk, część Laniakei.'],
  ['hydracen', 'Supergromada Hydry–Centaura', '11 40', '-35 00', 150, 70, '12 a:1,0.5,0.35', 'super', 'Gromady w Hydrze, Centaurze i Węgielnicy: rdzeń Laniakei, blisko Wielkiego Atraktora.'],
  ['pavoindus', 'Supergromada Pawia–Indianina', '20 00', '-55 00', 200, 90, '10 a:1,0.45,0.3', 'super', 'Gałąź Laniakei z gromadą w Pawiu i gromadami w Indianinie.'],
  ['ophsc', 'Supergromada Wężownika', '17 12', '-23 00', 'z0.028', 70, '9 a:1,0.6,0.4', 'super', 'Ukryta za centrum Drogi Mlecznej, odkryta dopiero w promieniach X. Leży po drugiej stronie Pustki Lokalnej.'],
  ['leosc', 'Supergromada w Lwie', '11 12', '+23 00', 'z0.032', 80, '9 a:1,0.5,0.35', 'super', 'Gromady Abell 1185 i Abell 1228 i ich otoczenie.'],
  ['microsc', 'Supergromada w Mikroskopie', '21 00', '-30 00', 'z0.06', 80, '8 a:1,0.5,0.4', 'super', ''],
  ['umasc', 'Supergromada Wielkiej Niedźwiedzicy', '11 30', '+55 00', 'z0.06', 120, '14 a:1,0.5,0.35', 'super', ''],
  ['velasc', 'Supergromada w Żaglu', '09 45', '-51 00', 'z0.06', 200, '22 a:1,0.6,0.4', 'super', 'Ogromna supergromada odkryta w 2016 r. za pasem Drogi Mlecznej, gdzie pył zasłania niebo. Może być masywniejsza niż Shapley.'],
  ['bootessc', 'Supergromada w Wolarzu', '14 50', '+31 00', 'z0.07', 100, '10 a:1,0.6,0.45', 'super', ''],
  ['crbsc', 'Supergromada Korony Północnej', '15 24', '+29 00', 'z0.072', 100, '8 a:1,0.5,0.35', 'super', 'Gromady Abell 2061, 2065, 2067, 2079, 2089 i 2092: jedna z najgęstszych supergromad.'],
  ['hooleilana', 'Hoʻoleilana (bąbel barionowych oscylacji akustycznych)', '14 40', '+35 00', 'z0.068', 500, 'r a:1,1,0.35', 'super', 'Odkryta w 2023 r. powłoka galaktyk o średnicy ok. miliarda lat św.: zastygła fala dźwiękowa z młodego Wszechświata. Nazwa po hawajsku: „przebudzenie”. Położenie środka przybliżone.'],
  ['caelum', 'Supergromada w Rylcu', '04 48', '-38 00', 'z0.1', 450, '28 a:1,0.5,0.3', 'super', 'Jedna z największych znanych supergromad (opisana w 2022 r.): ok. 550 000 galaktyk na długości ok. 900 mln lat św.'],
  ['spwall', 'Ściana Bieguna Południowego', '00 00', '-80 00', 520, 700, '20 c s a:1,0.2,0.08', 'super', 'Zakrzywiona ściana galaktyk długa na 1,4 mld lat św., ukryta za Drogą Mleczną i odkryta w 2020 r.'],
  ['sculptsc', 'Supergromada w Rzeźbiarzu', '00 36', '-28 00', 'z0.11', 130, '14 a:1,0.5,0.35', 'super', ''],
  ['aquarsc', 'Supergromada w Wodniku', '23 00', '-20 00', 'z0.11', 100, '10 a:1,0.5,0.4', 'super', ''],
  ['giantvoid', 'Wielka Pustka w Psach Gończych', '13 00', '+40 00', 'z0.13', 500, 'v', 'void', 'Jedna z największych znanych pustek, ok. miliarda lat św. średnicy, z zaledwie kilkoma gromadami w środku.'],
  ['eridanusvoid', 'Superpustka w Erydanie (Zimna Plama)', '03 15', '-19 30', 'z0.2', 500, 'v', 'void', 'Możliwa ogromna pustka na linii Zimnej Plamy w promieniowaniu tła. Czy wyjaśnia tę plamę, wciąż się dyskutuje.'],
  ['bossgw', 'Wielka Ściana BOSS', '10 20', '+40 00', 'z0.47', 500, '18 c s a:1,0.35,0.15', 'super', 'Kompleks supergromad z przeglądu SDSS-BOSS (2016), ok. miliarda lat św. długości: jedna z największych znanych struktur.'],
  ['bigring', 'Wielki Pierścień', '10 40', '+26 00', 'z0.8', 650, 'r a:1,1,0.1', 'super', 'Prawie idealny pierścień galaktyk o średnicy 1,3 mld lat św., odkryty w 2024 r. przez Alexię Lopez. Położenie przybliżone.'],
  ['giantarc', 'Gigantyczny Łuk', '11 05', '+18 00', 'z0.8', 1650, '26 c a:1,0.12,0.06', 'super', 'Łuk galaktyk długi na 3,3 mld lat św., odkryty w 2021 r. w świetle odległych kwazarów. Położenie przybliżone.'],
  ['hlqg', 'Huge-LQG (wielka grupa kwazarów)', '10 49', '+14 00', 'z1.27', 2000, '30 q73 a:1,0.5,0.2', 'super', 'Grupa 73 kwazarów rozciągnięta na ok. 4 mld lat św. (2013). Czy to jedna struktura, wciąż się dyskutuje.'],
  ['cclqg', 'Grupa kwazarów Clowesa–Campusano', '10 47', '+05 00', 'z1.28', 1000, '18 q34 a:1,0.5,0.25', 'super', 'Grupa 34 kwazarów, sąsiadka Huge-LQG.'],
  ['hyperion', 'Proto-supergromada Hyperion', '10 00 30', '+02 13', 'z2.45', 200, '7 a:1,0.7,0.5', 'super', 'Największa znana struktura z czasów, gdy Wszechświat miał 2,3 mld lat: zalążek supergromady o masie ok. 5·10¹⁵ mas Słońca.'],
  ['ssa22', 'Protogromada SSA22', '22 17 34', '+00 17', 'z3.09', 60, '5 a:1,0.8,0.6', 'super', 'Zalążek gromady 2 mld lat po Wielkim Wybuchu, pełen olbrzymich świecących obłoków wodoru (bąbli Lyman-alfa).'],
  // v0.18
  ['taurusvoid', 'Pustka Byka', '03 50', '+15 00', 200, 60, 'v', 'void', 'Pusta przestrzeń oddzielająca Laniakeę od supergromady Perseusza–Ryb.'],
  ['normawall', 'Ściana Węgielnicy', '16 00', '-60 00', 220, 120, '14 c s a:1,0.25,0.12', 'super', 'Ściana gromad przechodząca przez Wielki Atraktor, w większości schowana za pasem Drogi Mlecznej.'],
  ['sculptwall', 'Ściana Rzeźbiarza (Ściana Południowa)', '00 30', '-35 00', 330, 150, '14 c s a:1,0.25,0.1', 'super', 'Długa ściana galaktyk na południowym niebie, za Supergromadą Południową.'],
  ['dipolerep', 'Odpychacz Dipolowy', '01 25', '+31 00', 700, 200, 'v', 'void', 'Rozległy obszar z małą ilością materii po przeciwnej stronie nieba niż Shapley. Razem pchają i ciągną Drogę Mleczną z prędkością ok. 630 km/s. Położenie przybliżone (2017).'],
  ['a2142sc', 'Supergromada Abell 2142', '15 58', '+27 14', 'z0.09', 60, '7 a:1,0.4,0.3', 'super', 'Zwarta supergromada wokół gromady Abell 2142, która za kilka miliardów lat może się zapaść w jedną olbrzymią gromadę.'],
  ['quipu', 'Quipu', '04 30', '-05 00', 520, 650, 'p', 'super', 'Największa struktura bliskiego Wszechświata (2025): łańcuch 68 gromad długi na ok. 1,3 mld lat św. i masie ok. 2,4·10¹⁷ mas Słońca. Ciągnie się przez niebo od Malarza i Kila przez Rufę, Zająca, Erydan, Byka i Trójkąt do Perseusza. Nazwa od inkaskiego zapisu sznurkowego. Przebieg przybliżony.'],
  ['sculptpeg', 'Superstruktura Rzeźbiarza–Pegaza', '00 10', '-05 00', 600, 400, 'p', 'super', 'Jedna z pięciu superstruktur opisanych w 2025 r. razem z Quipu. Przebieg przybliżony.'],
  ['sercrb', 'Superstruktura Węża–Korony Północnej', '15 40', '+18 00', 650, 300, 'p', 'super', 'Jedna z pięciu superstruktur opisanych w 2025 r. razem z Quipu; na niebie nakłada się na Supergromadę w Herkulesie. Przebieg przybliżony.'],
  ['einasto', 'Supergromada Einasto', '13 58 32', '+03 22', 'z0.2493', 181, '30 a:1,0.6,0.4', 'super', 'Najmasywniejsza supergromada katalogu SDSS (2023): ok. 2,6·10¹⁶ mas Słońca, 54 gromady (m.in. Abell 1835), ok. 360 mln lat św. średnicy. Nazwana na cześć estońskiego astronoma Jaana Einasto, współodkrywcy sieci kosmicznej.'],
  ['scl5', 'Supergromada SCl 5 w Rybach', '00 12 54', '+08 23', 'z0.3625', 200, '22 a:1,0.55,0.4', 'super', 'Piąta najmasywniejsza supergromada katalogu SDSS (2023): ok. 1,9·10¹⁶ mas Słońca w 44 gromadach.'],
  ['lynxsc', 'Supergromada w Rysiu', '08 48 45', '+44 54', 'z1.27', 30, '4 a:1,0.6,0.5', 'super', 'Jedna z najdalszych znanych supergromad: dwie gromady i kilka grup, gdy Wszechświat miał ok. 4,9 mld lat.'],
  ['elentari', 'Proto-supergromada Elentári', '10 00 30', '+02 15', 'z3.33', 150, '9 a:1,0.7,0.5', 'super', 'Największa znana struktura z czasów, gdy Wszechświat miał zaledwie 2 mld lat (2024). Nazwa po elficku: „Królowa Gwiazd”.'],
];
// approximate paths of the long superstructures across the sky: [RA, Dec, distance in millions of ly]
const PATHS = {
  quipu: [['06 00', '-55 00', 720], ['06 30', '-35 00', 650], ['05 30', '-18 00', 580], ['04 20', '-08 00', 520], ['04 10', '+15 00', 470], ['02 15', '+32 00', 440], ['03 10', '+45 00', 430]],
  sculptpeg: [['00 50', '-30 00', 650], ['00 25', '-10 00', 610], ['23 50', '+05 00', 580], ['23 15', '+20 00', 560]],
  sercrb: [['15 35', '+05 00', 700], ['15 40', '+18 00', 650], ['15 50', '+30 00', 620]],
};

// ---------------------------------------------------------------- nebulae and star clusters in the Milky Way (and the Tarantula in the LMC)
// [id, name, RA, Dec, distance ly, kind, type, radius ly, note]
const STARS = [
  ['carina', 'Mgławica Carina (NGC 3372)', '10 45 08', '-59 52', 8500, 'nebula', 'orion', 230, 'Jedna z największych mgławic Drogi Mlecznej, czterokrotnie większa od Mgławicy Oriona. Mieszka w niej Eta Carinae, gwiazda, która może wkrótce wybuchnąć.'],
  ['m8', 'Mgławica Laguna (M8)', '18 03 37', '-24 23', 4100, 'nebula', 'orion', 55, 'Wielka wylęgarnia gwiazd w Strzelcu, widoczna gołym okiem.'],
  ['m20', 'Mgławica Trójdzielna (M20)', '18 02 23', '-23 02', 4100, 'nebula', 'trifid', 20, 'Czerwona mgławica emisyjna przecięta trzema ciemnymi pasami pyłu, obok niebieska mgławica refleksyjna.'],
  ['rosette', 'Mgławica Rozeta (NGC 2237)', '06 33 45', '+05 00', 5200, 'nebula', 'rosette', 65, 'Wiatr młodych gwiazd w środku wydmuchał dziurę i ułożył gaz w kształt róży.'],
  ['horsehead', 'Mgławica Koński Łeb (Barnard 33)', '05 40 59', '-02 28', 1375, 'nebula', 'dark', 3.5, 'Ciemny obłok pyłu w kształcie końskiej głowy na tle świecącego wodoru.'],
  ['tarantula', 'Mgławica Tarantula (30 Doradus)', '05 38 38', '-69 06', 160000, 'nebula', 'orion', 500, 'Najjaśniejsza i największa znana wylęgarnia gwiazd w Grupie Lokalnej, w Wielkim Obłoku Magellana. W środku gromada R136 z najmasywniejszymi znanymi gwiazdami.'],
  ['veil', 'Mgławica Welon (Pętla Łabędzia)', '20 51 00', '+30 40', 2400, 'nebula', 'snr', 65, 'Szczątki supernowej sprzed ok. 15 000 lat: koronkowe włókna gazu rozgrzanego falą uderzeniową.'],
  ['casa', 'Kasjopeja A', '23 23 24', '+58 49', 11000, 'nebula', 'snrYoung', 5, 'Najmłodsza znana pozostałość supernowej w Drodze Mlecznej: światło wybuchu dotarło do Ziemi ok. 340 lat temu. W środku gwiazda neutronowa.'],
  ['velasnr', 'Pozostałość supernowej w Żaglu', '08 35 21', '-45 11', 800, 'nebula', 'snr', 50, 'Jedna z najbliższych pozostałości supernowej (ok. 11 000 lat). W środku pulsar Vela: 11 obrotów na sekundę.'],
  ['butterfly', 'Mgławica Motyl (NGC 6302)', '17 13 44', '-37 06', 3400, 'nebula', 'bipolar', 1.5, 'Mgławica planetarna z jedną z najgorętszych znanych gwiazd w środku (ok. 250 000 K) i skrzydłami gazu.'],
  ['boomerang', 'Mgławica Bumerang', '12 44 46', '-54 31', 5000, 'nebula', 'bipolar', 0.5, 'Najzimniejsze znane miejsce we Wszechświecie: ok. 1 K, zimniej niż promieniowanie tła.'],
  ['eskimo', 'Mgławica Eskimos (NGC 2392)', '07 29 11', '+20 55', 4200, 'nebula', 'cat', 0.35, 'Mgławica planetarna przypominająca twarz w futrzanym kapturze.'],
  ['bubble', 'Mgławica Bańka (NGC 7635)', '23 20 48', '+61 12', 7100, 'nebula', 'bubble', 3.5, 'Bańka wydmuchana przez wiatr masywnej gwiazdy, 45 razy cięższej od Słońca.'],
  ['pleiades', 'Plejady (M45)', '03 47 24', '+24 07', 444, 'starcluster', 'open', 8, 'Najsłynniejsza gromada otwarta: ok. 1000 młodych gwiazd (ok. 100 mln lat), przelatujących przez obłok pyłu, który rozprasza ich niebieskie światło.'],
  ['hyades', 'Hiady', '04 27 00', '+15 52', 153, 'starcluster', 'old', 10, 'Najbliższa gromada otwarta, ok. 625 mln lat.'],
  ['m44', 'Żłóbek (M44)', '08 40 24', '+19 40', 577, 'starcluster', 'old', 8, 'Gromada otwarta w Raku, ok. 600 mln lat.'],
  ['hchi', 'Podwójna Gromada w Perseuszu', '02 20 00', '+57 08', 7500, 'starcluster', 'double', 35, 'Dwie młode gromady obok siebie (NGC 869 i NGC 884), pełne błękitnych nadolbrzymów.'],
  ['m13', 'Wielka Gromada w Herkulesie (M13)', '16 41 41', '+36 28', 22200, 'starcluster', 'globular', 84, 'Kilkaset tysięcy gwiazd starszych od Słońca o 7 mld lat. W 1974 r. wysłano w jej stronę wiadomość z Arecibo.'],
  ['omegacen', 'Omega Centauri', '13 26 47', '-47 29', 17090, 'starcluster', 'globular', 86, 'Największa gromada kulista Drogi Mlecznej, ok. 10 mln gwiazd. Prawdopodobnie jądro połkniętej galaktyki karłowatej; w środku czarna dziura pośredniej masy (dowody z 2024 r.).'],
  ['tuc47', '47 Tucanae', '00 24 05', '-72 05', 14700, 'starcluster', 'globular', 60, 'Druga najjaśniejsza gromada kulista, z kilkudziesięcioma pulsarami milisekundowymi.'],
  ['m4', 'M4', '16 23 35', '-26 32', 7200, 'starcluster', 'globular', 37, 'Najbliższa gromada kulista; znaleziono w niej jedną z najstarszych znanych planet.'],
  ['westerlund1', 'Westerlund 1', '16 47 04', '-45 51', 12000, 'starcluster', 'ssc', 3, 'Najmasywniejsza młoda gromada Drogi Mlecznej: setki tysięcy mas Słońca, czerwone i żółte hiperolbrzymy, magnetar.'],
  ['arches', 'Gromada Łuków', '17 45 51', '-28 49', 25000, 'starcluster', 'ssc', 1, 'Najgęstsza znana gromada młodych gwiazd, 100 lat świetlnych od centrum Galaktyki.'],
];

// ---------------------------------------------------------------- into COSMIC rows and builder specs
// COSMIC: [id, name, RA h, Dec deg, distance ly, kind, size ly, note, label range, BH id]; spec: { kind, ...params }
export function extraCosmic() {
  const rows = [], specs = {};
  for (const [id, name, ra, dec, zs, rich, note] of CLUSTERS) {
    const d = zs[0] === 'm' ? { ly: +zs.slice(1) * 1e6, z: null } : distOf(zs);
    const size = 2.2e6 * (0.7 + rich * 0.5);
    rows.push([id, name, hms(ra), dms(dec), d.ly, 'cluster', size, (note ? note + ' ' : '') + (d.z ? `Przesunięcie ku czerwieni z = ${zText(d.z)}.` : '') + travel(d.z, d.ly), null]);
    specs[id] = { kind: 'cluster', rich };
  }
  for (const [id, name, ra, dec, dv, type, rk, incl, pa, note] of GALAXIES) {
    const d = distOf(dv);
    rows.push([id, name, hms(ra), dms(dec), d.ly, type === 'dE' || type === 'Irr' && rk < 6 || type === 'UDG' && rk < 10 ? 'dwarf' : 'galaxy', rk * 1000, note + travel(d.z, d.ly), null]);
    specs[id] = { kind: 'galaxy', type, incl, pa };
  }
  for (const [id, name, ra, dec, dm, mem, rk, note] of GROUPS) {
    rows.push([id, name, hms(ra), dms(dec), dm * 1e6, 'group', rk * 1000, note, null]);
    specs[id] = { kind: 'group', members: mem };
  }
  for (const [id, name, ra, dec, dv, rm, shape, kind, note] of SUPERS) {
    const d = distOf(dv);
    rows.push([id, name, hms(ra), dms(dec), d.ly, kind, rm * 1e6, note + travel(d.z, d.ly), null]);
    const ax = shape.match(/a:([\d.]+),([\d.]+),([\d.]+)/);
    if (PATHS[id]) { specs[id] = { kind: 'super', path: PATHS[id].map(([r, d, m]) => [hms(r), dms(d), m * 1e6]) }; continue; }
    specs[id] = { kind: 'super', nodes: +(shape.match(/^\d+/)?.[0] || 0), chain: /(^| )c( |$)/.test(shape), sheet: /(^| )s( |$)/.test(shape), void: shape.startsWith('v'), ring: shape.startsWith('r'), qso: +(shape.match(/q(\d+)/)?.[1] || 0), axes: ax ? ax.slice(1).map(Number) : null };
  }
  for (const [id, name, ra, dec, ly, kind, type, r, note] of STARS) {
    rows.push([id, name, hms(ra), dms(dec), ly, kind, r, note, null]);
    specs[id] = { kind, type };
  }
  return { rows, specs };
}
