#!/usr/bin/env python3
"""
The logo in every form the site needs, from the picture luis chose (2026-12-26).

scripts/logo/original.webp is the tile from that picture with a little of its surroundings, 1400 x 1400. From it come the
blue of the tile as one smooth surface (without the rounded corners and the shadow) and the drawing on it, cut out:
the sign (spade with the red seal), the circle around it and the frame line. Every picture is put together from these.

  public/assets/raster/club-emblem.webp    the sign alone, transparent: lobby
  public/favicon.png                       browser tab: tile and sign, large, no lines (they would blur at 16px)
  public/icons/icon-192.png, icon-512.png  the whole tile with its round corners
  public/icons/icon-maskable-512.png       Android cuts its own shape: blue to the edge, sign and circle, no frame line
  public/apple-touch-icon.png              iPhone home screen: blue to the edge, iOS rounds the corners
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

# Measured in original.webp: the tile, its corner radius, the radii that separate sign, circle and frame line.
MIDDLE = 700
HALF = 682
CORNER = 294
SIGN_R = 480
CIRCLE_R = 540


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
    """-> the blue surface (RGB) and the drawing on it (RGBA), both the size of the tile."""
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
    as_picture = lambda a: Image.fromarray(np.round(a[cut, cut]).astype(np.uint8))
    return as_picture(surface), as_picture(drawing)


def within(drawing, radius):
    """The part of the drawing inside a circle around the middle."""
    part = np.asarray(drawing).copy()
    y, x = np.mgrid[0:part.shape[0], 0:part.shape[1]] - part.shape[0] / 2
    part[np.hypot(x, y) > radius] = 0
    return Image.fromarray(part)


def fitted(picture, size):
    """Scaled with premultiplied colour, so no dark or light seam appears at transparent edges."""
    return picture.convert('RGBa').resize((size, size), Image.LANCZOS).convert('RGBA')


def on(surface, drawing):
    return Image.alpha_composite(surface.convert('RGBA'), drawing)


def main():
    surface, drawing = take_apart()
    side = surface.width
    sign = within(drawing, SIGN_R)
    box = sign.getchannel('A').point(lambda a: 255 if a > 8 else 0).getbbox()
    # Square around the sign, a hair of air on every side.
    reach = max(box[2] - box[0], box[3] - box[1]) / 2 * 1.02
    cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    alone = sign.crop(tuple(round(v) for v in (cx - reach, cy - reach, cx + reach, cy + reach)))

    full = on(surface, drawing)
    tile = full.copy()
    tile.putalpha(rounded(side, (0, 0, side - 1, side - 1), CORNER))

    fitted(alone, 512).save(PUBLIC / 'assets/raster/club-emblem.webp', quality=90, method=6)
    for size in (192, 512):
        fitted(tile, size).save(PUBLIC / f'icons/icon-{size}.png', optimize=True)
    fitted(on(surface, within(drawing, CIRCLE_R)), 512).convert('RGB').save(PUBLIC / 'icons/icon-maskable-512.png', optimize=True)
    fitted(full, 180).convert('RGB').save(PUBLIC / 'apple-touch-icon.png', optimize=True)

    tab = surface.convert('RGBA')
    big = fitted(alone, round(side * 0.84))
    tab.alpha_composite(big, ((side - big.width) // 2,) * 2)
    tab.putalpha(rounded(side, (0, 0, side - 1, side - 1), CORNER))
    fitted(tab, 64).save(PUBLIC / 'favicon.png', optimize=True)

    stone = Image.open(PUBLIC / 'assets/raster/floor-stone.webp').convert('RGB')
    high = round(stone.width * 630 / 1200)
    top = (stone.height - high) // 2
    share = stone.crop((0, top, stone.width, top + high)).resize((1200, 630), Image.LANCZOS).convert('RGBA')
    size, left, up = 400, 400, 115
    shadow = Image.new('RGBA', share.size)
    shadow.paste((0, 0, 0, 170), (left, up + 14), rounded(size, (0, 0, size - 1, size - 1), CORNER * size / side))
    share.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(22)))
    share.alpha_composite(fitted(tile, size), (left, up))
    share.convert('RGB').save(PUBLIC / 'og-share.jpg', quality=88, optimize=True)

    if len(sys.argv) > 1:
        out = Path(sys.argv[1])
        out.mkdir(parents=True, exist_ok=True)
        fitted(full, 1024).convert('RGB').save(out / 'icon-voll-1024.png', optimize=True)
        fitted(alone, 1024).save(out / 'zeichen-transparent.png', optimize=True)


main()
