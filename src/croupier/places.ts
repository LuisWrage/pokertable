import type { Pose } from './figure';

/** Where the croupier stands and where his note lies, computed from what is on the screen right now. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface NotePlace {
  left: number;
  width: number;
  /** The edge that stays: a note above it grows upwards, one below it downwards. */
  edge: number;
  grows: 'up' | 'down';
  /** Where he stands, seen from the note: it comes from there. */
  from: 'left' | 'right' | 'below' | 'above';
}

export interface Stand {
  /** The point he stands on. */
  x: number;
  y: number;
  tall: number;
  /** Behind the own cards: they cover his lower edge. */
  behind: boolean;
  /** The pose he keeps, and a gesture before it. */
  pose: Pose;
  gesture?: { pose: Pose; seconds: number };
  note: NotePlace | null;
}

export interface Screen {
  layout: 'portrait' | 'landscape' | 'column' | 'desktop';
  width: number;
  height: number;
  /** Where the buttons are; null when the desktop console is not there. In a column layout its top is the first of them. */
  dock: Box | null;
  /** The own hole cards and the own stool. */
  cards: Box | null;
  stool: Box | null;
  /** Desktop: the choice which cards to show after a hand, right of the own stool. */
  menu?: Box | null;
  /** The word and the number of the pot. */
  pot?: Box | null;
}

export const midX = (b: Box): number => (b.left + b.right) / 2;
export const midY = (b: Box): number => (b.top + b.bottom) / 2;
const between = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, x));

/** From his middle to where his note may begin, in his own height. */
const REACH = 0.6;
const EDGE = 12;
/** A note is never narrower than this, and with three lines of text so tall (croupier.css). */
const NARROW = 230;
const TALLEST_NOTE = 149;
/** The lowest note: a title, one line of text and the line with the buttons. */
const LOWEST_NOTE = 100;
/** Air between things that must not touch. */
const AIR = 8;

/**
 * Desktop: so far up from the lower edge reaches the bar with the own buttons, with a hair of air. It is worked out and not
 * measured, because he keeps his place while the bar is away. In a narrow window its quick sizes take a line of their
 * own (.kyoto-action-dock, CONSOLE in utils/tableLayoutMode.ts).
 */
const barTop = (width: number): number => (width * 0.43 < 540 ? 182 : 138);
/** Before the own turn two switches stand in the last line of the bar (.kyoto-pre). */
const SWITCH_TOP = 82;
/** Desktop: the note lies over the bar, right of him while there is room. Left of him are the own cards. */
const roomSide = (screen: Screen, x: number, tall: number): 'left' | 'right' => (screen.width - EDGE - (x + tall * REACH + 4) >= NARROW ? 'right' : 'left');

/** On a small phone the paper beside him needs the width more than he does: three lines of text instead of four. */
function tallOn(screen: Screen): number {
  if (screen.layout === 'portrait') return screen.width < 380 ? 66 : screen.height < 700 ? 72 : 90;
  return screen.height < 520 ? 72 : 102;
}

/** Desktop: right of the own stool its last action lights up (calloutSide), about as wide as the stool, then the cards to show. He stands beyond them. */
const beyondStool = (stool: Box, menu: Box | null | undefined): number => Math.max(2 * stool.right - stool.left, (menu?.right ?? 0) + 10);

/** The floor he stands on at the front. */
function floorOf(screen: Screen): number {
  if (screen.layout === 'portrait') return (screen.dock?.top ?? screen.height - 22) - 6;
  if (screen.layout === 'desktop' && screen.stool) return screen.stool.bottom;
  return screen.height - 14;
}

function noteBeside(screen: Screen, x: number, y: number, tall: number, side: 'left' | 'right', most: number): NotePlace {
  const air = tall * REACH + 4;
  // Upright every pixel of the paper costs the table one: it stands on the floor beside him.
  const edge = screen.layout === 'desktop' ? Math.min(y - 5, screen.height - SWITCH_TOP) : screen.layout === 'portrait' ? y : y - 5;
  if (side === 'right') {
    const left = x + air;
    return { left, width: Math.min(most, screen.width - EDGE - left), edge, grows: 'up', from: 'left' };
  }
  const right = x - air;
  // The own cards stay free, as long as the text still has room.
  const free = screen.layout === 'portrait' ? EDGE : Math.max(EDGE, (screen.cards?.right ?? 0) + 10);
  const width = Math.min(most, Math.max(right - free, Math.min(NARROW, right - EDGE)));
  const left = right - width;
  // On the big table the own stool with its clock ring stands lower: the note ends above it.
  const overStool = screen.layout === 'desktop' && screen.stool && left < screen.stool.right + 6 ? screen.stool.top - 6 : edge;
  return { left, width, edge: Math.min(edge, overStool), grows: 'up', from: 'right' };
}

/**
 * In front of the action column. While the column is free beside him the note lies there, or reaches out of it where
 * it is too slim. Otherwise he holds it over his head or below his feet: beside him lie the own cards.
 */
function noteAtColumn(screen: Screen, y: number, tall: number, inColumn: boolean): NotePlace {
  const over = Math.min(screen.dock?.top ?? 0, screen.height - 6) - 8;
  if (inColumn && screen.dock && over > y - tall - 20) {
    const left = screen.dock.left + 6;
    const room = screen.width - EDGE - left;
    if (room >= NARROW) return { left, width: Math.min(300, room), edge: over, grows: 'up', from: 'left' };
    return { left: screen.width - EDGE - NARROW, width: NARROW, edge: Math.min(over, y - tall - 6), grows: 'up', from: 'below' };
  }
  const right = (screen.dock?.left ?? screen.width) - 8;
  const width = between(right - (screen.cards?.right ?? 0) - 8, NARROW - 25, screen.height < 520 ? 232 : 290);
  const below = y + 10 + TALLEST_NOTE < screen.height;
  return { left: right - width, width, edge: below ? y + 10 : y - tall - 8, grows: below ? 'down' : 'up', from: below ? 'above' : 'below' };
}

/** Beside the thing he explains, pointing at it. */
export function standAtButton(screen: Screen, button: Box): Stand {
  const tall = tallOn(screen);
  if (screen.layout === 'portrait') {
    const y = floorOf(screen);
    const middle = midX(button) / screen.width;
    const fromLeft = middle < 0.6;
    const x = fromLeft ? Math.max(tall * 0.5 + 8, button.left + Math.min(button.right - button.left, 120) * (middle < 0.4 ? 0.3 : -0.5)) : Math.min(screen.width - tall * 0.5 - 8, button.right - Math.min(button.right - button.left, 120) * 0.3);
    return { x, y, tall, behind: false, pose: fromLeft ? 'right' : 'left', note: noteBeside(screen, x, y, tall, fromLeft ? 'right' : 'left', 289) };
  }
  if (screen.layout === 'desktop') {
    const y = (screen.dock?.top ?? button.top) - 2;
    // Fold begins right below the own stool: he stays beside the clock around it.
    const x = Math.max(button.left - 6, (screen.stool?.right ?? 0) + tall * 0.6);
    return { x, y, tall, behind: false, pose: 'right', note: noteBeside(screen, x, y, tall, roomSide(screen, x, tall), 304) };
  }
  // the buttons stand in a column on the right edge: he stands on its left
  const y = between(button.bottom + 6, tall + 8, screen.height - 10);
  const x = (screen.dock?.left ?? button.left) - tall * 0.68;
  return { x, y, tall, behind: false, pose: 'right', note: noteAtColumn(screen, y, tall, false) };
}

/** Behind the own cards, looking over them. Null when they are not there or the note would not fit above him. */
export function standBehindCards(screen: Screen, pose: Pose): Stand | null {
  const { cards } = screen;
  if (!cards || screen.layout === 'landscape') return null;
  const tall = tallOn(screen);
  const x = midX(cards);
  const y = cards.top + tall * 0.17;
  if (screen.layout === 'portrait') {
    const width = Math.min(264, screen.width - 2 * EDGE);
    return { x, y, tall, behind: true, pose, note: { left: between(x - width / 2, EDGE, screen.width - EDGE - width), width, edge: y - tall - 10, grows: 'up', from: 'below' } };
  }
  const note = noteBeside(screen, x, cards.top - 7, tall, 'right', 320);
  // The pot is read whole or not at all: the note ends above it.
  const { pot } = screen;
  const overPot = pot && pot.left < note.left + note.width && pot.right > note.left && pot.top < note.edge;
  return { x, y, tall, behind: true, pose, note: overPot ? { ...note, edge: pot.top - AIR } : note };
}

/** Upright phone: how far the table makes way (px above the buttons), so that the own stool, below which the stage has air of its own, ends above a note this high. 0: not measured yet. */
export const roomForNote = (screen: Screen, note: NotePlace, high: number): number => Math.ceil((screen.dock?.top ?? screen.height) - note.edge + Math.max(high, LOWEST_NOTE));

/** At the front, talking to the player. */
export function standInFront(screen: Screen, pose: Pose): Stand {
  const tall = tallOn(screen);
  const y = floorOf(screen);
  if (screen.layout === 'desktop' && screen.dock) {
    const top = screen.dock.top - 2;
    const x = screen.dock.left + tall * 0.75;
    return { x, y: top, tall, behind: false, pose, note: noteBeside(screen, x, top, tall, roomSide(screen, x, tall), 324) };
  }
  if (screen.layout === 'desktop' && screen.stool) {
    const x = beyondStool(screen.stool, screen.menu) + tall * 0.52;
    return { x, y, tall, behind: false, pose, note: noteBeside(screen, x, y, tall, 'right', 324) };
  }
  const right = screen.layout === 'portrait' ? screen.width : screen.dock?.left ?? screen.width;
  const x = right - tall * 0.62;
  return { x, y, tall, behind: false, pose, note: screen.layout === 'portrait' ? noteBeside(screen, x, y, tall, 'left', 289) : noteAtColumn(screen, y, tall, true) };
}

/** Upright phone: the own shown cards, raised and framed when they win, reach so far above the own stool, in stools (portraitGeometry, cards.css). */
const CARDS_OVER_STOOL = 2.75;

/**
 * For a question that stays open while the table plays on. The place depends on nothing that comes and goes with a
 * hand (cards, console, the choice which cards to show), and leaves all of it free.
 */
export function standWithQuestion(screen: Screen, pose: Pose): Stand {
  const { stool, layout } = screen;
  const tall = tallOn(screen);
  const stand = standInFront({ ...screen, cards: null, dock: layout === 'desktop' ? null : screen.dock }, pose);
  if (layout === 'landscape' || layout === 'column') return { ...stand, note: noteAtColumn({ ...screen, cards: null }, stand.y, tall, false) };
  if (!stool || !stand.note) return stand;
  if (layout === 'portrait') return { ...stand, note: { ...stand.note, edge: stool.top - (stool.bottom - stool.top) * CARDS_OVER_STOOL, from: 'below' } };
  const left = beyondStool(stool, null);
  return { ...stand, note: { left, width: Math.min(320, screen.width - EDGE - left), edge: stool.top - 28, grows: 'up', from: 'below' } };
}

/** Small beside the own seat, waiting to be asked. */
export function standAtRest(screen: Screen): Stand {
  const tall = (screen.layout === 'portrait' ? (screen.height < 700 || screen.width < 380 ? 80 : 90) : tallOn(screen)) * 0.62;
  const y = screen.layout === 'desktop' ? Math.min(floorOf(screen), screen.height - barTop(screen.width)) : floorOf(screen) - (screen.layout === 'portrait' ? 6 : 0);
  if (screen.layout === 'desktop' && screen.stool) return { x: beyondStool(screen.stool, screen.menu) + tall * 0.52, y, tall, behind: false, pose: 'rest', note: null };
  const right = screen.layout === 'portrait' ? screen.width : screen.dock?.left ?? screen.width;
  return { x: right - tall * 0.68, y, tall, behind: false, pose: 'rest', note: null };
}
