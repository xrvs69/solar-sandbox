# Space velocities for the HYG star field (app/textures/stars_hyg.bin), in the same order:
# stars_vel.bin = float32 [vx, vy, vz] per star, parsecs per year, in the field's own frame.
# The frame of stars_hyg.bin is found by fitting a rotation between its directions and the HYG
# equatorial directions of the brightest stars; each field star is then matched to its HYG row by
# direction (within 0.05 degrees) and magnitude. Stars with no match (or no velocity) get zero.
# usage: python3 build_star_vel.py hyg_v38.csv.gz ../../app/textures/stars_hyg.bin ../../app/textures/stars_vel.bin
import sys, gzip, csv, math
import numpy as np
src, binf, out = sys.argv[1:4]
f = np.fromfile(binf, dtype='<f4').reshape(-1, 6)
rows = []
with gzip.open(src, 'rt') as fh:
    for r in csv.DictReader(fh):
        try:
            d = float(r['dist'])
            if d <= 0 or d >= 100000: continue
            p = np.array([float(r['x']), float(r['y']), float(r['z'])]); v = np.array([float(r['vx']), float(r['vy']), float(r['vz'])])
            rows.append((p / np.linalg.norm(p), float(r['mag']), d, v))
        except (ValueError, ZeroDivisionError):
            pass
H = np.array([r[0] for r in rows]); Hm = np.array([r[1] for r in rows]); Hv = np.array([r[3] for r in rows])
B = f[:, :3] / np.linalg.norm(f[:, :3], axis=1, keepdims=True)
# rotation: equatorial -> field frame, from the 200 brightest of both (matched by nearest magnitude rank + direction)
ib = np.argsort(f[:, 3])[:300]; ih = np.argsort(Hm)[:600]
EPS = math.radians(23.4392911)
cands = {'ecl->three': None}
def ecl_three(e):  # equatorial -> ecliptic -> three.js (x, z, -y)
    x, y, z = e[..., 0], e[..., 1], e[..., 2]
    ye = math.cos(EPS) * y + math.sin(EPS) * z; ze = -math.sin(EPS) * y + math.cos(EPS) * z
    return np.stack([x, ze, -ye], -1)
best = None
for name, fn in [('ecl->three', ecl_three), ('eq->three', lambda e: np.stack([e[..., 0], e[..., 2], -e[..., 1]], -1)), ('eq', lambda e: e), ('ecl', lambda e: ecl_three(e)[..., [0, 2, 1]] * np.array([1, -1, 1]))]:
    T = fn(H[ih]); dots = B[ib] @ T.T; score = (dots.max(1) > 0.99999).sum()
    print(name, score)
    if best is None or score > best[1]: best = (fn, score, name)
fn = best[0]; print('frame', best[2])
TH = fn(H); TV = fn(Hv)
# match every field star: bucket the HYG directions on a grid
cell = 0.002
grid = {}
for i, d in enumerate(TH):
    grid.setdefault(tuple(np.floor(d / cell).astype(int)), []).append(i)
vel = np.zeros((len(f), 3), dtype='<f4'); hit = 0
for k in range(len(f)):
    c = np.floor(B[k] / cell).astype(int); bestj, bd = -1, 1e9
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                for j in grid.get((c[0] + dx, c[1] + dy, c[2] + dz), ()):
                    dd = 1 - float(B[k] @ TH[j]) + abs(Hm[j] - f[k, 3]) * 1e-7
                    if dd < bd: bd, bestj = dd, j
    if bestj >= 0 and bd < 4e-7 + 1e-6:
        vel[k] = TV[bestj]; hit += 1
print('matched', hit, 'of', len(f))
vel.astype('<f4').tofile(out)
