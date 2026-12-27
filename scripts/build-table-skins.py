#!/usr/bin/env python3
"""
Table skins: the painting of a skin, laid exactly on the shape of the house table.

Everything on the table (cards, chips, puck, stools, the zones of the cloth) is measured on
public/assets/raster/table-topdown.webp. A skin therefore never brings its own shape. Every output pixel is looked up in
the painting at the point with the same outward normal and the same place between outer edge, inner rail edge, cloth edge
and betting line. A painting wavers a little along its inner edges; they are found on it and laid straight. The outline is
the one of the house table, pixel for pixel, the betting line is drawn on its stadium.

Wood and padded edge come from the painting, the cloth from scripts/table-skins/material.py in the colour of the skin. A
painting smaller than the table on a large screen is sharpened and gets the finest grain of its wood from the house table.

  scripts/table-skins/<name>.png or .jpg        painting, the floor around it is never used
  public/assets/raster/table-<name>.webp        1920 x 924, like table-topdown.webp

Run: python3 scripts/build-table-skins.py, then python3 scripts/build-portrait-table.py
"""
from pathlib import Path
import sys

import numpy as np
from PIL import Image

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent / 'table-skins'))
from material import CAP_L, CAP_R, CLOTH, FELT, LINE, OUTER_R, RAIL, SOURCES, along, bilinear, blur, desktop_table, inner_edges, maple, places, save  # noqa: E402

EDGE = 121.0       # where the cloth of the painting is laid to begin with
LINE_HALF = 2.4


def green(rim):
    return (rim[..., 1] - (rim[..., 0] + rim[..., 2]) / 2) / (rim.mean(axis=2) + 6)


def red(rim):
    return (rim[..., 0] - rim[..., 1]) / (rim.mean(axis=2) + 6)


# One entry per painting, measured on it: cap centres, centre line, outer radius, the depths of inner rail edge, cloth edge
# and betting line. `outline`: for ends that are no true half circle, the outer radius at angles from straight up (0) to
# straight sideways (90 degrees). `sharp`: the painting is as large as the table. `cloth`: how to tell its cloth from its wood.
SKINS = {
    'heritage-green': {
        'caps': (399.0, 907.0), 'cy': 378.3, 'r': 244.3, 'depths': (44.0, 64.0, 138.0), 'cloth': green,
    },
    'heritage-bordeaux': {
        'file': 'heritage-bordeaux.jpg', 'sharp': True, 'light_wood': True,
        'outline': ((0, 12, 27, 43, 58, 74, 90), (472, 468.5, 463, 458, 453, 448, 446)),
        'caps': (738.0, 1764.0), 'cy': 724.0, 'r': 472.0, 'depths': (94.0, 124.0, 269.0), 'cloth': red,
    },
}

house = np.asarray(Image.open(SOURCES / 'house.webp').convert('RGBA')).astype(np.float32)
alpha = house[..., 3]
depth, ux, uy, way = places(alpha.shape)
run = (np.clip(np.arange(house.shape[1]), CAP_L, CAP_R)[None] - CAP_L) / (CAP_R - CAP_L)
grey = house[..., :3].mean(axis=2, keepdims=True)
grain = grey / np.maximum(blur(grey, 2), 1)


def outer_radius(skin, sideways):
    if 'outline' not in skin:
        return skin['r']
    angles, radii = skin['outline']
    return np.interp(np.degrees(np.arcsin(np.minimum(sideways, 1))), angles, radii).astype(np.float32)


def build(name, skin):
    art = np.asarray(Image.open(SOURCES / skin.get('file', f'{name}.png')).convert('RGB')).astype(np.float32)
    (left, right), cy, r = skin['caps'], skin['cy'], skin['r']

    def laid(at_depth):
        """The painting on the house table, looked up at these depths."""
        a_r = outer_radius(skin, np.abs(ux)) - np.interp(at_depth, [0, 90, EDGE, LINE, OUTER_R], [1.5, *skin['depths'], r])
        return bilinear(art, left + run * (right - left) + ux * a_r, cy + uy * a_r)

    groove, edge = (along(line, way) for line in inner_edges(laid(depth), skin['cloth']))
    # From the middle of the wood inwards the depth runs evenly between the edges as they were painted.
    t1, t2 = (depth - 55) / (RAIL - 55), (depth - RAIL) / (FELT - RAIL)
    straight = np.where(depth < 55, np.maximum(depth, 2.5), np.where(depth < RAIL, 55 + t1 * (groove - 55), groove + t2 * (edge - groove)))
    rail = laid(straight)
    if not skin.get('sharp'):
        rail = (rail + 0.7 * (rail - blur(rail, 1))) * (1 + 0.5 * (grain - 1))
    if skin.get('light_wood'):
        rail = maple(rail, rail[(depth > 20) & (depth < 80)].mean(axis=0))

    line = np.clip(LINE_HALF + 0.5 - np.abs(depth - LINE), 0, 1)
    save(desktop_table(rail, alpha, line, CLOTH[name]), f'table-{name}', 93)


for name, skin in SKINS.items():
    build(name, skin)
