#!/usr/bin/env python3
"""
The figures of DM Sans in equal width (public/assets/fonts/dm-sans-figures.woff2).

DM Sans has no tabular figures of its own ("1" is half as wide as "0"), so a number that counts would tremble and
the figures of a column would not stand under each other. This takes 0 to 9 from the bundled font, gives all ten the
same advance at every weight and puts each one in the middle of it. The outlines stay as they are.

DM Sans: Copyright 2014 The DM Sans Project Authors (https://github.com/googlefonts/dm-fonts), SIL Open Font License 1.1.

Run: python3 scripts/build-figure-font.py   (needs fonttools and brotli)
"""
from pathlib import Path

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables._g_l_y_f import GlyphCoordinates
from fontTools.varLib.hvar import add_HVAR
from fontTools.varLib.iup import iup_delta

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2'
TARGET = ROOT / 'public/assets/fonts/dm-sans-figures.woff2'
# The widest figure is the zero. A little less than its own room keeps a number as dense as the words beside it.
SHARE = 0.93

font = TTFont(SOURCE)
options = Options()
options.layout_features = []
# STAT stays: without it Safari takes the font for one of the old kind, whose weights run around 1.0, and shows every
# figure in the thinnest cut whatever weight is asked for (https://bugs.webkit.org/show_bug.cgi?id=170119).
options.drop_tables += ['GSUB', 'GPOS', 'GDEF', 'DSIG', 'MVAR']
options.name_IDs = [0, 1, 2, 3, 4, 6, 13, 14]
options.notdef_outline = True
subsetter = Subsetter(options)
subsetter.populate(unicodes=range(0x30, 0x3A))
subsetter.subset(font)

glyf, gvar, hmtx = font['glyf'], font['gvar'], font['hmtx']
figures = [font.getBestCmap()[code] for code in range(0x30, 0x3A)]


def region(variation):
    return tuple(sorted(variation.axes.items()))


def full(name, variation):
    """Every delta of a glyph written out, also those the font leaves to be worked out."""
    coords, control = glyf._getCoordinatesAndControls(name, hmtx.metrics)
    if None not in variation.coordinates:
        return list(variation.coordinates)
    return iup_delta(variation.coordinates, coords, list(control.endPts))


zero = figures[0]
advance = round(hmtx[zero][0] * SHARE)
grows = {region(v): round((full(zero, v)[-3][0] - full(zero, v)[-4][0]) * SHARE) for v in gvar.variations[zero]}

for name in figures:
    variations = []
    for v in gvar.variations[name]:
        assert region(v) in grows, f'{name} varies where zero does not: {region(v)}'
        deltas = full(name, v)
        own = deltas[-3][0] - deltas[-4][0]
        shift = (grows[region(v)] - own) / 2 - deltas[-4][0]
        moved = [(round(x + shift), round(y)) for x, y in deltas[:-4]]
        v.coordinates = moved + [(0, 0), (grows[region(v)], 0), (0, 0), (0, 0)]
        variations.append(v)
    assert {region(v) for v in variations} == set(grows), f'{name} stands still where zero varies'
    glyph = glyf[name]
    room, left = hmtx[name]
    shift = round((advance - room) / 2)
    glyph.coordinates = GlyphCoordinates([(x + shift, y) for x, y in glyph.coordinates])
    glyph.recalcBounds(glyf)
    hmtx[name] = (advance, left + shift)

for record in font['name'].names:
    if record.nameID in (1, 4):
        record.string = 'DM Sans Figures'
    elif record.nameID in (3, 6):
        record.string = 'DMSansFigures'
if 'HVAR' in font:
    del font['HVAR']
add_HVAR(font)
font.flavor = 'woff2'
TARGET.parent.mkdir(parents=True, exist_ok=True)
font.save(TARGET)
print(f'{TARGET.relative_to(ROOT)}: {TARGET.stat().st_size} bytes, advance {advance}, {sorted(grows)}')
