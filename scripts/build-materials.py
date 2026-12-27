#!/usr/bin/env python3
"""
The house table, the stools and the floor.

  scripts/table-skins/house.webp            the table as it was painted: its shape, its wood, its betting line
  scripts/table-skins/stools/<rim>.webp     a stool with its rim (scripts/build-stool-rims.py), the cushion is covered
  public/assets/raster/table-topdown.webp   1920 x 924
  public/assets/raster/stool-<rim>.webp     512 x 512
  public/assets/raster/floor-petrol.webp    1920 x 1080

Colours, cloth and wood come from scripts/table-skins/material.py. After the table: scripts/build-table-skins.py and
scripts/build-portrait-table.py for the tables made from it.

Run: python3 scripts/build-materials.py [table] [stools] [floor]   (needs numpy and Pillow)
"""
from pathlib import Path
import sys

import numpy as np
from PIL import Image

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent / 'table-skins'))
from material import CLOTH, IVORY, LINE, RAIL, SOURCES, bilinear, desktop_table, maple, places, point, rgb, save, smooth, threads  # noqa: E402

PAD = rgb('#1B2550')


def table():
    house = np.asarray(Image.open(SOURCES / 'house.webp').convert('RGBA')).astype(np.float32)
    depth, _, _, way = places(house.shape)
    grey = house[..., :3].mean(axis=2)

    # Wood out to the outline: the soft pixels at the edge take the colour of the wood beside them.
    wood = np.where((depth < 2.5)[..., None], bilinear(house, *point(way, np.full_like(depth, 2.5))), house)[..., :3]
    mean = wood[(depth > 20) & (depth < 80)].mean(axis=0)
    pad = PAD * np.clip(0.42 + grey / 75, 0.4, 1.9)[..., None]
    rail = maple(wood, mean) + (pad - maple(wood, mean)) * smooth(depth, RAIL - 0.5, RAIL + 2.5)[..., None]

    near = np.abs(depth - LINE + 1) < 7
    line = np.clip((grey - 68) / 105, 0, 1) * near
    save(desktop_table(rail, house[..., 3], line, CLOTH['house']), 'table-topdown', 93)


MIDDLE = 255.25           # of a stool picture, in pixels
DISC = 212.0              # radius of the ivory disc: 41.4 % of the picture, every rim begins at 214
THICK = 7.0               # how much of its edge shows below
EDGE = rgb('#BFAF8A')


def disc(at, radius):
    return np.clip(radius + 0.5 - at, 0, 1)[..., None]


def stool(rim):
    """An ivory disc set into the rim: flat face for the text, its thickness below, a thin dark joint around it."""
    art = np.asarray(Image.open(SOURCES / f'stools/{rim}.webp').convert('RGBA')).astype(np.float32)
    y, x = np.mgrid[0:art.shape[0], 0:art.shape[1]].astype(np.float32)
    dx, dy = x - MIDDLE, y - MIDDLE
    r = np.maximum(np.hypot(dx, dy), 1e-3)
    ring = art[..., :3]
    if rim == 'topdown':
        # The wood reaches in as far as the metal rims do, and out to the outline.
        look = np.where(r < 224, np.interp(r, [214, 224], [219.5, 224]), np.minimum(r, 252.5))
        ring = bilinear(ring, MIDDLE + dx / r * look, MIDDLE + dy / r * look)
        ring = maple(ring, ring[(r > 228) & (r < 246)].mean(axis=0))
    joint = ring[(r > 216) & (r < 221)].mean(axis=0) * 0.27
    out = joint + (ring - joint) * smooth(r, 213, 215.5)[..., None]
    out += (EDGE - out) * disc(r, DISC)
    # The rim throws a breath of shadow on the face, most of it above.
    shade = 1 - (0.05 + 0.09 * np.clip(-dy / r, 0, 1)) * np.exp(-np.maximum(DISC - r, 0) / 4)
    face = disc(r, DISC) * disc(np.hypot(dx, dy + THICK), DISC)
    out += (IVORY * shade[..., None] - out) * face
    save(np.dstack([np.clip(out, 0, 255).round(), art[..., 3]]).astype(np.uint8), f'stool-{rim}', 90)


def stools():
    for picture in sorted((SOURCES / 'stools').glob('*.webp')):
        stool(picture.stem)


GROUND, LIT, DIM = rgb('#1D5752'), rgb('#245F5A'), rgb('#174641')


def floor():
    """One calm surface under a soft lamp. Its grain keeps the wide gradient from breaking into bands."""
    yy, xx = np.mgrid[0:1080, 0:1920].astype(np.float32)
    far = np.hypot((xx - 960) / 1150, (yy - 430) / 800)
    tone = np.where((far < 0.55)[..., None], LIT + (GROUND - LIT) * smooth(far, 0, 0.55)[..., None], GROUND + (DIM - GROUND) * smooth(far, 0.55, 1.28)[..., None])
    grain = threads(tone.shape[:2], 0.7, 0.7, np.random.default_rng(11))[..., None] * 1.2
    save(np.clip(tone + grain, 0, 255).round().astype(np.uint8), 'floor-petrol', 92)


PARTS = {'table': table, 'stools': stools, 'floor': floor}

if __name__ == '__main__':
    for part in sys.argv[1:] or PARTS:
        PARTS[part]()
