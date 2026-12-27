#!/usr/bin/env python3
"""
Portrait table pieces from the desktop table pictures (public/assets/raster/table-topdown.webp and the skins).

The phone table is the same table turned on its long axis, not a second drawing: every output pixel is looked up
in the desktop picture at the point with the same outward normal (so the lighting stays upright) and the same
relative depth below the outer edge. Only the rail profile is scaled (wood + padded edge ~63 % of the desktop
depth: 4.2cqw of visible wood on the phone, 16 to 18px). The cloth is laid at its own scale
(scripts/table-skins/material.py), and the betting line is painted closer to the rail.

Output (10px per cqw, table 94cqw wide):
  table-portrait-top.webp     940 x 470   upper cap (semicircle)
  table-portrait-mid.webp     940 x 480   straight section; the CSS shows as much of it as the oval is long
  table-portrait-bottom.webp  940 x 470   lower cap

A table skin (scripts/build-table-skins.py) has the shape of the house table and goes the same way:
  table-<name>.webp -> table-<name>-portrait-{top,mid,bottom}.webp

Run: python3 scripts/build-portrait-table.py [house] [name of a skin ...]   (nothing: all of them)
"""
from pathlib import Path
import sys

import numpy as np
from PIL import Image

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent / 'table-skins'))
from material import CLOTH, FELT, IVORY, RASTER, bilinear, cloth, save, smooth, weave  # noqa: E402

PX = 10                    # output px per cqw
W = 94 * PX                # table width
R = W // 2                 # cap radius
MID = 48 * PX              # longest straight section (oval 140cqw tall) plus 2cqw, so "cover" never crops sideways
H = 2 * R + MID
K = 42 / 90                # depth scale: 90px of desktop wood -> 4.2cqw (16.5px on a 393px phone)
S_EDGE = 6.0               # desktop picture: outer edge of the wood (px below the image edge)
S_FELT = S_EDGE + FELT     # desktop picture: the cloth starts here
BET_LINE = 8.0 * PX        # betting line: depth below the outer edge (mobileSeatAnchors BET_LINE_INSET)
BET_LINE_W = 4.6           # px (0.46cqw: ~1.8px on a 393px phone)
OVER = 2                   # the rail is looked up this much finer and averaged, so its thin lights stay smooth


def spots(scale):
    """Middles of the output pixels, `scale` of them for every pixel in each direction."""
    yy, xx = np.mgrid[0:H * scale, 0:W * scale].astype(np.float32)
    return (xx + 0.5) / scale, (yy + 0.5) / scale


def depth_at(xx, yy):
    """Depth below the outer edge: from the round end above and below, from the side in between."""
    cy = np.clip(yy, R, R + MID)
    side = np.minimum(xx, W - xx)
    return np.where(cy == yy, side, R - np.hypot(xx - R, yy - cy))


def rail_of(src, straight_edge):
    """Wood and padded edge, looked up in the desktop picture."""
    sh, sw = src.shape[:2]
    sr = sh / 2            # desktop cap radius incl. the 6px margin
    xx, yy = spots(OVER)
    depth = depth_at(xx, yy)
    ds = S_EDGE + np.maximum(depth, 0.8) / K
    left = xx < R

    cy = np.where(yy < R, R, R + MID)
    vx, vy = xx - R, yy - cy
    r = np.maximum(np.hypot(vx, vy), 1e-3)
    sx = np.where(left, sr, sw - sr) + vx / r * (sr - ds)
    sy = sr + vy / r * (sr - ds)

    # Straight sides: the desktop table is lit from the upper left, so a side run must come from the cap that faces
    # the same way. The stretch of cap around its sideways point (+-17 degrees) is unrolled over the straight run.
    mid = (yy >= R) & (yy < R + MID)
    theta = (yy - R - MID / 2) / (sr - S_EDGE)
    if straight_edge:      # the light on the padded edge would start and stop at the seams, so this edge runs on straight
        theta = theta * (np.maximum(depth, 0) / K < 74)
    sx = np.where(mid, np.where(left, sr - (sr - ds) * np.cos(theta), (sw - sr) + (sr - ds) * np.cos(theta)), sx)
    sy = np.where(mid, sr + (sr - ds) * np.sin(theta), sy)
    fine = bilinear(src, sx, sy)
    return fine.reshape(H, OVER, W, OVER, 3).mean(axis=(1, 3))


def build(name):
    house = name == 'house'
    piece = 'table-portrait' if house else f'table-{name}-portrait'
    src = np.asarray(Image.open(RASTER / ('table-topdown.webp' if house else f'table-{name}.webp')).convert('RGB')).astype(np.float32)
    xx, yy = spots(1)
    depth = depth_at(xx, yy)
    ds = S_EDGE + np.maximum(depth, 0) / K

    # The lamp: brighter towards the upper end, a little darker below and along the rail. It rests at 1 where the pieces meet.
    up = np.where(yy < R, (R - yy) / R, np.where(yy >= R + MID, (R + MID - yy) / R, 0))
    light = 1.015 + np.where(up > 0, 0.07, 0.12) * np.sign(up) * up ** 2 - 0.09 * np.exp(-np.maximum(ds - S_FELT, 0) / 130)
    fibre = weave((H, W))
    felt = cloth(CLOTH[name], light, fibre, (ds - S_FELT), np.where(up == 0, 0, (up * R) / np.maximum(np.hypot(xx - R, up * R), 1)))
    rail = rail_of(src, not house)
    rgb = rail + (felt - rail) * smooth(ds, S_FELT - 0.8, S_FELT + 2.2)[..., None]

    # Betting line at the phone inset (anti-aliased).
    line = np.clip(BET_LINE_W / 2 + 0.5 - np.abs(depth - BET_LINE), 0, 1)[..., None] * 0.94
    rgb = rgb * (1 - line) + IVORY * (0.95 + 0.018 * fibre)[..., None] * line

    alpha = np.clip(depth + 0.5, 0, 1) * 255
    img = np.dstack([np.clip(rgb, 0, 255).round(), alpha]).astype(np.uint8)
    for part, a, b in (('top', 0, R), ('mid', R, R + MID), ('bottom', R + MID, H)):
        # Only the round ends have an outline of their own.
        save(img[a:b] if part != 'mid' else img[a:b, :, :3], f'{piece}-{part}', 90)


for each in sys.argv[1:] or CLOTH:
    build(each)
