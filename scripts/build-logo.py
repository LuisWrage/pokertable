#!/usr/bin/env python3
"""
The logo in every form the site needs, from the picture luis chose (2026-12-26).

scripts/logo/original.webp is the tile from that picture with a little of its surroundings, 1400 x 1400. The blue of
the tile is measured as one smooth surface; what differs from it is the drawing. Of the drawing only the sign is used
(spade with the red seal), never the circle and the frame line around it.

  public/assets/raster/club-emblem.webp    the sign in its own cream, transparent: lobby
  public/favicon.png                       browser tab: white tile, the sign in blue, large
  public/icons/icon-192.png, icon-512.png  white tile with round corners, the sign in blue
  public/icons/icon-maskable-512.png       Android cuts its own shape: white to the edge
  public/apple-touch-icon.png              iPhone home screen: white to the edge, iOS rounds the corners
  public/og-share.jpg                      preview of a shared link: the tile on the stone floor

Run: python3 scripts/build-logo.py [folder]   (needs numpy and Pillow; with a folder also the large originals for the
app: icon-voll-1024.png and zeichen-transparent.png)
"""
from pathlib import Path
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / 'public'

# Measured in original.webp: the tile, its corner radius, the radius that separates the sign from the circle.
MIDDLE = 700
HALF = 682
CORNER = 294
SIGN_R = 480

# The icons: flat, two colours and the paper.
BLUE = (27, 54, 103)
SEAL = (200, 38, 28)
ICON_SIGN = 0.62      # height of the sign on the tile
TAB_SIGN = 0.84       # the same in the browser tab, where 16px have to do


def grow(mask, steps):
    for _ in range(steps):
        p = np.pad(mask, 1)
        mask = p[1:-1, 1:-1] | p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]
    return mask


def rounded(size, box, radius):
    """A soft-edged rounded square as a mask."""
    big = Image.new('L', (size * 4, size * 4))
    ImageDraw.Draw(big).rounded_rectangle([v * 4 for v in box], radius * 4, fill=255)
    return big.resize((size, size), Image.LANCZOS)


def take_apart():
    """-> the drawing on the blue surface (RGBA), the size of the tile."""
    photo = np.asarray(Image.open(ROOT / 'scripts/logo/original.webp').convert('RGB')).astype(np.float32)
    n = photo.shape[0]
    y, x = np.mgrid[0:n, 0:n].astype(np.float32) / (n / 2) - 1
    terms = np.stack([x**i * y**j for i in range(4) for j in range(4 - i)], axis=-1)
    inside = np.asarray(rounded(n, (MIDDLE - HALF + 8, MIDDLE - HALF + 8, MIDDLE + HALF - 8, MIDDLE + HALF - 8), CORNER - 8)) > 254
    blue = inside & ~grow(photo.sum(axis=2) > 170, 6)
    fit = np.linalg.lstsq(terms[blue][::7], photo[blue][::7], rcond=None)[0]
    surface = np.clip(terms @ fit, 0, 255)

    away = np.linalg.norm(photo - surface, axis=2)
    drawn = inside & (away > 90)
    solid = ~grow(~drawn, 2)
    # The colour of the drawing runs outward over its soft edge; how far a pixel is on its way there is its opacity.
    colour, known = np.where(solid[..., None], photo, 0), solid
    for _ in range(14):
        total, count = np.zeros_like(colour), np.zeros((n, n), np.float32)
        for step in ((0, 1), (0, -1), (1, 1), (1, -1)):
            total += np.roll(colour * known[..., None], step[1], step[0])
            count += np.roll(known, step[1], step[0])
        fresh = ~known & (count > 0)
        colour[fresh] = total[fresh] / count[fresh][:, None]
        known = known | fresh
    way = colour - surface
    alpha = ((photo - surface) * way).sum(axis=2) / np.maximum((way**2).sum(axis=2), 1)
    alpha = np.where(solid, 1, np.where(grow(drawn, 2) & known, np.clip((alpha - 0.04) / 0.92, 0, 1), 0))
    drawing = np.dstack([colour, alpha * 255])
    cut = slice(MIDDLE - HALF, MIDDLE + HALF)
    return Image.fromarray(np.round(drawing[cut, cut]).astype(np.uint8))


def within(drawing, radius):
    """The part of the drawing inside a circle around the middle."""
    part = np.asarray(drawing).copy()
    y, x = np.mgrid[0:part.shape[0], 0:part.shape[1]] - part.shape[0] / 2
    part[np.hypot(x, y) > radius] = 0
    return Image.fromarray(part)


def fitted(picture, size):
    """Scaled with premultiplied colour, so no dark or light seam appears at transparent edges."""
    return picture.convert('RGBa').resize((size, size), Image.LANCZOS).convert('RGBA')


def flat(sign):
    """The sign in plain blue, its seal in plain red."""
    part = np.asarray(sign).astype(np.int16)
    seal = part[..., 0] - part[..., 1] > 70
    colour = np.where(seal[..., None], SEAL, BLUE)
    return Image.fromarray(np.dstack([colour, part[..., 3]]).astype(np.uint8))


def icon(sign, size, share, corner=0.0):
    """White tile with the sign in the middle; `share` is the height of the sign, `corner` the radius of the tile."""
    tile = Image.new('RGBA', (size, size), 'white')
    drawn = fitted(sign, round(size * share))
    tile.alpha_composite(drawn, ((size - drawn.width) // 2, (size - drawn.height) // 2))
    if corner:
        tile.putalpha(rounded(size, (0, 0, size - 1, size - 1), corner * size))
    return tile


def main():
    sign = within(take_apart(), SIGN_R)
    box = sign.getchannel('A').point(lambda a: 255 if a > 8 else 0).getbbox()
    # Square around the sign, a hair of air on every side.
    reach = max(box[2] - box[0], box[3] - box[1]) / 2 * 1.02
    cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    alone = sign.crop(tuple(round(v) for v in (cx - reach, cy - reach, cx + reach, cy + reach)))
    blue = flat(alone)
    corner = CORNER / (2 * HALF)

    fitted(alone, 512).save(PUBLIC / 'assets/raster/club-emblem.webp', quality=90, method=6)
    for size in (192, 512):
        icon(blue, size, ICON_SIGN, corner).save(PUBLIC / f'icons/icon-{size}.png', optimize=True)
    icon(blue, 512, ICON_SIGN).convert('RGB').save(PUBLIC / 'icons/icon-maskable-512.png', optimize=True)
    icon(blue, 180, ICON_SIGN).convert('RGB').save(PUBLIC / 'apple-touch-icon.png', optimize=True)
    icon(blue, 64, TAB_SIGN, corner).save(PUBLIC / 'favicon.png', optimize=True)

    stone = Image.open(PUBLIC / 'assets/raster/floor-stone.webp').convert('RGB')
    high = round(stone.width * 630 / 1200)
    top = (stone.height - high) // 2
    share = stone.crop((0, top, stone.width, top + high)).resize((1200, 630), Image.LANCZOS).convert('RGBA')
    size, left, up = 400, 400, 115
    shadow = Image.new('RGBA', share.size)
    shadow.paste((0, 0, 0, 170), (left, up + 14), rounded(size, (0, 0, size - 1, size - 1), corner * size))
    share.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(22)))
    share.alpha_composite(icon(blue, size, ICON_SIGN, corner), (left, up))
    share.convert('RGB').save(PUBLIC / 'og-share.jpg', quality=88, optimize=True)

    if len(sys.argv) > 1:
        out = Path(sys.argv[1])
        out.mkdir(parents=True, exist_ok=True)
        icon(blue, 1024, ICON_SIGN).convert('RGB').save(out / 'icon-voll-1024.png', optimize=True)
        fitted(alone, 1024).save(out / 'zeichen-transparent.png', optimize=True)


main()
