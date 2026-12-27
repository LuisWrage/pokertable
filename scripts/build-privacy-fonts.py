#!/usr/bin/env python3
"""
The two typefaces of public/datenschutz.html, which stands outside the build of the app: only the letters German text needs.

  public/assets/hepta-slab-latin.woff2        headings, one weight (720)
  public/assets/instrument-sans-latin.woff2   text, weights 400 to 700

Both are OFL, taken from @fontsource-variable. Run: python3 scripts/build-privacy-fonts.py   (needs fonttools and brotli)
"""
from pathlib import Path

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parent.parent
FONTS = ROOT / 'node_modules/@fontsource-variable'
LETTERS = ''.join(chr(c) for c in range(0x20, 0x7F)) + 'ÄÖÜäöüßéè§·„“”‚‘’–…€\u00a0'

for family, axes in (('hepta-slab', {'wght': 720}), ('instrument-sans', {'wght': (400, 700)})):
    font = instantiateVariableFont(TTFont(FONTS / family / f'files/{family}-latin-wght-normal.woff2'), axes)
    options = Options(flavor='woff2', layout_features=['kern', 'liga', 'mark', 'ccmp'])
    subset = Subsetter(options)
    subset.populate(text=LETTERS)
    subset.subset(font)
    font.flavor = 'woff2'
    out = ROOT / f'public/assets/{family}-latin.woff2'
    font.save(out)
    print(out.relative_to(ROOT), out.stat().st_size)
