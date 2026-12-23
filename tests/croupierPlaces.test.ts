import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CLIPS, SHEET_SRC, createFigure, type ClipName } from '../src/croupier/figure';
import { standAtButton, standAtRest, standBehindCards, standInFront, type Box, type NotePlace, type Screen, type Stand } from '../src/croupier/places';

const box = (left: number, top: number, w: number, h: number): Box => ({ left, top, right: left + w, bottom: top + h });
/** Measured on the real table while it is the player's turn. */
const SCREENS: Record<string, { screen: Screen; buttons: Box[] }> = {
  'phone upright': {
    screen: { layout: 'portrait', width: 393, height: 852, dock: box(0, 780, 393, 72), cards: box(140, 470, 120, 96), stool: box(170, 572, 54, 54) },
    buttons: [box(10, 788, 119, 54), box(137, 788, 119, 54), box(264, 788, 119, 54)],
  },
  'small phone': {
    screen: { layout: 'portrait', width: 360, height: 740, dock: box(0, 668, 360, 72), cards: box(128, 384, 104, 76), stool: box(157, 462, 46, 46) },
    buttons: [box(10, 676, 108, 54), box(126, 676, 108, 54), box(242, 676, 108, 54)],
  },
  'phone on its side': {
    screen: { layout: 'landscape', width: 844, height: 390, dock: box(680, 100, 164, 290), cards: box(250, 262, 84, 58), stool: box(314, 330, 54, 54) },
    buttons: [box(686, 205, 144, 50), box(686, 263, 144, 50), box(686, 321, 144, 50)],
  },
  tablet: {
    screen: { layout: 'column', width: 1024, height: 768, dock: box(830, 380, 194, 388), cards: box(300, 452, 106, 72), stool: box(378, 536, 72, 72) },
    buttons: [box(840, 586, 164, 48), box(840, 642, 164, 48), box(840, 698, 164, 48)],
  },
  desktop: {
    screen: { layout: 'desktop', width: 1440, height: 900, dock: box(1042, 726, 376, 154), cards: box(540, 558, 168, 114), stool: box(661, 686, 118, 118) },
    buttons: [box(1055, 819, 103, 48), box(1166, 819, 103, 48), box(1277, 819, 128, 48)],
  },
};
/** Two lines of text and the line with the buttons. */
const HIGH = 122;
const paper = (n: NotePlace): Box => box(n.left, n.grows === 'up' ? n.edge - HIGH : n.edge, n.width, HIGH);
const meet = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const body = (s: Stand): Box => box(s.x - s.tall * 0.25, s.y - s.tall, s.tall * 0.5, s.tall);

describe.each(Object.entries(SCREENS))('Floppy and his note on a %s', (_, { screen, buttons }) => {
  const inWindow = (b: Box) => b.left >= 0 && b.top >= 0 && b.right <= screen.width && b.bottom <= screen.height;

  it('stand beside each button without lying on any of them, on the own cards or on each other', () => {
    for (const button of buttons) {
      const stand = standAtButton(screen, button);
      const note = paper(stand.note!);
      expect(inWindow(note)).toBe(true);
      expect(inWindow(body(stand))).toBe(true);
      expect(meet(note, body(stand))).toBe(false);
      for (const other of buttons) expect(meet(note, other)).toBe(false);
      expect(meet(note, screen.cards!)).toBe(false);
      expect(meet(note, screen.stool!)).toBe(false);
      expect(stand.note!.width).toBeGreaterThanOrEqual(200);
    }
  });

  it('keep all buttons and the own cards free while he is asked', () => {
    const stand = standInFront(screen, 'ask');
    const note = paper(stand.note!);
    expect(inWindow(note)).toBe(true);
    for (const free of [...buttons, screen.cards!, screen.stool!, body(stand)]) expect(meet(note, free)).toBe(false);
  });

  it('look over the own cards where there is room for it', () => {
    const stand = standBehindCards(screen, 'rest');
    if (screen.layout === 'landscape') return expect(stand).toBeNull();
    expect(inWindow(paper(stand!.note!))).toBe(true);
    expect(stand!.behind).toBe(true);
    expect(meet(paper(stand!.note!), screen.cards!)).toBe(false);
  });

  it('he waits small beside the own seat, off the buttons, the cards and the stool', () => {
    const stand = standAtRest(screen);
    expect(stand.note).toBeNull();
    expect(stand.tall).toBeLessThan(standInFront(screen, 'rest').tall);
    for (const free of [...buttons, screen.cards!, screen.stool!]) expect(meet(body(stand), free)).toBe(false);
  });
});

describe('on the desktop', () => {
  it('he leaves the place right of the own stool to its last action and WIN, also when the console is gone', () => {
    const { screen } = SCREENS.desktop!;
    const stool = screen.stool!;
    const callout: Box = { left: stool.right, right: stool.right + 100, top: stool.top, bottom: stool.bottom };
    expect(meet(body(standAtRest(screen)), callout)).toBe(false);
    const noConsole = { ...screen, dock: null };
    const won = standInFront(noConsole, 'joy');
    expect(meet(body(won), callout)).toBe(false);
    expect(paper(won.note!).right).toBeLessThanOrEqual(screen.width);
    expect(standAtRest(noConsole)).toEqual(standAtRest(screen));
  });
});

describe('his movements', () => {
  const clips = Object.keys(CLIPS) as ClipName[];

  it('come from sheets that exist', () => {
    for (const src of Object.values(SHEET_SRC)) expect(existsSync(`public${src}`)).toBe(true);
    for (const clip of clips) expect(CLIPS[clip].frames.length).toBeGreaterThan(1);
  });

  it('lead from every pose into every other one through the resting pose, and never show a picture that is not there', () => {
    for (const from of clips) {
      for (const to of clips) {
        const figure = createFigure();
        figure.set(from);
        figure.want(to);
        const seen: ClipName[] = [];
        let missing = 0; // counted here and expected once: an expect per picture takes seconds for all pairs
        for (let i = 0; i < 240; i++) {
          figure.step(1 / 60, 0.02);
          if (seen.at(-1) !== figure.clip) seen.push(figure.clip);
          if (figure.picture(false).picture?.length !== 6) missing += 1;
          if (figure.picture(true).picture?.length !== 6) missing += 1;
        }
        expect(missing, `${from} to ${to}`).toBe(0);
        expect(figure.clip, `${from} to ${to}`).toBe(to);
      }
    }
  });

  it('he turns before he walks', () => {
    const figure = createFigure();
    figure.want('walkL');
    figure.step(1 / 60);
    expect(figure.clip).toBe('turnL');
  });
});
