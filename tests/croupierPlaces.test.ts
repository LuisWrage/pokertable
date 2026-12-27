import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FIGURE_SRC, POSTURES, createFigure, type Pose } from '../src/croupier/figure';
import data from '../src/croupier/figure.json';
import { CARD_RATIO, HERO_CARD_W, HERO_SHOW, SEAT_D, minStageH, portraitGeometry } from '../src/config/mobileSeatAnchors';
import { roomForNote, standAtButton, standAtRest, standBehindCards, standInFront, standWithQuestion, type Box, type NotePlace, type Screen, type Stand } from '../src/croupier/places';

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
  'narrow desktop, the bar in two lines': {
    screen: { layout: 'desktop', width: 1100, height: 800, dock: box(605, 620, 473, 160), cards: box(383, 477, 157, 107), stool: box(509, 588, 81, 81) },
    buttons: [box(605, 722, 152, 58), box(765, 722, 152, 58), box(926, 722, 152, 58)],
  },
  'desktop 1280 x 720': {
    screen: { layout: 'desktop', width: 1280, height: 720, dock: box(708, 586, 550, 114), cards: box(479, 456, 150, 102), stool: box(593, 575, 95, 95) },
    buttons: [box(708, 642, 178, 58), box(894, 642, 178, 58), box(1080, 642, 178, 58)],
  },
  'desktop 1366 x 768': {
    screen: { layout: 'desktop', width: 1366, height: 768, dock: box(757, 634, 587, 114), cards: box(512, 486, 160, 108), stool: box(632, 614, 101, 101) },
    buttons: [box(757, 690, 190, 58), box(955, 690, 190, 58), box(1154, 690, 190, 58)],
  },
  desktop: {
    screen: { layout: 'desktop', width: 1440, height: 900, dock: box(799, 766, 619, 114), cards: box(539, 557, 169, 114), stool: box(667, 692, 107, 107) },
    buttons: [box(799, 822, 201, 58), box(1008, 822, 201, 58), box(1217, 822, 201, 58)],
  },
  'desktop 1920 x 1080': {
    screen: { layout: 'desktop', width: 1920, height: 1080, dock: box(1218, 946, 680, 114), cards: box(719, 683, 225, 152), stool: box(889, 863, 142, 142) },
    buttons: [box(1218, 1002, 221, 58), box(1447, 1002, 221, 58), box(1677, 1002, 221, 58)],
  },
};
const DESKTOPS = Object.values(SCREENS).filter(({ screen }) => screen.layout === 'desktop');
/** Two lines of text and the line with the buttons. */
const HIGH = 128;
const paper = (n: NotePlace): Box => box(n.left, n.grows === 'up' ? n.edge - HIGH : n.edge, n.width, HIGH);
const meet = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const body = (s: Stand): Box => box(s.x - s.tall * 0.5, s.y - s.tall, s.tall, s.tall);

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

  it('a question lies in the same place with and without cards, and off all that comes with a hand', () => {
    const stand = standWithQuestion(screen, 'rest');
    const { left, width, edge, grows } = stand.note!;
    const note = box(left, grows === 'up' ? edge - 253 : edge, width, 253);
    expect(inWindow(note)).toBe(true);
    for (const free of [...buttons, screen.cards!, screen.stool!, body(stand)]) expect(meet(note, free)).toBe(false);
    expect(standWithQuestion({ ...screen, cards: null }, 'rest')).toEqual(stand);
    if (screen.layout === 'desktop') {
      const between = { ...screen, cards: null, dock: null, menu: box(screen.stool!.right + 60, screen.stool!.top - 20, 250, 90) };
      expect(standWithQuestion(between, 'rest').note).toEqual(stand.note);
      expect(meet(note, between.menu)).toBe(false);
    }
  });

  it('the pot is read whole or not at all while he looks over the own cards', () => {
    const cards = screen.cards!;
    const pot = box(cards.right - 20, cards.top - 30, 90, 26);
    const note = standBehindCards({ ...screen, pot }, 'rest')?.note;
    if (note && screen.layout !== 'portrait') expect(meet(paper(note), pot)).toBe(false);
  });

  it('he waits small beside the own seat, off the buttons, the cards and the stool', () => {
    const stand = standAtRest(screen);
    expect(stand.note).toBeNull();
    expect(stand.tall).toBeLessThan(standInFront(screen, 'rest').tall);
    for (const free of [...buttons, screen.cards!, screen.stool!]) expect(meet(body(stand), free)).toBe(false);
  });
});

describe('on the upright phone', () => {
  it.each(['phone upright', 'small phone'])('the table makes exactly the room his note needs above the buttons (%s)', (name) => {
    const { screen } = SCREENS[name];
    const { note } = standInFront(screen, 'rest');
    for (const high of [107, 128, 149]) expect(screen.dock!.top - roomForNote(screen, note!, high)).toBe(note!.edge - high);
    expect(roomForNote(screen, note!, 0)).toBeLessThan(roomForNote(screen, note!, 107));
  });

  it.each([[360, 640, 6], [360, 740, 9], [393, 852, 6], [430, 932, 9], [768, 1024, 2]])('the question ends above the own winning cards, %i x %i with %i seats', (width, height, seats) => {
    for (const stageH of [minStageH(seats), minStageH(seats) + 20]) {
      const g = portraitGeometry(stageH, seats);
      const px = (cqw: number) => (cqw * width) / 100;
      const stool = box(px(50 - SEAT_D / 2), height - 100 - px(SEAT_D), px(SEAT_D), px(SEAT_D));
      const { note } = standWithQuestion({ layout: 'portrait', width, height, dock: box(0, height - 72, width, 72), cards: null, stool }, 'rest');
      // A shown card: turned a little, lifted by 8 % and framed when it wins.
      const tilt = (HERO_SHOW.tilt * Math.PI) / 180;
      const high = HERO_CARD_W * HERO_SHOW.scale * ((CARD_RATIO * Math.cos(tilt) + Math.sin(tilt)) / 2 + CARD_RATIO * 0.08) + 0.6;
      // It shrinks around a point 40 % of its height below its middle (.m-hero-card).
      const middle = g.heroShowLand.y + 0.4 * HERO_CARD_W * CARD_RATIO * (1 - HERO_SHOW.scale);
      const cardsTop = stool.top - px(g.hero.stool.y - SEAT_D / 2 - (middle - high));
      expect(note!.edge).toBeLessThan(cardsTop);
    }
  });
});

describe('on the desktop', () => {
  it.each(DESKTOPS)('on the own turn he and his note leave the whole bar with the buttons and the own stool free, at $screen.width x $screen.height', ({ screen, buttons }) => {
    for (const stand of [standAtRest(screen), standInFront(screen, 'ask'), ...buttons.map((b) => standAtButton(screen, b))]) {
      for (const free of [screen.dock!, screen.stool!]) {
        expect(meet(body(stand), free)).toBe(false);
        if (stand.note) expect(meet(paper(stand.note), free)).toBe(false);
      }
    }
    expect(standAtRest({ ...screen, dock: null })).toEqual(standAtRest(screen));
  });

  it.each(DESKTOPS)('while others play he leaves the two switches for the next turn free, at $screen.width x $screen.height', ({ screen, buttons }) => {
    const [, second, third] = buttons;
    const waiting = { ...screen, dock: null };
    for (const stand of [standAtRest(waiting), standInFront(waiting, 'rest'), standWithQuestion(waiting, 'rest')]) {
      for (const free of [second, third]) {
        expect(meet(body(stand), free)).toBe(false);
        if (stand.note) expect(meet(paper(stand.note), free)).toBe(false);
      }
    }
  });

  it('he leaves the place right of the own stool to its last action and WIN, also when the console is gone', () => {
    const { screen } = SCREENS.desktop;
    const stool = screen.stool!;
    const callout: Box = { left: stool.right, right: stool.right + 100, top: stool.top, bottom: stool.bottom };
    expect(meet(body(standAtRest(screen)), callout)).toBe(false);
    const noConsole = { ...screen, dock: null };
    const won = standInFront(noConsole, 'joy');
    expect(meet(body(won), callout)).toBe(false);
    expect(paper(won.note!).right).toBeLessThanOrEqual(screen.width);
    expect(standAtRest(noConsole)).toEqual(standAtRest(screen));
  });

  it('he makes room for the choice which cards to show', () => {
    const { screen } = SCREENS.desktop;
    const menu = box(screen.stool!.right + 60, screen.stool!.top - 20, 250, 90);
    const choosing = { ...screen, dock: null, menu };
    expect(meet(body(standAtRest(choosing)), menu)).toBe(false);
    expect(meet(body(standInFront(choosing, 'joy')), menu)).toBe(false);
  });
});

describe('his movements', () => {
  const poses = Object.keys(POSTURES) as Pose[];
  const FRAME = 1 / 60;
  /** Lets the time run and gives back how far he leaned and how high he was on every picture. */
  const watch = (figure: ReturnType<typeof createFigure>, from: number, seconds: number, way = 0) => {
    const seen: { lean: number; up: number }[] = [];
    for (let t = from; t < from + seconds; t += FRAME) {
      figure.step(t, FRAME, way, false, false);
      seen.push({ lean: figure.lean, up: figure.up });
    }
    return seen;
  };

  it('come from one sheet of pictures, and every step of the rim and of the turn is in it', () => {
    expect(existsSync(`public${FIGURE_SRC}`)).toBe(true);
    expect(data.roll.length).toBeGreaterThan(12);
    expect(data.turn.length).toBeGreaterThan(4);
    for (const { face } of Object.values(POSTURES)) expect(data.faces).toHaveProperty(face);
  });

  it('lead from every pose into every other one without a jump, and end in that pose', () => {
    for (const from of poses) {
      for (const to of poses) {
        const figure = createFigure();
        figure.want(from);
        const before = watch(figure, 0, 0.6);
        figure.want(to);
        const after = watch(figure, 0.6, 6);
        const all = [...before, ...after];
        const steps = all.slice(1).map((now, i) => ({ lean: Math.abs(now.lean - all[i].lean), up: Math.abs(now.up - all[i].up) }));
        expect(Math.max(...steps.map((step) => step.lean)), `${from} to ${to}`).toBeLessThan(3);
        expect(Math.max(...steps.map((step) => step.up)), `${from} to ${to}`).toBeLessThan(0.08);
        expect(all.at(-1)!.up).toBe(0);
        const nudged = POSTURES[to].again ? 6.1 : 0.1;
        expect(Math.abs(all.at(-1)!.lean - POSTURES[to].lean)).toBeLessThan(nudged);
      }
    }
  });

  it('he sleeps while he only stands there, and wakes for the next nudge towards a button', () => {
    const figure = createFigure();
    watch(figure, 0, 1);
    expect(figure.still()).toBe(true);
    expect(figure.next()).toBe(Infinity);
    figure.want('right');
    watch(figure, 1, 0.6);
    expect(figure.next()).toBeGreaterThan(0);
    expect(figure.next()).toBeLessThan(0.2);
    watch(figure, 1.6, 0.4);
    expect(figure.still()).toBe(false);
  });

  it('he stays sorry as long as he says so, and then sleeps too', () => {
    const figure = createFigure();
    figure.want('oops');
    watch(figure, 0, 1);
    expect(figure.still()).toBe(false);
    watch(figure, 1, 2);
    expect(figure.still()).toBe(true);
    expect(figure.lean).toBeCloseTo(POSTURES.oops.lean, 1);
  });

  it('with less motion he takes a pose at once and does not move in it', () => {
    const figure = createFigure();
    figure.set('right');
    figure.step(0, FRAME, 0, false, true);
    figure.step(1, FRAME, 0, false, true);
    expect(figure.lean).toBe(POSTURES.right.lean);
    expect(figure.up).toBe(0);
  });
});
