#!/usr/bin/env python3
"""
Portrait table pieces from the desktop table raster (public/assets/raster/table-topdown.webp).

The phone table is the same table turned on its long axis, not a second drawing: every output pixel is looked up
in the desktop raster at the point with the same outward normal (so the lighting stays upright) and the same
relative depth below the outer edge. Only the rail profile is scaled (wood + padded edge ~63 % of the desktop
depth: 4.2cqw of visible wood on the phone, 16 to 18px), and the cream betting line is redrawn
closer to the rail.

Output (10px per cqw, table 94cqw wide):
  table-portrait-top.webp     940 x 470   upper cap (semicircle)
  table-portrait-mid.webp     940 x 480   straight section; the CSS shows as much of it as the oval is long
  table-portrait-bottom.webp  940 x 470   lower cap
  table-portrait-*-3x.webp    the same at 14px per cqw, for screens with three pixels to a point (440px wide: 1241 of 1316)

A table skin (scripts/build-table-skins.py) has the shape of the house table and goes the same way:
  table-<name>.webp -> table-<name>-portrait-{top,mid,bottom}[-3x].webp

Run: python3 scripts/build-portrait-table.py [name of a skin]
"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public/assets/raster'
SKIN = sys.argv[1] if len(sys.argv) > 1 else None
SRC = OUT / (f'table-{SKIN}.webp' if SKIN else 'table-topdown.webp')
PIECE = f'table-{SKIN}-portrait' if SKIN else 'table-portrait'

S_EDGE = 6.0               # desktop raster: outer edge of the wood (px below the image edge)
S_FELT = 150.0             # desktop raster: felt is flat from here on
BET_LINE_RGB = np.array({'heritage-green': [208, 204, 178], 'heritage-bordeaux': [230, 201, 180]}.get(SKIN, [226, 214, 190]), dtype=np.float32)

src = np.asarray(Image.open(SRC).convert('RGBA')).astype(np.float32)
SH, SW = src.shape[:2]
SR = SH / 2                # desktop cap radius incl. the 6px margin


def bilinear(img, x, y):
    x = np.clip(x, 0, img.shape[1] - 1.001)
    y = np.clip(y, 0, img.shape[0] - 1.001)
    x0 = np.floor(x).astype(int)
    y0 = np.floor(y).astype(int)
    fx = (x - x0)[..., None]
    fy = (y - y0)[..., None]
    a = img[y0, x0] * (1 - fx) + img[y0, x0 + 1] * fx
    b = img[y0 + 1, x0] * (1 - fx) + img[y0 + 1, x0 + 1] * fx
    return a * (1 - fy) + b * fy


def box_blur(a, r):
    """Separable box blur (edge-padded), run three times: close to a gaussian."""
    for _ in range(3):
        for axis in (0, 1):
            pad = [(0, 0)] * a.ndim
            pad[axis] = (r, r)
            c = np.cumsum(np.pad(a, pad, mode='edge'), axis=axis, dtype=np.float64)
            n = a.shape[axis]
            hi = np.take(c, np.arange(2 * r, 2 * r + n), axis=axis)
            lo = np.take(c, np.arange(0, n), axis=axis)
            a = ((hi - lo) / (2 * r)).astype(np.float32)
    return a


# ---------- felt: the desktop cloth, flattened (weave kept, large-scale shading removed) and mirror-tiled ----------
patch = src[292:632, 520:1400, :3]
low = box_blur(patch, 24)
flat = patch - low + patch.reshape(-1, 3).mean(axis=0)
PH, PW = flat.shape[:2]


def felt(x, y):
    xi = np.mod(np.round(x).astype(int), 2 * PW)
    yi = np.mod(np.round(y).astype(int), 2 * PH)
    xi = np.where(xi >= PW, 2 * PW - 1 - xi, xi)
    yi = np.where(yi >= PH, 2 * PH - 1 - yi, yi)
    return flat[yi, xi]


def felt_between(x, y):
    """The cloth between its pixels, for a picture finer than the raster."""
    x0, y0 = np.floor(x), np.floor(y)
    fx, fy = (x - x0)[..., None], (y - y0)[..., None]
    a = felt(x0, y0) * (1 - fx) + felt(x0 + 1, y0) * fx
    b = felt(x0, y0 + 1) * (1 - fx) + felt(x0 + 1, y0 + 1) * fx
    return a * (1 - fy) + b * fy


def build(PX, suffix):
    """PX: output pixels per cqw."""
    FINE = PX / 10
    W = 94 * PX                # table width
    R = W // 2                 # cap radius
    MID = 48 * PX              # longest straight section (oval 140cqw tall) plus 2cqw, so "cover" never crops sideways
    H = 2 * R + MID
    K = 42 / 90 * FINE         # depth scale: 90px of desktop wood -> 4.2cqw (16.5px on a 393px phone)
    BET_LINE = 8.0 * PX        # betting line: depth below the outer edge (mobileSeatAnchors BET_LINE_INSET)
    BET_LINE_W = 4.6 * FINE    # 0.46cqw: ~1.8px on a 393px phone

    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    xx += 0.5
    yy += 0.5
    out = np.zeros((H, W, 4), dtype=np.float32)

    top = yy < R
    bottom = yy >= R + MID
    mid = ~top & ~bottom

    # Depth below the outer edge and the matching point in the desktop raster.
    depth = np.zeros((H, W), dtype=np.float32)
    sx = np.zeros_like(depth)
    sy = np.zeros_like(depth)

    for mask, cy in ((top, R), (bottom, R + MID)):
        vx = xx - R
        vy = yy - cy
        r = np.hypot(vx, vy)
        d = R - r
        ds = S_EDGE + np.maximum(d, 0) / K
        rs = SR - ds
        ux = np.divide(vx, r, out=np.zeros_like(vx), where=r > 0)
        uy = np.divide(vy, r, out=np.zeros_like(vy), where=r > 0)
        cxs = np.where(vx < 0, SR, SW - SR)
        depth[mask] = d[mask]
        sx[mask] = (cxs + ux * rs)[mask]
        sy[mask] = (SR + uy * rs)[mask]

    # Straight sides: the desktop table is lit from the upper left, so a side run must come from the cap that faces
    # the same way. The stretch of cap around its sideways point (+-17 degrees) is unrolled over the straight run.
    along = yy - R
    left = xx < R
    d_side = np.where(left, xx, W - xx)
    rs_side = SR - (S_EDGE + d_side / K)
    theta = (along - MID / 2) / FINE / (SR - S_EDGE)
    if SKIN:  # dark wood: the light on the padded edge would start and stop at the seams, so this edge runs on straight
        theta = theta * (d_side / K < 74)
    depth[mid] = d_side[mid]
    sx[mid] = np.where(left, SR - rs_side * np.cos(theta), (SW - SR) + rs_side * np.cos(theta))[mid]
    sy[mid] = (SR + rs_side * np.sin(theta))[mid]

    ds_all = S_EDGE + np.maximum(depth, 0) / K
    rail = bilinear(src, sx, sy)[..., :3]
    cloth = felt(xx, yy) if FINE == 1 else felt_between(xx / FINE, yy / FINE)
    # Rail and its shadow on the cloth come from the raster; past the shadow the flattened cloth takes over.
    t = np.clip((ds_all - (S_FELT - 14)) / 14, 0, 1)[..., None]
    rgb = rail * (1 - t) + cloth * t

    # Cream betting line, redrawn at the phone inset (anti-aliased).
    line = np.clip(BET_LINE_W / 2 + 0.5 - np.abs(depth - BET_LINE), 0, 1)[..., None] * 0.92
    rgb = rgb * (1 - line) + BET_LINE_RGB * line

    out[..., :3] = rgb
    out[..., 3] = np.clip(depth + 0.5, 0, 1) * 255

    img = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), 'RGBA')
    for name, box in (('top', (0, 0, W, R)), ('mid', (0, R, W, R + MID)), ('bottom', (0, R + MID, W, H))):
        p = OUT / f'{PIECE}-{name}{suffix}.webp'
        img.crop(box).save(p, 'WEBP', quality=84, method=6)
        print(p.relative_to(ROOT), p.stat().st_size)
    img.save(f'/tmp/table-portrait-full{suffix}.png')


build(10, '')
build(14, '-3x')
