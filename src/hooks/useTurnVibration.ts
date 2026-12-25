import { useEffect, useSyncExternalStore } from 'react';
import { deviceStore } from '../utils/browserStorage';

/** One short, quiet buzz. */
const BUZZ_MS = 35;
const KEY = 'pokerclub:vibrate';
const listeners = new Set<() => void>();

/** A phone or tablet whose browser can vibrate (Android; iPhone browsers cannot). */
export const canVibrate = typeof navigator !== 'undefined' && 'vibrate' in navigator && matchMedia('(pointer: coarse)').matches;

const isOn = (): boolean => deviceStore.getItem(KEY) !== 'off';
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export function setTurnVibration(on: boolean): void {
  deviceStore.setItem(KEY, on ? 'on' : 'off');
  listeners.forEach((l) => l());
}

/** Buzzes once for every turn of the player. `turn` names the turn, null: somebody else is on. Returns the switch. */
export function useTurnVibration(turn: string | null): boolean {
  const on = useSyncExternalStore(subscribe, isOn);
  useEffect(() => {
    if (turn && canVibrate && isOn()) navigator.vibrate(BUZZ_MS);
  }, [turn]);
  return on;
}
