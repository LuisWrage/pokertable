#!/usr/bin/env python3
"""
Table skins: the painting of a skin, laid exactly on the shape of the house table.

Everything on the table (cards, chips, puck, stools, the zones of the cloth) is measured on
public/assets/raster/table-topdown.webp. A skin therefore never brings its own shape. Every output pixel is looked up in
the painting at the point with the same outward normal and the same place between outer edge, inner rail edge, cloth edge
and betting line. The outline is the one of the house table, pixel for pixel, the betting line is redrawn on its stadium,
and the cloth is laid without the card slots a painting may show (the game draws its own).

The weave of the cloth comes from the house table, the colours, the light and the visible grain from the painting. A
painting smaller than the table on a large screen is sharpened and gets the finest grain of its wood from there too.

  scripts/table-skins/<name>.png or .jpg        painting, the floor around it is never used
  public/assets/raster/table-<name>.webp        1920 x 924, like table-topdown.webp

Run: python3 scripts/build-table-skins.py, then python3 scripts/build-portrait-table.py <name>
"""
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
HOUSE = ROOT / 'public/assets/raster/table-topdown.webp'

# The house table: centre lines of its stadiums (x of the two cap centres, y), depths below the outer edge.
CAP_L, CAP_R, CY = 462.0, 1458.0, 461.5
OUTER_R = 456.0
RAIL, CLOTH, LINE = 90.0, 121.0, 259.5
LINE_HALF = 2.4

# One entry per painting, measured on it: cap centres, centre line, outer radius, the same three depths, the depth of the
# betting line at the two ends of the table, and what to cover on the cloth (x0, y0, x1, y1). `outline`: for ends that
# are no true half circle, the outer radius at angles from straight up (0) to straight sideways (90 degrees).
# `sharp`: the painting is as large as the table.
SKINS = {
    'heritage-green': {
        'caps': (399.0, 907.0), 'cy': 378.3, 'r': 244.3, 'depths': (44.0, 64.0, 138.0), 'line_at_ends': 131.8,
        'line_rgb': (196, 192, 167), 'cover': (436, 298, 870, 420),
    },
    'heritage-bordeaux': {
        'file': 'heritage-bordeaux.jpg', 'sharp': True,
        'outline': ((0, 12, 27, 43, 58, 74, 90), (472, 468.5, 463, 458, 453, 448, 446)),
        'caps': (738.0, 1764.0), 'cy': 724.0, 'r': 472.0, 'depths': (94.0, 124.0, 269.0), 'line_at_ends': 257.0,
        'line_rgb': (221, 190, 169), 'cover': (836, 574, 1665, 803),
    },
}


def bilinear(img, x, y):
    x = np.clip(x, 0, img.shape[1] - 1.001)
    y = np.clip(y, 0, img.shape[0] - 1.001)
    x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = (x - x0)[..., None], (y - y0)[..., None]
    a = img[y0, x0] * (1 - fx) + img[y0, x0 + 1] * fx
    b = img[y0 + 1, x0] * (1 - fx) + img[y0 + 1, x0 + 1] * fx
    return a * (1 - fy) + b * fy


def blur(a, r, weight=None):
    """Box blur, three times (close to a gaussian). With a weight only the marked pixels count."""
    if weight is not None:
        w = weight[..., None].astype(np.float32)
        return blur(a * w, r) / np.maximum(blur(w, r), 1e-4)
    for _ in range(3):
        for axis in (0, 1):
            pad = [(0, 0)] * a.ndim
            pad[axis] = (r + 1, r)
            c = np.cumsum(np.pad(a, pad, mode='edge'), axis=axis, dtype=np.float64)
            n = a.shape[axis]
            hi = np.take(c, np.arange(2 * r + 1, 2 * r + 1 + n), axis=axis)
            lo = np.take(c, np.arange(0, n), axis=axis)
            a = ((hi - lo) / (2 * r + 1)).astype(np.float32)
    return a


house = np.asarray(Image.open(HOUSE).convert('RGBA')).astype(np.float32)
H, W = house.shape[:2]
yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)

# Place of every pixel: along the straight run or around a cap, and depth below the outer edge.
cx = np.clip(xx, CAP_L, CAP_R)
vx, vy = xx - cx, yy - CY
dist = np.maximum(np.hypot(vx, vy), 1e-3)
ux, uy = vx / dist, vy / dist
depth = OUTER_R - dist
run = (cx - CAP_L) / (CAP_R - CAP_L)
on_cloth = depth > CLOTH
near_line = np.abs(depth - LINE) < 9

# Weave: what is left of the house cloth without its large shading, as a share of its brightness.
grey = house[..., :3].mean(axis=2, keepdims=True)
cloth_mask = (depth > CLOTH + 6) & ~near_line
weave = np.where(cloth_mask[..., None], grey / np.maximum(blur(grey, 6, cloth_mask), 1), 1.0)
patch = weave[300:620, 520:1400]
tile_y = np.abs((np.arange(H) + 320) % 640 - 320).clip(0, 319)
weave = np.where(near_line[..., None], patch[tile_y][:, np.abs((np.arange(W) + 880) % 1760 - 880).clip(0, 879)], weave)
grain = grey / np.maximum(blur(grey, 2), 1)


def outer_radius(skin, sideways):
    if 'outline' not in skin:
        return skin['r']
    angles, radii = skin['outline']
    return np.interp(np.degrees(np.arcsin(np.minimum(sideways, 1))), angles, radii).astype(np.float32)


def build(name, skin):
    art = np.asarray(Image.open(ROOT / 'scripts/table-skins' / skin.get('file', f'{name}.png')).convert('RGBA')).astype(np.float32)[..., :3]
    (left, right), cy, r = skin['caps'], skin['cy'], skin['r']
    rail, cloth, line = skin['depths']
    px = r / 244.3  # the margins below were found on a painting of this radius
    soft_r, even_r, gap = round(8 * px), round(12 * px), round(4 * px)

    # Cloth of the painting without line and card slots, only its colour and light.
    ay, ax = np.mgrid[0:art.shape[0], 0:art.shape[1]].astype(np.float32)
    a_vx, a_vy = ax - np.clip(ax, left, right), ay - cy
    a_dist = np.maximum(np.hypot(a_vx, a_vy), 1e-3)
    a_depth = outer_radius(skin, np.abs(a_vx) / a_dist) - a_dist
    a_line = line + (skin['line_at_ends'] - line) * np.abs(a_vx) / a_dist
    x0, y0, x1, y1 = skin['cover']
    free = (a_depth > cloth + 9 * px) & (np.abs(a_depth - a_line) > 6 * px) & ~((ax > x0) & (ax < x1) & (ay > y0) & (ay < y1))
    light = blur(art, soft_r, free)
    # Under the slots the light runs on evenly from the cloth above them to the cloth below.
    fall = np.linspace(0, 1, y1 - y0, dtype=np.float32)[:, None, None]
    light[y0:y1, x0:x1] = light[y0 - gap, x0:x1] * (1 - fall) + light[y1 + gap, x0:x1] * fall
    light = blur(light, even_r, a_depth > cloth + 9 * px)

    a_d = np.interp(depth, [0, RAIL, CLOTH, LINE, OUTER_R], [1.5, rail, cloth, line, r])
    a_r = outer_radius(skin, np.abs(ux)) - a_d
    sx = left + run * (right - left) + ux * a_r
    sy = cy + uy * a_r
    rgb = bilinear(art, sx, sy)
    if not skin.get('sharp'):
        rgb = (rgb + 0.7 * (rgb - blur(rgb, 1))) * (1 + 0.5 * (grain - 1))

    felt = bilinear(light, sx, sy) * weave
    t = np.clip((depth - (CLOTH + 16)) / 14, 0, 1)[..., None]
    rgb = rgb * (1 - t) + felt * t

    ink = np.clip(LINE_HALF + 0.5 - np.abs(depth - LINE), 0, 1)[..., None]
    paint = np.array(skin['line_rgb'], dtype=np.float32) * (1 + 0.35 * (weave - 1))
    rgb = rgb * (1 - ink) + paint * ink

    out = np.dstack([np.clip(rgb, 0, 255), house[..., 3]]).astype(np.uint8)
    p = ROOT / f'public/assets/raster/table-{name}.webp'
    Image.fromarray(out, 'RGBA').save(p, 'WEBP', quality=88, method=6)
    print(p.relative_to(ROOT), p.stat().st_size)


for name, skin in SKINS.items():
    build(name, skin)
