import { canVibrate, touch, type Strength } from '#platform/phone';
import { useSyncExternalStore } from 'react';
import { deviceStore } from './browserStorage';

/** One touch of a feel: how strong, and how many ms after the first one. */
type Beat = readonly [strength: Strength, at: number];

/**
 * What the hand feels, from barely there to strong. One touch answers a tap, two say that something happened by
 * itself or that it counts. All of it is about the player: what the others do is only seen and heard.
 */
const FEELS = {
  /** The finger reached the next thing in a row, the next step of the slider, a switch. */
  step: [['tick', 0]],
  /** The two own cards arrive. */
  deal: [['light', 0], ['light', 130]],
  /** Two knuckles on the table. */
  check: [['light', 0], ['light', 95]],
  fold: [['light', 0]],
  call: [['firm', 0]],
  raise: [['firm', 0], ['light', 80]],
  allin: [['strong', 0], ['strong', 120]],
  /** It is the player's turn. */
  turn: [['firm', 0], ['firm', 140]],
  /** The last seconds of the own clock. */
  hurry: [['light', 0]],
  /** The own cards are pulled far enough: letting go folds. */
  armed: [['firm', 0]],
  win: [['firm', 0], ['strong', 150]],
  /** Something thrown lands on the own stool. */
  hit: [['strong', 0]],
} as const satisfies Record<string, readonly Beat[]>;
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

let rest: number[] = [];
/** A new feel ends the one before, so two of them never blur into a rattle. */
export function feel(name: Feel): void {
  if (!canVibrate || !isOn()) return;
  rest.forEach((t) => window.clearTimeout(t));
  rest = [];
  for (const [strength, at] of FEELS[name]) {
    if (at === 0) touch(strength);
    else rest.push(window.setTimeout(() => touch(strength), at));
  }
}
