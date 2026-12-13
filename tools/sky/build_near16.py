#!/usr/bin/env python3
"""Builds app/js/near16.js: every star in the HYG v3.8 catalogue closer than 16 parsecs, grouped into systems,
plus nearby brown dwarfs and late M dwarfs found after the catalogues HYG is built from (positions from the
discovery papers / SIMBAD, rounded; marked extra).

Usage: build_near16.py <folder with hyg_v38.csv.gz and constellations.json (d3-celestial)>
HYG: CC BY-SA 4.0, https://github.com/astronexus/HYG-Database
"""
import csv, gzip, json, math, os, sys

SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'app', 'js', 'near16.js')
LIM = 16.0
GREEK = {'Alp': 'α', 'Bet': 'β', 'Gam': 'γ', 'Del': 'δ', 'Eps': 'ε', 'Zet': 'ζ', 'Eta': 'η', 'The': 'θ', 'Iot': 'ι', 'Kap': 'κ',
         'Lam': 'λ', 'Mu': 'μ', 'Nu': 'ν', 'Xi': 'ξ', 'Omi': 'ο', 'Pi': 'π', 'Rho': 'ρ', 'Sig': 'σ', 'Tau': 'τ', 'Ups': 'υ',
         'Phi': 'φ', 'Chi': 'χ', 'Psi': 'ψ', 'Ome': 'ω'}
GEN = {f['id']: f['properties']['gen'] for f in json.load(open(os.path.join(SRC, 'constellations.json')))['features']}
GEN.update({'Ser': 'Serpentis'})

# brown dwarfs and late M dwarfs within 16 pc missing from HYG (Gliese/Yale/Hipparcos era):
# [name, RA h, Dec deg, pc, spectral type, companion of (HYG gl name) or '']
EXTRA = [
    ['WISE 0855−0714', 8.9197, -7.2450, 2.28, 'Y4', ''],
    ['Luhman 16B', 10.8219, -53.3194, 2.00, 'T0.5', ''],
    ['ε Indi Ba', 22.0696, -56.7830, 3.64, 'T1', ''],
    ['ε Indi Bb', 22.0696, -56.7830, 3.64, 'T6', ''],
    ['SCR 1845−6357 A', 18.7515, -63.9630, 4.00, 'M8.5', ''],
    ['SCR 1845−6357 B', 18.7515, -63.9630, 4.00, 'T6', ''],
    ['DEN 1048−3956', 10.8041, -39.9350, 4.05, 'M9', ''],
    ['UGPS 0722−0540', 7.3743, -5.6753, 4.12, 'T9', ''],
    ['WISE 1639−6847', 16.6613, -68.7940, 4.39, 'Y0', ''],
    ['WISE 1741+2553', 17.6901, 25.8890, 4.67, 'T9', ''],
    ['DENIS 0817−6155', 8.2917, -61.9222, 4.92, 'T6', ''],
    ['2MASS 0939−2448', 9.6599, -24.8078, 5.34, 'T8', ''],
    ['WISE 0350−5658', 3.8406, -56.9744, 5.70, 'Y1', ''],
    ['2MASS 0415−0935', 4.2554, -9.5856, 5.71, 'T8', ''],
    ['2MASS 1835+3259', 18.5945, 32.9986, 5.69, 'M8.5', ''],
    ['Gliese 229 Ba', 6.1763, -21.8650, 5.76, 'T7', 'Gl 229'],
    ['Gliese 229 Bb', 6.1763, -21.8650, 5.76, 'T7', 'Gl 229'],
    ['Gliese 570 D', 14.9542, -21.3630, 5.88, 'T7.5', 'Gl 570A'],
    ['WISE 1541−2250', 15.6994, -22.8436, 6.00, 'Y1', ''],
    ['WISE 1405+5534', 14.0884, 55.5747, 6.30, 'Y0.5', ''],
    ['LP 944−20', 3.6598, -35.4290, 6.42, 'M9', ''],
    ['WISE 0410+1502', 4.1779, 15.0480, 6.60, 'Y0', ''],
    ['Gwiazda Scholza A', 7.3342, -8.7806, 6.80, 'M9.5', ''],
    ['Gwiazda Scholza B', 7.3342, -8.7806, 6.80, 'T5', ''],
    # planet hosts found by transit and radial-velocity surveys, too faint for HYG
    ['LTT 1445 A', 3.0308, -16.5930, 6.87, 'M3', ''],
    ['Wolf 1069', 20.4348, 58.5730, 9.60, 'M5', ''],
    ['L 98-59', 8.3021, -68.3130, 10.62, 'M3', ''],
    ['Ross 508', 15.3975, 17.4660, 11.22, 'M4.5', ''],
    ['Gliese 12', 0.2637, 13.5550, 12.17, 'M4', ''],
    ['GJ 1132', 10.2477, -47.1567, 12.61, 'M4', ''],
    ['HD 40307', 5.9012, -60.0230, 12.94, 'K2.5V', ''],
    ['LHS 3844', 22.6997, -69.1720, 14.89, 'M5', ''],
]
# absolute V magnitudes for the hand-added hosts (main-sequence relation in ms())
MV_EXTRA = {'M3': 11.0, 'M4': 12.6, 'M4.5': 13.3, 'M5': 14.0, 'K2.5V': 6.6}

def num(x, d=0.0):
    try: return float(x)
    except ValueError: return d

# main sequence by absolute V magnitude: Mv, Teff, R (Sun), M (Sun) - after Pecaut & Mamajek 2013
MS = [(-1.1, 15700, 3.0, 4.7), (0.0, 11400, 2.5, 3.0), (1.1, 9700, 2.19, 2.18), (1.9, 8100, 1.7, 1.86), (2.5, 7220, 1.6, 1.61),
      (3.4, 6510, 1.39, 1.33), (4.37, 5920, 1.1, 1.08), (4.73, 5770, 1.0, 1.0), (5.1, 5660, 0.95, 0.96), (5.86, 5270, 0.86, 0.88),
      (6.5, 4900, 0.8, 0.8), (7.3, 4440, 0.71, 0.7), (8.0, 4050, 0.63, 0.62), (8.9, 3850, 0.59, 0.57), (10.1, 3560, 0.47, 0.45),
      (11.4, 3400, 0.37, 0.35), (12.8, 3210, 0.26, 0.23), (14.3, 3060, 0.2, 0.16), (16.3, 2810, 0.15, 0.12), (18.7, 2570, 0.12, 0.1),
      (19.4, 2380, 0.11, 0.08), (21.0, 2100, 0.1, 0.075)]

def ms(mv):
    if mv <= MS[0][0]: return MS[0][1:]
    for a, b in zip(MS, MS[1:]):
        if mv <= b[0]:
            t = (mv - a[0]) / (b[0] - a[0])
            return tuple(a[k] + (b[k] - a[k]) * t for k in (1, 2, 3))
    return MS[-1][1:]

def bv_teff(bv): return 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62))
def bc(t):  # bolometric correction (Flower 1996 fit, giants and dwarfs alike, rough)
    lt = math.log10(t)
    return -0.190537291496456e5 + 0.155144866764412e5 * lt - 0.421278819301717e4 * lt ** 2 + 0.381476328422343e3 * lt ** 3 if lt < 3.7 else \
        -0.370510203809015e5 + 0.385672629965804e5 * lt - 0.150651486316025e5 * lt ** 2 + 0.261724637119416e4 * lt ** 3 - 0.170623810323864e3 * lt ** 4

BD = {'L': (2000, 1300), 'T': (1300, 500), 'Y': (450, 250)}  # Teff range across subtypes 0-9

def physics(spect, mv, ci):
    s = spect.strip()
    S = s.upper()
    if (s[:1] == 'D' and s[1:2] in 'ABCOQZXGP') or S.startswith('WD'):  # white dwarf: DA4 -> Teff = 50400 / 4 ('dM3' is an M dwarf)
        digits = num(''.join(ch for ch in s[2:5] if ch.isdigit() or ch == '.'), 0)
        t = 50400 / digits if digits > 0 else (bv_teff(ci) if ci is not None else 7000)
        return 'biały karzeł', round(min(t, 40000)), 0.0125, 0.6
    if s[:1] in BD:
        sub = num(''.join(ch for ch in s[1:4] if ch.isdigit() or ch == '.'), 5)
        lo, hi = BD[s[:1]]
        t = lo + (hi - lo) * min(sub, 9) / 9
        m = {'L': 0.075, 'T': 0.045, 'Y': 0.015}[s[:1]]
        return 'brązowy karzeł', round(t), 0.1, m
    giant = any(x in s for x in ('III', 'II', 'Ib', 'Ia')) and mv < 3.5 and ci is not None
    if giant:
        t = bv_teff(ci); L = 10 ** (-0.4 * (mv + bc(t) - 4.74))
        return 'olbrzym', round(t), math.sqrt(L) / (t / 5772) ** 2, 1.5
    t, r, m = ms(mv)
    if ci is not None and t > 3900 and -0.3 < ci < 1.6:  # FGK and A stars (incl. subgiants): colour gives Teff, magnitude the size
        t = bv_teff(ci); L = 10 ** (-0.4 * (mv + bc(t) - 4.74)); r = math.sqrt(L) / (t / 5772) ** 2
    cls = 'karzeł M' if t < 3900 else 'karzeł K' if t < 5300 else 'karzeł G' if t < 6000 else 'gwiazda F' if t < 7300 else 'gwiazda A' if t < 10500 else 'gwiazda B'
    return cls, round(t), r, m

rows = [r for r in csv.DictReader(gzip.open(os.path.join(SRC, 'hyg_v38.csv.gz'), 'rt')) if 0 < num(r['dist']) < LIM]
EXPECT = {'O': -4, 'B': -1, 'A': 1.5, 'F': 3.5, 'G': 5}
stars, dropped = [], 0
for r in rows:
    c = r['spect'][:1].upper(); mv = num(r['absmag'])
    if not r['gl'] and c in EXPECT and mv - EXPECT[c] > 4: dropped += 1; continue  # bad Hipparcos parallax
    name = r['proper']
    if not name and r['bayer'] and r['con'] in GEN:
        b = r['bayer'].split('-'); g = GREEK.get(b[0], b[0]) + (('¹²³⁴⁵'[int(b[1]) - 1]) if len(b) > 1 and b[1].isdigit() and int(b[1]) < 6 else '')
        name = f"{g} {GEN[r['con']]}"
    if not name and r['flam'] and r['con'] in GEN: name = f"{r['flam']} {GEN[r['con']]}"
    if not name and r['gl']: name = r['gl'].replace('Gl ', 'Gliese ').replace('GJ ', 'GJ ')
    if not name and r['hip']: name = 'HIP ' + r['hip']
    if not name and r['hd']: name = 'HD ' + r['hd']
    if not name: name = 'HYG ' + r['id']
    ci = num(r['ci'], None) if r['ci'] else None
    kind, t, rad, m = physics(r['spect'], mv, ci)
    ids = ' · '.join(x for x in ([r['gl']] if r['gl'] and r['gl'] not in name else []) + (['HIP ' + r['hip']] if r['hip'] else []))
    stars.append({'id': 'h' + r['id'], 'g': 'h' + r['comp_primary'], 'gl': r['gl'], 'name': name, 'x': num(r['x']), 'y': num(r['y']), 'z': num(r['z']),
                  'mag': num(r['mag']), 'sp': r['spect'] or '', 'kind': kind, 't': t, 'r': rad, 'm': m, 'ids': ids, 'extra': 0})

def eqxyz(ra, dec, pc):
    a, d = math.radians(ra * 15), math.radians(dec)
    return pc * math.cos(d) * math.cos(a), pc * math.cos(d) * math.sin(a), pc * math.sin(d)

added = 0
EXTRA_ALIAS = {}
for i, (name, ra, dec, pc, sp, comp) in enumerate(EXTRA):
    x, y, z = eqxyz(ra, dec, pc)
    host = next((s for s in stars if comp and s['gl'] == comp), None)
    def ang(s):  # degrees between the catalogue star and the hand-added object, both seen from the Sun
        a, b = (s['x'], s['y'], s['z']), (x, y, z)
        c = sum(i * j for i, j in zip(a, b)) / (math.hypot(*a) * math.hypot(*b))
        return math.degrees(math.acos(max(-1, min(1, c))))
    dup = next((s for s in stars if not s['extra'] and not comp and (
        sp in MV_EXTRA and ang(s) < 0.1 or math.dist((s['x'], s['y'], s['z']), (x, y, z)) < 0.05 and s['sp'][:1] in ('L', 'T', 'Y', 'M') and abs(s['mag']) > 13)), None)
    if dup and sp in MV_EXTRA and dup['name'] != name:  # the same star under its catalogue name: use the name planets are known by
        dup['ids'] = ' · '.join(dict.fromkeys(x for x in [dup['name'], *dup['ids'].split(' · ')] if x)); dup['name'] = name
    if dup: continue
    kind, t, rad, m = physics(sp, MV_EXTRA.get(sp, 18), None)
    if sp.startswith('M') and sp not in MV_EXTRA: kind, t, rad, m = 'karzeł M (ultrachłodny)', 2500 if sp < 'M9' else 2350, 0.11, 0.085
    base = name[:-2] if name.endswith((' A', ' B')) else name[:-1] if name.endswith((' Ba', ' Bb')) else name
    g = host['g'] if host else 'e' + ''.join(ch for ch in base if ch.isalnum())
    if name.startswith('ε Indi B'): g = next((s['g'] for s in stars if s['name'] == 'ε Indi'), 'eEpsInd')
    if name.startswith('Luhman 16'): continue  # Luhman 16 is a hand-made system in travel.js
    stars.append({'id': f'x{i}', 'g': g, 'gl': '', 'name': name, 'x': x, 'y': y, 'z': z, 'mag': 99, 'sp': sp, 'kind': kind, 't': t, 'r': rad, 'm': m,
                  'ids': 'odkryty po 1991 r. (poza HYG)', 'extra': 1})
    added += 1

with open(OUT, 'w', encoding='utf-8') as fo:
    fo.write('// Generated by tools/sky/build_near16.py. Do not edit by hand.\n')
    fo.write('// Every star of the HYG database v3.8 (CC BY-SA 4.0, astronexus) within 16 pc of the Sun, with nearby brown dwarfs\n')
    fo.write('// added by hand. Mass, radius and temperature are estimated from the absolute magnitude and spectral type.\n')
    fo.write('// [id, system key, name, x, y, z pc (equatorial J2000), spectral type, kind, Teff K, radius R☉, mass M☉, other ids]\n')
    fo.write('export const NEAR16 = [\n')
    for s in sorted(stars, key=lambda s: math.hypot(s['x'], s['y'], s['z'])):
        fo.write('  ' + json.dumps([s['id'], s['g'], s['name'], round(s['x'], 5), round(s['y'], 5), round(s['z'], 5), s['sp'], s['kind'], s['t'], round(s['r'], 4), round(s['m'], 3), s['ids']], ensure_ascii=False, separators=(',', ':')) + ',\n')
    fo.write('];\n')
print(len(stars), 'stars,', dropped, 'dropped as bad parallaxes,', added, 'added by hand')
