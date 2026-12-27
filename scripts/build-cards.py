#!/usr/bin/env python3
"""
All cards: the faces of both decks and the two backs of the house.

  public/assets/cards/4color/<card>.svg     every suit in its own ink, 52 faces
  public/assets/cards/classic/<card>.svg    diamonds in the red of the hearts, clubs in the ink of the spades
                                            (hearts and spades look the same in both, so they exist once)
  public/assets/cards/card-back.svg, card-back-competitive.svg

A face is bright paper, the rank as large as the corner allows, the suit small beside it and large below. All thirteen ranks
are drawn alike. The rank is Hepta Slab (OFL, @fontsource-variable/hepta-slab), written into the file as a path. The four
inks keep apart in lightness too, so nobody needs to tell red from green: scripts/build-hand-preview.mjs comes after this one.

Run: python3 scripts/build-cards.py   (needs fonttools and brotli)
"""
from pathlib import Path

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parent.parent
CARDS = ROOT / 'public/assets/cards'
FONT = ROOT / 'node_modules/@fontsource-variable/hepta-slab/files/hepta-slab-latin-wght-normal.woff2'
WEIGHT = 720

W, H = 140, 196
PAPER, PAPER_LOW, OUTLINE = '#FDF9EE', '#F8F0DD', '#CFC2A2'
IVORY = '#F6EEDC'
INK, RED, BLUE, GREEN = '#1C2348', '#D23B26', '#2273BD', '#0E5A40'
FOUR = {'S': INK, 'H': RED, 'D': BLUE, 'C': GREEN}
CLASSIC = {'D': RED, 'C': INK}
RANKS = 'AKQJT98765432'

# The suits on a field of 100 x 100.
SUITS = {
    'S': 'M50 7C35 28 13 44 13 62C13 74 22 82 34 82C40 82 45 79 48 74C47 83 43 89 35 93L65 93C57 89 53 83 52 74C55 79 60 82 66 82C78 82 87 74 87 62C87 44 65 28 50 7Z',
    'H': 'M50 89C48 87 13 61 13 37C13 22 23 12 36 12C43 12 48 16 50 23C52 16 57 12 64 12C77 12 87 22 87 37C87 61 52 87 50 89Z',
    'D': 'M50 7C57 24 72 41 85 50C72 59 57 76 50 93C43 76 28 59 15 50C28 41 43 24 50 7Z',
    'C': 'M50 11C39 11 31 19 31 30C31 36 34 42 38 45C35 44 32 43 29 43C19 43 11 51 11 61C11 71 19 79 30 79C38 79 44 74 47 68C46 79 42 88 34 92L66 92C58 88 54 79 53 68C56 74 62 79 70 79C81 79 89 71 89 61C89 51 81 43 71 43C68 43 65 44 62 45C66 42 69 36 69 30C69 19 61 11 50 11Z',
}

RANK_AT, RANK_HIGH, RANK_WIDE = (11, 14), 54, 71    # corner, height of a capital, the widest a rank gets
SMALL, LARGE = (91, 13, 0.38), (26, 87, 0.88)       # x, y and scale of the two suits

font = instantiateVariableFont(TTFont(FONT), {'wght': WEIGHT})
glyphs, names = font.getGlyphSet(), font.getBestCmap()
unit = RANK_HIGH / font['OS/2'].sCapHeight


def number(v):
    return f'{v:.1f}'.rstrip('0').rstrip('.')


def rank_path(rank):
    """The rank as one path, its left and upper edge on the corner. "10" is drawn closer together to keep its height."""
    text = '10' if rank == 'T' else rank
    top = font['OS/2'].sCapHeight
    # Letters of one text and the way from one to the next.
    x, laid = 0, []
    for letter in text:
        laid.append((names[ord(letter)], x))
        x += glyphs[names[ord(letter)]].width - (70 if rank == 'T' else 0)
    bounds = BoundsPen(glyphs)
    for name, at in laid:
        glyphs[name].draw(TransformPen(bounds, (1, 0, 0, 1, at, 0)))
    left, _, right, _ = bounds.bounds
    across = min(unit, RANK_WIDE / (right - left))
    pen = SVGPathPen(glyphs, ntos=number)
    for name, at in laid:
        glyphs[name].draw(TransformPen(pen, (across, 0, 0, -unit, RANK_AT[0] + (at - left) * across, RANK_AT[1] + top * unit)))
    return pen.getCommands()


def face(rank, suit, ink):
    small, large = (f'<path transform="translate({x} {y}) scale({s})" d="{SUITS[suit]}"/>' for x, y, s in (SMALL, LARGE))
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}">
  <defs><linearGradient id="p" x1="0" y1="0" x2="0" y2="1"><stop stop-color="{PAPER}"/><stop offset="1" stop-color="{PAPER_LOW}"/></linearGradient></defs>
  <rect x="0.8" y="0.8" width="{W - 1.6}" height="{H - 1.6}" rx="8.2" fill="url(#p)" stroke="{OUTLINE}" stroke-width="1.6"/>
  <g fill="{ink}">
    <path d="{RANK[rank]}"/>
    {small}
    {large}
  </g>
</svg>
'''


BACK_INK, BACK_DEEP = '#29326A', '#1C2348'
BACK = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">
  <rect width="{W}" height="{H}" rx="9" fill="{BACK_INK}"/>
  <rect x="9" y="9" width="122" height="178" rx="5" fill="none" stroke="{IVORY}" stroke-width="8"/>
  <path d="M70 48L109 98L70 148L31 98Z" fill="{BACK_DEEP}" stroke="{IVORY}" stroke-width="7" stroke-linejoin="round"/>
  <rect x="57.5" y="85.5" width="25" height="25" rx="2.5" fill="{RED}"/>
</svg>
'''
BACK_COMPETITIVE = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}">
  <rect width="{W}" height="{H}" rx="9" fill="{BACK_INK}"/>
  <rect x="9" y="9" width="122" height="178" rx="5" fill="none" stroke="{IVORY}" stroke-width="8"/>
  <path d="M70 53L105 98L70 143L35 98Z" fill="{IVORY}" stroke="{IVORY}" stroke-width="4" stroke-linejoin="round"/>
</svg>
'''

RANK = {rank: rank_path(rank) for rank in RANKS}
total = 0
for deck, inks in (('4color', FOUR), ('classic', CLASSIC)):
    (CARDS / deck).mkdir(parents=True, exist_ok=True)
    for suit, ink in inks.items():
        for rank in RANKS:
            total += (CARDS / deck / f'{rank}{suit}.svg').write_text(face(rank, suit, ink))
(CARDS / 'card-back.svg').write_text(BACK)
(CARDS / 'card-back-competitive.svg').write_text(BACK_COMPETITIVE)
print(f'{len(RANKS) * 6} faces, {round(total / 1024)} kB')
