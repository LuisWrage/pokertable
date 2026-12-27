"""
What the painted things are made of: the cloth, the maple and the tools to lay them on a table. Shared by
scripts/build-materials.py, scripts/build-table-skins.py and scripts/build-portrait-table.py.

The shape of a table is the one of the house picture (house.webp): a stadium. Every point on it has a place along the
edge and a depth below the outer edge, and everything here is said in those two numbers.
"""
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent.parent
RASTER = ROOT / 'public/assets/raster'
SOURCES = Path(__file__).resolve().parent


def rgb(hexa):
    return np.array([int(hexa[i:i + 2], 16) for i in (1, 3, 5)], dtype=np.float32)


IVORY = rgb('#F6EEDC')
MAPLE = rgb('#E7CCA3')
CLOTH = {'house': rgb('#304C93'), 'heritage-green': rgb('#2A7046'), 'heritage-bordeaux': rgb('#8E2F3E')}

# The house picture, 1920 x 924: centres of the two round ends, outer radius, and the depths of the inner edge of the
# wood, of the edge of the cloth and of the betting line.
CAP_L, CAP_R, CY = 462.0, 1458.0, 461.5
OUTER_R = 456.0
RAIL, FELT, LINE = 91.5, 122.5, 259.5
RUN = CAP_R - CAP_L
ROUND = np.pi * OUTER_R


def smooth(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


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


# ---------- places on the house table ----------

def places(shape):
    """For every pixel of the desktop picture: depth below the outer edge, outward normal, way along the edge."""
    yy, xx = np.mgrid[0:shape[0], 0:shape[1]].astype(np.float32)
    vx, vy = xx - np.clip(xx, CAP_L, CAP_R), yy - CY
    dist = np.maximum(np.hypot(vx, vy), 1e-3)
    ux, uy = vx / dist, vy / dist
    turn = np.arctan2(uy, ux)
    way = np.where(vx > 0, RUN + (turn + np.pi / 2) * OUTER_R,
                   np.where(vx < 0, 2 * RUN + ROUND + np.mod(turn - np.pi / 2, 2 * np.pi) * OUTER_R,
                            np.where(vy < 0, xx - CAP_L, RUN + ROUND + CAP_R - xx)))
    return OUTER_R - dist, ux, uy, way


def point(way, depth):
    """The pixel at a way along the edge and a depth."""
    way = np.mod(way, 2 * (RUN + ROUND))
    x, y, nx, ny = np.empty_like(way), np.full_like(way, CY), np.zeros_like(way), np.zeros_like(way)
    top = way < RUN
    x[top], ny[top] = CAP_L + way[top], -1
    right = ~top & (way < RUN + ROUND)
    a = (way[right] - RUN) / OUTER_R - np.pi / 2
    x[right], nx[right], ny[right] = CAP_R, np.cos(a), np.sin(a)
    low = (way >= RUN + ROUND) & (way < 2 * RUN + ROUND)
    x[low], ny[low] = CAP_R - (way[low] - RUN - ROUND), 1
    left = way >= 2 * RUN + ROUND
    a = (way[left] - 2 * RUN - ROUND) / OUTER_R + np.pi / 2
    x[left], nx[left], ny[left] = CAP_L, np.cos(a), np.sin(a)
    return x + nx * (OUTER_R - depth), y + ny * (OUTER_R - depth)


# ---------- cloth ----------

def threads(shape, across, along, rng):
    """Noise drawn out in one direction, without a seam at the edges of the tile; spread 1."""
    fy, fx = np.fft.fftfreq(shape[0])[:, None], np.fft.rfftfreq(shape[1])[None]
    noise = np.fft.rfft2(rng.standard_normal(shape)) * np.exp(-2 * np.pi ** 2 * ((across * fy) ** 2 + (along * fx) ** 2))
    out = np.fft.irfft2(noise, s=shape)
    return (out / out.std()).astype(np.float32)


def weave(shape, seed=7):
    """Fine wool cloth: short thin threads both ways, laid over and under each other, and a little nap. Spread 1."""
    rng = np.random.default_rng(seed)
    side = 1024
    weft, warp = threads((side, side), 0.6, 5, rng), threads((side, side), 5, 0.6, rng)
    slub = threads((side, side), 0.8, 18, rng) + threads((side, side), 18, 0.8, rng)
    nap = threads((side, side), 0.75, 0.75, rng)
    # Over and under: where the thread of one direction lies on top, the other one dips.
    over = threads((side, side), 1.6, 1.6, rng) > 0
    tile = np.where(over, weft, warp) + 0.16 * slub + 0.6 * nap
    tile = np.clip(tile / tile.std(), -2.6, 2.6)
    reps = (shape[0] // side + 1, shape[1] // side + 1)
    return np.tile(tile, reps)[:shape[0], :shape[1]]


def cloth(colour, light, fibre, depth, up, strength=0.027):
    """
    Cloth of one colour under the lamp. `light` is 1 for the plain colour, `fibre` the weave, `depth` the way from the
    edge of the cloth inwards in desktop pixels, `up` how much the edge looks up (1 at the top of the picture, where the
    rail throws its shadow, -1 at the bottom).
    """
    reach = 7 + 9 * np.clip(up, 0, 1)
    dark = 0.40 + 0.26 * up
    shadow = 1 - dark * np.exp(-np.maximum(depth, 0) / reach)
    tone = (light * shadow * (1 + strength * fibre))[..., None] * colour
    return tone + (np.maximum(fibre, 0) * shadow * 0.8)[..., None]


# ---------- wood ----------

def maple(wood, mean):
    """A picture of light wood in the tone of the house: its grain stays, its lights and shadows a little softer."""
    return MAPLE * (np.maximum(wood, 1) / mean) ** 0.8


def lamp(shape):
    """The light on the desktop cloth: a wide soft lamp above the upper half. 1 on average."""
    yy, xx = np.mgrid[0:shape[0], 0:shape[1]].astype(np.float32)
    far = ((xx - shape[1] / 2) / 1010) ** 2 + ((yy - 330) / 560) ** 2
    return 0.85 + 0.195 * np.exp(-1.0 * far)


def desktop_table(rail, alpha, line, colour):
    """
    The finished desktop picture: `rail` is wood and padded edge on the shape of the house table, the cloth is laid
    inside, the betting line painted on it (`line`, 0 to 1) and the outline cut like the house picture (`alpha`).
    """
    depth, _, uy, _ = places(alpha.shape)
    fibre = weave(alpha.shape)
    felt = cloth(colour, lamp(alpha.shape), fibre, depth - FELT, -uy)
    out = rail + (felt - rail) * smooth(depth, FELT - 1.2, FELT + 1.8)[..., None]
    paint = IVORY * (0.94 + 0.018 * fibre)[..., None]
    out = out + (paint - out) * line[..., None]
    return np.dstack([np.clip(out, 0, 255), alpha]).round().astype(np.uint8)


def save(picture, name, quality):
    p = RASTER / f'{name}.webp'
    Image.fromarray(picture).save(p, 'WEBP', quality=quality, method=6, alpha_quality=100, use_sharp_yuv=True)
    print(p.relative_to(ROOT), p.stat().st_size)


# ---------- edges of a painting ----------

STEP = 4.0


def strip(picture, from_depth, to_depth):
    """The rim of a table unrolled: one column every STEP pixels along the edge, two rows for a pixel of depth."""
    depth = np.arange(from_depth, to_depth, 0.5, dtype=np.float32)
    way, down = np.meshgrid(np.arange(0, 2 * (RUN + ROUND), STEP, dtype=np.float32), depth)
    return depth, bilinear(picture, *point(way.ravel(), down.ravel())).reshape(*way.shape, 3)


def _ring(cost, bend):
    """Row of the cheapest line through a strip, from left to right and closed; a step up or down costs `bend`."""
    n, m = cost.shape
    laps = np.concatenate([cost] * 3, axis=1)
    best, back = laps[:, 0].copy(), np.zeros((n, 3 * m), dtype=int)
    for j in range(1, 3 * m):
        came = np.stack([np.append(best[1:], np.inf) + bend, best, np.insert(best[:-1], 0, np.inf) + bend])
        pick = came.argmin(axis=0)
        back[:, j] = np.arange(n) + 1 - pick
        best = came.min(axis=0) + laps[:, j]
    rows = np.empty(3 * m, dtype=int)
    rows[-1] = best.argmin()
    for j in range(3 * m - 1, 0, -1):
        rows[j - 1] = back[rows[j], j]
    return rows[m:2 * m]


def inner_edges(picture, tint):
    """
    Where a painting laid on the house table has its groove between wood and inner ring and the edge of its cloth, as
    depths along the edge. `tint(strip)` is high on cloth and low on wood.
    """
    depth, rim = strip(picture, 80, 140)
    grey = rim.mean(axis=2, keepdims=True)
    groove = grey - blur(grey, 7)
    groove = (groove / (blur(np.abs(groove), 12) + 2))[..., 0]
    is_cloth = blur(tint(rim)[..., None], 2)[..., 0]
    level = (is_cloth[depth > 134].mean() + is_cloth[(depth > 108) & (depth < 113)].mean()) / 2
    cloth_side = -np.cumsum(np.where(is_cloth > level, -1.0, 1.0), axis=0) / 3
    out = []
    for cost, bend, lo, hi in ((groove, 0.15, 84, 108), (cloth_side, 0.5, 108, 136)):
        inside = (depth > lo) & (depth < hi)
        line = depth[_ring(np.where(inside[:, None], cost, 1e3), bend)]
        even = np.convolve(np.concatenate([line[-4:], line, line[:4]]), np.ones(9) / 9, 'valid')
        out.append(even.astype(np.float32))
    return out


def along(line, way):
    """A line from `inner_edges` at every place of the picture."""
    at = np.arange(len(line)) * STEP
    return np.interp(way, at, line, period=2 * (RUN + ROUND)).astype(np.float32)
