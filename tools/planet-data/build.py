#!/usr/bin/env python3
"""Builds the planetary surface data shipped with Solar Sandbox from USGS Astrogeology mosaics.

All sources are NASA / USGS products in the public domain, downloaded from the USGS Astrogeology
archive (planetarymaps.usgs.gov/mosaic, mirrored at asc-pds-services.s3.us-west-2.amazonaws.com/mosaic).
See SOURCES below and app/textures/NOTICE-surfaces.txt.

Outputs (app/textures/surf/):
  <body>_color.jpg   8192 x 4096 surface colour/albedo, equirectangular, lon -180..180 east-positive, row 0 = 90N
  <body>.dem         8192 x 4096 (Venus 4096 x 2048) elevation in 1 m steps, losslessly packed (see write_height)
  <body>_normal.jpg  4096 x 2048 tangent-space normal map of the elevation (globe view)
  <body>_aux.png     2048 x 1024 RGBA surface classes that drive the procedural materials:
                     R crater density, G/B/A body-specific (see CLASSES)
  meta.json          height ranges and channel meanings

Usage: python3 build.py SRC_DIR OUT_DIR [body ...]
"""
import json
import os
import re
import sys

import numpy as np
import rasterio
from rasterio.enums import Resampling
from PIL import Image
from scipy import ndimage

W, H = 8192, 4096
NW, NH = 4096, 2048
AW, AH = 2048, 1024

SOURCES = {
    'mars': {
        'dem': ('mars_dem.tif', 'Mars MGS MOLA DEM 463 m v2 (Mars_MGS_MOLA_DEM_mosaic_global_463m.tif)'),
        'color': ('mars_color.tif', 'Mars Viking colorized global mosaic 925 m (Mars_Viking_ClrMosaic_global_925m.tif)'),
        'tes': ('mars_tes.tif', 'Mars MGS TES albedo 7410 m (Mars_MGS_TES_Albedo_mosaic_global_7410m.tif)'),
        'R': 3396.19,
    },
    'moon': {
        'dem': ('moon_dem.cub', 'LRO LOLA DEM 128 ppd v04 (Lunar_LRO_LOLA_DEM_Global_128ppd_v04.cub)'),
        'color': ('moon_clem750.tif', 'Clementine UVVIS 750 nm global mosaic 118 m v2.1 (Lunar_Clementine_UVVIS_750nm_Global_Mosaic_118m_v2.1.tif)'),
        'wac': ('moon_wac.tif', 'LRO LROC WAC global mosaic 100 m (Lunar_LRO_LROC-WAC_Mosaic_global_100m_June2013.tif)'),
        'R': 1737.4,
    },
    'mercury': {
        'dem': ('merc_dem.tif', 'MESSENGER USGS global DEM 665 m v2 (Mercury_Messenger_USGS_DEM_Global_665m_v2.tif)'),
        'color': ('merc_loi.tif', 'MESSENGER MDIS low-incidence basemap 256 ppd (Mercury_MESSENGER_MDIS_Basemap_LOI_Mosaic_Global_256ppd.tif)'),
        'tint': ('merc_col.tif', 'MESSENGER MDIS 3-colour basemap 665 m (Mercury_MESSENGER_MDIS_Basemap_MD3Color_Mosaic_Global_665m.tif)'),
        'R': 2439.4,
    },
    'venus': {
        'dem': ('venus_topo.tif', 'Magellan global topography 4641 m v02 (Venus_Magellan_Topography_Global_4641m_v02.tif)'),
        'color': ('venus_c3.tif', 'Magellan C3-MDIR global radar mosaic 2025 m (Venus_Magellan_C3-MDIR_Global_Mosaic_2025m.tif)'),
        'demW': 4096,
        'fill': ('venus_c3col.tif', 'Magellan C3-MDIR colorized global mosaic 4641 m, gap-filled (Venus_Magellan_C3-MDIR_Colorized_Global_Mosaic_4641m.tif)'),
        'emis': ('venus_emis.tif', 'Magellan microwave emissivity 4641 m (Venus_Magellan_MicrowaveEmissivity_Global_4641m.tif)'),
        'R': 6051.0,
    },
}


def read(path, w, h, band=None, resampling=Resampling.average, dtype='float32'):
    """Whole map, resampled to w x h, nodata -> NaN, scale/offset applied."""
    with rasterio.open(path) as d:
        bands = [band] if band else list(range(1, d.count + 1))
        a = d.read(bands, out_shape=(len(bands), h, w), resampling=resampling, masked=True).astype(dtype)
        for k, b in enumerate(bands):
            a[k] = a[k] * d.scales[b - 1] + d.offsets[b - 1]
        a = a.filled(np.nan)
        # some products cover -180..180 with an extra column/row; the resampler already fits them to w x h.
        # A few (LOLA, MESSENGER DEM) are centred on 180 deg (0..360 east): roll them to the -180..180 layout used here.
        wkt = d.crs.to_wkt() if d.crs else ''
        m = re.search(r'central_meridian",\s*([-\d.]+)', wkt, re.I)
        if m and abs(abs(float(m.group(1))) - 180) < 1e-6:
            a = np.roll(a, w // 2, axis=-1)
        return a[0] if band else a


def fill_nan(a):
    """Fill gaps with the nearest valid value (wrapping in longitude)."""
    m = np.isnan(a)
    if not m.any():
        return a
    idx = ndimage.distance_transform_edt(m, return_distances=False, return_indices=True)
    return a[tuple(idx)]


def blur(a, s):
    return ndimage.gaussian_filter(a, s, mode=('nearest', 'wrap'))


def norm01(a, lo, hi):
    return np.clip((a - lo) / (hi - lo), 0, 1)


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def write_height(path, km, step_m=1.0):
    """Elevation as a compact lossless-to-1-m file (.dem), decoded by app/js/render/dem.js:
    header 'SSDEM1\\0\\0', u32 width, u32 height, f32 lo (km), f32 step (km), then a zlib stream of
    the zigzagged residuals of the LOCO-I (MED) predictor, low bytes plane then high bytes plane."""
    import struct, zlib
    lo = float(np.floor(np.nanmin(km) * 10) / 10)
    step = step_m / 1000.0
    q = np.round((km - lo) / step).astype(np.int64)
    assert q.max() < 65536, 'height range too large for the step'
    hi = lo + q.max() * step
    A = np.zeros_like(q); B = np.zeros_like(q); C = np.zeros_like(q)
    A[:, 1:] = q[:, :-1]; B[1:, :] = q[:-1, :]; C[1:, 1:] = q[:-1, :-1]
    A[1:, 0] = q[:-1, 0]  # first column predicts from above
    C[1:, 0] = q[:-1, 0]
    mx = np.maximum(A, B); mn = np.minimum(A, B)
    pred = np.where(C >= mx, mn, np.where(C <= mn, mx, A + B - C))
    pred[0, 0] = 0
    pred[0, 1:] = q[0, :-1]
    r = q - pred
    z = np.where(r >= 0, 2 * r, -2 * r - 1).astype(np.uint32)
    assert z.max() < 65536
    blob = (z & 255).astype(np.uint8).tobytes() + (z >> 8).astype(np.uint8).tobytes()
    h, w = km.shape
    with open(path, 'wb') as f:
        f.write(b'SSDEM1\0\0' + struct.pack('<IIff', w, h, lo, step) + zlib.compress(blob, 9))
    return lo, float(hi)


def write_normal(path, km, R):
    """Tangent-space normals for three.js SphereGeometry UVs (u east, v north; OpenGL green-up)."""
    h, w = km.shape
    a = km if (w, h) == (NW, NH) else ndimage.zoom(km, (NH / h, NW / w), order=1)
    lat = (90 - (np.arange(NH) + 0.5) * 180 / NH) * np.pi / 180
    dx = 2 * np.pi * R / NW * np.maximum(np.cos(lat), 0.05)[:, None]  # km per pixel east
    dy = np.pi * R / NH  # km per pixel north
    gx = (np.roll(a, -1, 1) - np.roll(a, 1, 1)) / (2 * np.maximum(dx, 1e-3))
    gy = (np.vstack([a[:1], a[:-1]]) - np.vstack([a[1:], a[-1:]])) / (2 * dy)  # north minus south
    n = np.stack([-gx, -gy, np.ones_like(a)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    img = np.clip((n * 0.5 + 0.5) * 255 + 0.5, 0, 255).astype(np.uint8)
    Image.fromarray(img, 'RGB').save(path, quality=92, optimize=True)


def write_jpg(path, rgb, q=90):
    Image.fromarray(np.clip(rgb * 255 + 0.5, 0, 255).astype(np.uint8), 'RGB').save(path, quality=q, optimize=True, subsampling=0 if q >= 93 else 2)


def to_aux(*ch):
    a = np.stack([ndimage.zoom(c, (AH / c.shape[0], AW / c.shape[1]), order=1) if c.shape != (AH, AW) else c for c in ch], -1)
    return np.clip(a * 255 + 0.5, 0, 255).astype(np.uint8)


def latgrid(h, w):
    lat = 90 - (np.arange(h) + 0.5) * 180 / h
    lon = -180 + (np.arange(w) + 0.5) * 360 / w
    return np.meshgrid(lat, lon, indexing='ij')


def slope_deg(km, R):
    h, w = km.shape
    lat, _ = latgrid(h, w)
    dx = 2 * np.pi * R / w * np.cos(np.radians(lat))
    dy = np.pi * R / h
    gx = (np.roll(km, -1, 1) - np.roll(km, 1, 1)) / (2 * np.maximum(dx, 1e-3))
    gy = (np.roll(km, -1, 0) - np.roll(km, 1, 0)) / (2 * dy)
    return np.degrees(np.arctan(np.hypot(gx, gy)))


def build(body, src, out):
    S = SOURCES[body]
    R = S['R']
    p = lambda k: os.path.join(src, S[k][0])
    print(body, 'elevation', flush=True)
    dem = read(p('dem'), W, H, 1)
    dem = fill_nan(dem) / 1000.0  # m -> km above the reference sphere / areoid
    if body == 'venus':  # Magellan topography is radius in m above 6051 km? (v02: elevation in m relative to 6051 km)
        pass
    dw = S.get('demW', W)
    demS = dem if dw == W else ndimage.zoom(dem, (dw / 2 / H, dw / W), order=1)
    lo, hi = write_height(os.path.join(out, body + '.dem'), demS)
    write_normal(os.path.join(out, body + '_normal.jpg'), dem, R)
    lat, lon = latgrid(H, W)
    alat = np.abs(lat)
    print(body, 'colour', flush=True)

    if body == 'mars':
        rgb = read(p('color'), W, H)
        rgb = np.moveaxis(np.nan_to_num(rgb, nan=0), 0, -1) / 255.0
        lum = rgb.mean(-1)
        rgb[lum <= 0.004] = np.nan
        for c in range(3):
            rgb[..., c] = fill_nan(rgb[..., c])
        # the Viking colorized mosaic is pinkish; pull it toward the calibrated butterscotch of rover images (B/G ~0.68)
        rgb = np.clip(rgb * np.array([1.06, 1.0, 0.82]), 0, 1)
        write_jpg(os.path.join(out, body + '_color.jpg'), rgb)
        tes = fill_nan(read(p('tes'), AW, AH, 1))
        tes[(tes < 0.03) | (tes > 0.6)] = np.nan
        tes = fill_nan(tes)
        demA = ndimage.zoom(dem, (AH / H, AW / W), order=1)
        la, lo_ = latgrid(AH, AW)
        # crater density: heavily cratered southern highlands, resurfaced northern plains,
        # young Tharsis/Elysium volcanics, and the polar layered deposits that are almost crater free
        north = smooth(-2.5, -4.0, demA) * smooth(0, 30, la)
        tharsis = smooth(3.0, 6.0, demA) * smooth(40, 20, np.abs(la))
        elysium = smooth(0.5, 2.0, demA) * smooth(25, 10, np.abs(la - 25)) * smooth(30, 10, np.abs(lo_ - 147))
        polar = smooth(78, 84, np.abs(la))
        crater = np.clip(0.95 - 0.55 * north - 0.65 * np.maximum(tharsis, elysium) - 0.85 * polar, 0.08, 1)
        dust = smooth(0.17, 0.26, tes)  # bright = fine dust mantle (Tharsis, Arabia, Elysium)
        sand = smooth(0.16, 0.11, tes) * (1 - polar)  # dark = basaltic sand and dunes, exposed rock
        colA = ndimage.zoom(lum, (AH / H, AW / W), order=1)
        ice = smooth(0.42, 0.62, colA) * smooth(70, 80, np.abs(la))
        aux = to_aux(crater, dust, sand, ice)
        classes = ['crater density', 'dust mantle (TES albedo)', 'dark basaltic sand / rock', 'polar ice']
    elif body == 'moon':
        g = read(p('color'), W, H, 1)
        g = fill_nan(g)
        hiq = np.nanpercentile(g, 99.8)
        g = np.clip(g / hiq, 0, 1)
        # Clementine 750 nm reflectance -> visible albedo; lunar colour is a faint warm grey, maria slightly browner
        alb = 0.04 + g * 0.30
        mare = smooth(0.42, 0.3, blur(g, 6))
        tint = np.stack([1.0 + 0.015 * mare, 0.98 - 0.005 * mare, 0.945 - 0.025 * mare], -1)
        disp = np.clip(alb[..., None] * tint / 0.34, 0, 1) ** (1 / 1.0)
        write_jpg(os.path.join(out, body + '_color.jpg'), disp)
        gA = ndimage.zoom(g, (AH / H, AW / W), order=1)
        demA = ndimage.zoom(dem, (AH / H, AW / W), order=1)
        la, _ = latgrid(AH, AW)
        mareA = smooth(0.42, 0.3, blur(gA, 2))
        crater = 1.0 - 0.3 * mareA  # maria are younger: fewer large craters, but saturated in small ones
        fresh = smooth(0.05, 0.2, gA - blur(gA, 10))  # bright rays and young ejecta
        psr = smooth(84, 88, np.abs(la)) * smooth(0.5, -1.0, demA - blur(demA, 3))  # permanently shadowed crater floors
        aux = to_aux(crater, mareA, fresh, psr)
        classes = ['crater density', 'mare basalt', 'fresh ejecta / rays', 'permanently shadowed (ice)']
    elif body == 'mercury':
        g = fill_nan(read(p('color'), W, H, 1))
        g[g <= 0] = np.nan
        g = fill_nan(g)
        hiq = np.nanpercentile(g, 99.7)
        g = np.clip(g / hiq, 0, 1)
        c = read(p('tint'), AW * 2, AH * 2)
        c = np.moveaxis(np.nan_to_num(c, nan=0), 0, -1).astype(np.float32)
        ok = c.sum(-1) > 3
        cl = c / np.maximum(c.mean(-1, keepdims=True), 1e-3)
        cl[~ok] = 1
        for k in range(3):
            cl[..., k] = blur(cl[..., k], 1.5)
        cl = ndimage.zoom(cl, (H / cl.shape[0], W / cl.shape[1], 1), order=1)
        # MD3 colour is enhanced; keep a third of its chroma on a neutral brownish-grey base
        chroma = 1 + (cl - 1) * 0.35
        base = np.array([1.0, 0.95, 0.88])
        disp = np.clip((0.06 + g * 0.42)[..., None] * base * chroma / 0.72, 0, 1)  # mean ~0.32: Mercury is only ~10% brighter than the Moon
        write_jpg(os.path.join(out, body + '_color.jpg'), disp)
        gA = ndimage.zoom(g, (AH / H, AW / W), order=1)
        clA = ndimage.zoom(cl, (AH / H, AW / W, 1), order=1)
        demA = ndimage.zoom(dem, (AH / H, AW / W), order=1)
        la, _ = latgrid(AH, AW)
        blue = clA[..., 2] - clA[..., 0]
        lrm = smooth(0.0, 0.12, blue) * smooth(0.55, 0.4, blur(gA, 2))  # low-reflectance material
        smoothpl = smooth(0.0, -0.08, blue) * smooth(0.45, 0.6, blur(gA, 3))  # smooth (volcanic) plains are redder
        crater = np.clip(1.0 - 0.45 * smoothpl, 0.3, 1)
        fresh = smooth(0.06, 0.22, gA - blur(gA, 8))
        psr = smooth(82, 87, np.abs(la)) * smooth(0.5, -1.0, demA - blur(demA, 3))
        aux = to_aux(crater, lrm, fresh, psr)
        classes = ['crater density', 'low-reflectance material', 'fresh ejecta / hollows', 'permanently shadowed (ice)']
    elif body == 'venus':
        with rasterio.open(p('color')) as d:  # native 2025 m; data gaps are 0 and thin dark seams
            raw = d.read(1).astype(np.float32)
        raw[raw < 12] = np.nan
        raw = ndimage.grey_erosion(np.nan_to_num(raw, nan=0), size=3)  # widen gap masks over seam edges
        raw[raw < 12] = np.nan
        valid = ~np.isnan(raw)
        sm = ndimage.zoom(np.nan_to_num(raw), (H / raw.shape[0], W / raw.shape[1]), order=1)
        cnt = ndimage.zoom(valid.astype(np.float32), (H / raw.shape[0], W / raw.shape[1]), order=1)
        r = np.where(cnt > 0.6, sm / np.maximum(cnt, 1e-3), np.nan) / 255.0
        # gaps: the gap-filled colorized mosaic (Pioneer Venus / Venera / Arecibo fill), matched in brightness
        fill = read(p('fill'), W, H).mean(0) / 255.0
        m = ~np.isnan(r)
        a, b = np.polyfit(fill[m][::97], r[m][::97], 1)
        r = np.where(m, r, np.clip(a * fill + b, 0, 1))
        r = fill_nan(r)
        # radar backscatter is not optical albedo; Venera images show dark basaltic rock everywhere.
        # Store the radar brightness (roughness: fresh rough flows are bright) as a gentle variation of a dark grey-brown.
        v = 0.55 + 0.45 * np.clip((r - 0.15) / 0.6, 0, 1)
        base = np.array([0.36, 0.33, 0.30])
        write_jpg(os.path.join(out, body + '_color.jpg'), np.clip(v[..., None] * base / 0.36 * 0.6, 0, 1))
        e = fill_nan(read(p('emis'), AW, AH, 1))
        rA = ndimage.zoom(r, (AH / H, AW / W), order=1)
        demA = ndimage.zoom(dem, (AH / H, AW / W), order=1)
        rough = smooth(0.25, 0.55, rA)  # radar-bright: rough lava flows, tessera, ejecta
        tess = smooth(0.3, 0.6, blur(rA, 1.5)) * smooth(0.5, 2.0, demA)  # bright highland plateaus (tesserae)
        snow = smooth(0.82, 0.7, e) * smooth(2.5, 4.0, demA)  # low emissivity on the high mountains ("metal frost")
        crater = np.full_like(rA, 0.04)
        aux = to_aux(crater, rough, tess, snow)
        classes = ['crater density', 'radar-rough flows', 'tessera', 'high-altitude radar-bright deposits']
    Image.fromarray(aux, 'RGBA').save(os.path.join(out, body + '_aux.png'), optimize=True)
    return {'lo': lo, 'hi': hi, 'radius': R, 'aux': classes, 'sources': {k: v[1] for k, v in S.items() if isinstance(v, tuple)}}


if __name__ == '__main__':
    src, out = sys.argv[1], sys.argv[2]
    bodies = sys.argv[3:] or list(SOURCES)
    os.makedirs(out, exist_ok=True)
    mp = os.path.join(out, 'meta.json')
    meta = json.load(open(mp)) if os.path.exists(mp) else {}
    for b in bodies:
        meta[b] = build(b, src, out)
        json.dump(meta, open(mp, 'w'), indent=1)
        print(b, meta[b]['lo'], meta[b]['hi'], flush=True)
