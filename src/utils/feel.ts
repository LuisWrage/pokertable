import { canVibrate, touch, type Haptic } from '#platform/phone';
import { useSyncExternalStore } from 'react';
import { deviceStore } from './browserStorage';

/**
 * What the hand feels: every moment has one of the five kinds of touch, and one touch only. All of it is about the
 * player: what the others do is only seen and heard.
 */
const FEELS = {
  /** The finger reached the next thing in a row, the next step of the slider, a switch. */
  step: 'select',
  /** Something lands where it belongs, or the end of a slider: a sticker sent, a card shown, the next table. */
  place: 'light',
  /** Something small was earned. */
  note: 'light',
  /** The two own cards arrive. */
  deal: 'light',
  check: 'light',
  fold: 'light',
  /** The own cards are pulled far enough: letting go folds. */
  armed: 'light',
  /** Not like this: too small a raise, a wrong code. */
  no: 'light',
  /** It worked and it counts: a seat, a table, more time. */
  done: 'medium',
  call: 'medium',
  raise: 'medium',
  allin: 'medium',
  /** It is the player's turn. */
  turn: 'medium',
  /** Something thrown lands on the own stool. */
  hit: 'medium',
  win: 'success',
  /** The own clock calls the player back while there is still time to decide. */
  late: 'warning',
  /** The last seconds of the own clock. */
  hurry: 'warning',
} as const satisfies Record<string, Haptic>;
export type Feel = keyof typeof FEELS;

const KEY = 'pokerclub:vibrate';
const listeners = new Set<() => void>();
const isOn = (): boolean => deviceStore.getItem(KEY) !== 'off';
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

/** The player's own switch, for everything that is felt. */
export const useFeelsOn = (): boolean => useSyncExternalStore(subscribe, isOn);
export function setFeelsOn(on: boolean): void {
  deviceStore.setItem(KEY, on ? 'on' : 'off');
  listeners.forEach((l) => l());
  feel('turn');
}

/** Steps closer together than this are one long rattle, and the same feel twice is one. */
const GAP_MS = 40;
/** After a quick swipe the hand has just felt `armed`: what letting go sends says nothing new. */
const ARMED_ANSWERS_MS = 150;
const AFTER_ARMED: ReadonlySet<Feel> = new Set(['fold', 'call', 'raise']);

let last: Feel | null = null;
let touchedAt = -Infinity;

export function feel(name: Feel): void {
  if (!canVibrate || !isOn()) return;
  const since = performance.now() - touchedAt;
  if (since < GAP_MS && (name === 'step' || name === last)) return;
  if (since < ARMED_ANSWERS_MS && last === 'armed' && AFTER_ARMED.has(name)) return;
  last = name;
  touchedAt = performance.now();
  touch(FEELS[name]);
}
