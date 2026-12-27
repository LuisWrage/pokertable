#!/usr/bin/env python3
"""
Floppy's pictures (public/assets/croupier/floppy.webp and floppy-rest.webp, src/croupier/figure.json) from the photo of
the dealer button.

scripts/floppy/button.webp is the picture luis made with Gemini, cut out, 1024 x 1024. It shows the button turned a
little to the side. The ellipse of the engraved ring gives the angle, and with it every pixel gets its place on the
button (angle around the axis, distance from the middle or depth on the side). From that come

  roll   the button with an empty plate, its rim turned step by step. The six inlays repeat every 60 degrees, so one
         sixth of a turn is a whole round. The plate inside the engraved ring stays upright.
  turn   the same button turned from its usual side until it looks straight ahead. The other side is the mirror.
  faces  the engravings alone, with a soft edge, laid on the plate while the game runs.
  rest   the button with his usual face, small and whole: he stands like this in the lobby, which needs nothing else.

scripts/floppy/faces/<name>.webp: the same photo with another face, with its background. The face of button.webp is
"joy", his usual one is "awake".

Run: python3 scripts/build-floppy.py   (needs numpy and Pillow)
"""
from pathlib import Path
import json
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
PHOTO = ROOT / 'scripts/floppy/button.webp'
FACES = ROOT / 'scripts/floppy/faces'
SHEET = ROOT / 'public/assets/croupier/floppy.webp'
REST = ROOT / 'public/assets/croupier/floppy-rest.webp'
DATA = ROOT / 'src/croupier/figure.json'

TALL = 300            # height of the button in the sheet
REST_TALL = 160       # height of the small picture: twice what the largest lobby shows
ROLL_STEPS = 24       # pictures for one sixth of a turn
TURN_STEPS = 7        # from the usual side to straight ahead

# The engraved ring in the photo: middle, half axes, slant (fitted ellipse).
MIDDLE = np.array([479.3, 516.74])
RING = 321.2
SLANT = np.radians(-6.07)
YAW = np.arccos(283.9 / RING)
RIM = 374.0           # radius of the whole button
DEPTH = 156.0         # its thickness
TWIST = np.radians(7)  # so far the photo is turned in its own plane
SIXTH = np.pi / 3
INLAY = -22.2         # the middle of the inlay at the upper right, in degrees
PLATE = RING - 14     # the empty plate ends in front of the engraved ring
MARKS = (262, 350, 700, 684)  # the part of the photo the face lies in: left, top, right, bottom
FEATHER = 12


def look_up(image, x, y):
    """Bilinear, edges repeated."""
    h, w = image.shape[:2]
    x, y = np.clip(x, 0, w - 1.001), np.clip(y, 0, h - 1.001)
    x0, y0 = x.astype(int), y.astype(int)
    fx, fy = (x - x0)[..., None], (y - y0)[..., None]
    top = image[y0, x0] * (1 - fx) + image[y0, x0 + 1] * fx
    low = image[y0 + 1, x0] * (1 - fx) + image[y0 + 1, x0 + 1] * fx
    return top * (1 - fy) + low * fy


def soften(mask, px):
    """Blurred mask (three box passes)."""
    out = mask.astype(np.float32)
    for _ in range(3):
        for axis in (0, 1):
            pad = [(px, px) if a == axis else (0, 0) for a in (0, 1)]
            total = np.cumsum(np.pad(out, [(p[0] + 1, p[1]) if a == axis else (0, 0) for a, p in enumerate(pad)], mode='edge'), axis=axis)
            take = lambda s, e: total[s:e] if axis == 0 else total[:, s:e]
            n = out.shape[axis]
            out = (take(2 * px + 1, 2 * px + 1 + n) - take(0, n)) / (2 * px + 1)
    return out


class View:
    """The button seen from one side: which pixel shows which point of it."""

    def __init__(self, yaw, slant):
        self.yaw = yaw
        self.a = np.array([np.cos(slant), np.sin(slant)])
        self.b = np.array([-np.sin(slant), np.cos(slant)])
        self.shift = DEPTH * np.sin(yaw)
        # The middle of the whole button stays where it is in every view.
        self.front = MIDDLE + USUAL_HALF - self.a * self.shift / 2 if yaw != YAW else MIDDLE

    def points(self, x, y):
        """Angle, distance from the middle on the front (up to RIM), depth on the side (0 on the front) and whether it is there."""
        dx, dy = x - self.front[0], y - self.front[1]
        pa, pb = dx * self.a[0] + dy * self.a[1], dx * self.b[0] + dy * self.b[1]
        cos = np.cos(self.yaw)
        r = np.hypot(pa / cos, pb)
        reach = cos * np.sqrt(np.clip(RIM**2 - pb**2, 0, None))
        side = (r > RIM) & (pa > 0)
        depth = np.where(side, (pa - reach) / max(self.shift, 1e-6), 0)
        angle = np.where(side, np.arctan2(pb, reach / cos), np.arctan2(pb, pa / cos))
        there = (r <= RIM) | (side & (depth <= 1) & (np.abs(pb) < RIM))
        return angle, np.minimum(r, RIM), np.clip(depth, 0, 1), there

    def pixels(self, angle, r, depth):
        pa = r * np.cos(self.yaw) * np.cos(angle) + depth * self.shift
        pb = r * np.sin(angle)
        return self.front[0] + pa * self.a[0] + pb * self.b[0], self.front[1] + pa * self.a[1] + pb * self.b[1]

    def on_plate(self, twist):
        """Matrix from the flat plate to the picture."""
        c, s = np.cos(twist), np.sin(twist)
        m = np.column_stack([self.a * np.cos(self.yaw), self.b]) @ np.array([[c, -s], [s, c]])
        return np.vstack([np.column_stack([m, self.front]), [0, 0, 1]])


USUAL_HALF = np.array([np.cos(SLANT), np.sin(SLANT)]) * DEPTH * np.sin(YAW) / 2
USUAL = View(YAW, SLANT)
Y, X = np.mgrid[0:1024, 0:1024].astype(np.float32)


def read(path):
    image = np.asarray(Image.open(path).convert('RGBA')).astype(np.float32)
    return image[..., :3], image[..., 3] / 255


def empty_plate(photo):
    """The photo without its face: the plate is so even that a smooth surface through what lies around it fills it."""
    left, top, right, bottom = MARKS
    _, r, depth, _ = USUAL.points(X, Y)
    plate = (r < PLATE) & (depth == 0)
    inside = (X >= left) & (X < right) & (Y >= top) & (Y < bottom)
    near = plate & ~inside
    u, v = (X - MIDDLE[0]) / RIM, (Y - MIDDLE[1]) / RIM
    terms = np.stack([u**i * v**j for i in range(5) for j in range(5 - i)], -1)
    out = photo.copy()
    blend = soften(inside, 8)[..., None]
    for c in range(3):
        way, *_ = np.linalg.lstsq(terms[near][::7], photo[..., c][near][::7], rcond=None)
        smooth = terms @ way
        out[..., c] = photo[..., c] * (1 - blend[..., 0]) + smooth * blend[..., 0]
    grain = np.random.default_rng(7).normal(0, 0.8, photo.shape[:2])[..., None]
    return out + grain * blend


def rim_textures(photo):
    """
    The rim unrolled, angle by angle: once without inlays (light and material alone) and once what an inlay does to it.
    Rows go from the engraved ring over the edge to the back of the side.
    """
    turn = np.radians(np.arange(-180, 180, 0.25))
    rows = [(r, 0.0) for r in np.linspace(RING, RIM, 40)] + [(RIM, d) for d in np.linspace(0.02, 1, 60)]
    grid_r, grid_d = np.array(rows).T
    x, y = USUAL.pixels(turn[None], grid_r[:, None], grid_d[:, None])
    seen = look_up(photo, x, y)
    # An inlay sits every sixth, its middle at -83 degrees; ten degrees to each side are its own.
    off = np.abs((turn + np.pi / 2 - TWIST + SIXTH / 2) % SIXTH - SIXTH / 2)
    free = off > np.radians(12.5)
    bare = seen.copy()
    for row in range(len(rows)):
        # Behind the horizon the side cannot be seen; what is there is never asked for.
        for c in range(3):
            bare[row, ~free, c] = np.interp(turn[~free], turn[free], seen[row, free, c], period=2 * np.pi)
    # The inlay at the upper right shows its front and its side in the best light.
    at = ((np.arange(0, 60, 0.25) - 30 + INLAY + 180) * 4).round().astype(int) % len(turn)
    return bare, seen[:, at] / np.maximum(bare[:, at], 1)


def rim_rows(r, depth):
    return np.where(depth > 0, 40 + (depth - 0.02) / 0.98 * 59, (r - RING) / (RIM - RING) * 39)


def bare_at(bare, angle, rows):
    return look_up(np.concatenate([bare, bare[:, :1]], 1), (np.degrees(angle) + 180) % 360 * 4, rows)


def inlays_at(ratio, angle, rows):
    """What the inlays do at that angle of the photo."""
    place = np.degrees(angle - np.radians(INLAY) + SIXTH / 2) % 60
    return look_up(np.concatenate([ratio, ratio[:, :1]], 1), place * 4, rows)


def rolled(empty, alpha, bare, ratio, turned):
    """The button with its rim turned on by that angle."""
    angle, r, depth, there = USUAL.points(X, Y)
    rim = there & (r > RING)
    rows = rim_rows(r, depth)[rim]
    out = empty.copy()
    out[rim] = bare_at(bare, angle[rim], rows) * inlays_at(ratio, angle[rim] - turned, rows)
    return on_rim(r, out, empty), alpha


def on_rim(r, rim, plate):
    """Towards the engraved ring the photo itself takes over."""
    keep = np.clip((r - RING) / 6, 0, 1)[..., None]
    return rim * keep + plate * (1 - keep)


def turned(empty, bare, ratio, k):
    """The button turned towards the viewer: k = 1 as in the photo, k = 0 straight ahead."""
    view = View(YAW * k, SLANT * k)
    twist = TWIST * (1 - k)

    # Straight ahead the light of both sides meets, so the way over to the mirrored side has no jump.
    share = 0.5 + 0.5 * k

    def seen(x, y):
        angle, r, depth, there = view.points(x, y)
        here, across = angle + twist, np.pi - angle + TWIST * (1 + k)
        other = (depth == 0)[..., None] * (1 - share)
        rows = np.maximum(rim_rows(r, depth), 0)
        plate = look_up(empty, *USUAL.pixels(here, r, depth)) * (1 - other) + look_up(empty, *USUAL.pixels(across, r, depth)) * other
        rim = (bare_at(bare, here, rows) * (1 - other) + bare_at(bare, across, rows) * other) * inlays_at(ratio, here, rows)
        return on_rim(r, rim, plate) * there[..., None], there.astype(np.float32)

    # Four looks per pixel give the outline a clean edge.
    colour, cover = 0, 0
    for ox, oy in ((-0.25, -0.25), (0.25, -0.25), (-0.25, 0.25), (0.25, 0.25)):
        c, t = seen(X + ox, Y + oy)
        colour, cover = colour + c / 4, cover + t / 4
    face = view.on_plate(-twist) @ np.linalg.inv(USUAL.on_plate(0))
    return colour / np.maximum(cover, 1e-3)[..., None], cover, face


def face_of(photo, empty):
    """Only the engraving, on a soft patch of the plate around it."""
    left, top, right, bottom = MARKS
    different = np.abs(photo - empty).max(-1) > 14
    inside = (X >= left + 2 * FEATHER) & (X < right - 2 * FEATHER) & (Y >= top + 2 * FEATHER) & (Y < bottom - 2 * FEATHER)
    marks = soften(different & inside, 4) > 0.02
    soft = np.clip(soften(marks, 5) * 2.2, 0, 1)
    return photo, soft


def small(colour, cover, box, scale):
    """Cuts a box out of the big picture and makes it small, without a dark edge."""
    pre = np.dstack([np.clip(colour, 0, 255) * cover[..., None], cover * 255]).round().clip(0, 255).astype(np.uint8)
    size = (round((box[2] - box[0]) * scale), round((box[3] - box[1]) * scale))
    return Image.fromarray(pre, 'RGBa').resize(size, Image.LANCZOS, box=box, reducing_gap=None).convert('RGBA')


def main():
    photo, alpha = read(PHOTO)
    empty = empty_plate(photo)
    bare, ratio = rim_textures(photo)
    there = np.argwhere(alpha > 0.5)
    top, bottom = there[:, 0].min(), there[:, 0].max() + 1
    scale = TALL / (bottom - top)
    middle = MIDDLE + USUAL_HALF
    # Every picture of the button has the same frame, with its middle in the middle.
    half = np.ceil(np.array([RIM + 14, RIM + 16]) * scale) / scale
    frame = (middle[0] - half[0], middle[1] - half[1], middle[0] + half[0], middle[1] + half[1])

    rolls = [small(*rolled(empty, alpha, bare, ratio, SIXTH * i / ROLL_STEPS), frame, scale) for i in range(ROLL_STEPS)]
    turns, plates = [], []
    to_sheet = np.array([[scale, 0, -frame[0] * scale], [0, scale, -frame[1] * scale], [0, 0, 1]])
    mark = np.array([[1 / scale, 0, MARKS[0]], [0, 1 / scale, MARKS[1]], [0, 0, 1]])
    for i in range(TURN_STEPS):
        k = 1 - i / (TURN_STEPS - 1)
        if i == 0:
            colour, cover, face = empty, alpha, np.eye(3)
        else:
            colour, cover, face = turned(empty, bare, ratio, k)
        turns.append(small(colour, cover, frame, scale))
        m = to_sheet @ face @ mark
        plates.append([round(float(v), 4) for v in (m[0, 0], m[1, 0], m[0, 1], m[1, 1], m[0, 2], m[1, 2])])
    looks = {'joy': photo, **{path.stem: read(path)[0] for path in sorted(FACES.glob('*.webp'))}}
    faces = {name: small(*face_of(look, empty), MARKS, scale) for name, look in looks.items()}

    w, h = rolls[0].size
    columns, gap = 8, 2
    pictures = [*rolls, *turns]
    rows = -(-len(pictures) // columns)
    fw, fh = faces['joy'].size
    sheet = Image.new('RGBA', (columns * (w + gap) + gap, rows * (h + gap) + fh + 2 * gap))
    places = []
    for i, picture in enumerate(pictures):
        at = (gap + i % columns * (w + gap), gap + i // columns * (h + gap))
        sheet.paste(picture, at)
        places.append(at)
    face_at = {}
    for i, (name, picture) in enumerate(faces.items()):
        face_at[name] = (gap + i * (fw + gap), gap + rows * (h + gap))
        sheet.paste(picture, face_at[name])
    sheet.save(SHEET, quality=90, alpha_quality=95, method=6)
    rest = turns[0].copy()
    rest.alpha_composite(faces['awake'], (round(plates[0][4]), round(plates[0][5])))
    rest.resize((round(w * REST_TALL / h), REST_TALL), Image.LANCZOS).save(REST, quality=90, alpha_quality=95, method=6)
    data = {
        'note': 'made by scripts/build-floppy.py from scripts/floppy/',
        'frame': [w, h],
        'face': [fw, fh],
        'tall': TALL,
        'foot': round((bottom - 3 - frame[1]) * scale, 1),
        'radius': round(RIM * scale, 1),
        'roll': places[:ROLL_STEPS],
        'turn': [{'at': at, 'plate': plate} for at, plate in zip(places[ROLL_STEPS:], plates)],
        'faces': face_at,
    }
    text = json.dumps(data, indent=2)
    DATA.write_text(text + '\n')
    print(sheet.size, SHEET.stat().st_size, 'bytes', list(faces))


if __name__ == '__main__':
    main()
