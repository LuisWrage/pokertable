/**
 * The way to the next table, like the next video in Reels: the floor stands still, the table on the screen steps back,
 * is swiped up, the next one follows from below and comes closer. The table waits stepped back until the next one has
 * answered and is painted, so the swipe itself never waits for anything.
 * This file holds the state and the picture of the room that was left; components/hud/TableSwipe.tsx moves the tables.
 */
import { useEffect, useLayoutEffect, useSyncExternalStore } from 'react';
import { prefersReducedMotion } from '../hooks/useReducedMotion';
import type { PublicTableState } from '../../shared/types/protocol';

/** Size of a table that has stepped back. */
export const BACK_SCALE = 0.88;
export const BACK_MS = 260;
/** --ease-glide */
export const GLIDE = 'cubic-bezier(0.22, 1, 0.36, 1)';
/** A table that has not answered by then: the swipe ends in the empty room, where TableGate explains and leads back. */
const GIVE_UP_MS = 4000;

export interface Swipe {
  id: number;
  to: string;
  /** Still picture of the room that was left. */
  leaving: HTMLElement;
  /** "Weniger Bewegung": the old table fades into the new one. */
  still: boolean;
  gaveUp: boolean;
  /** The new room stands in the page, with its table or with a message. */
  arrived: boolean;
}

let swipe: Swipe | null = null;
let swipes = 0;
const listeners = new Set<() => void>();
function set(next: Swipe | null) {
  swipe = next;
  for (const l of listeners) l();
}
function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
export const useSwipe = (): Swipe | null => useSyncExternalStore(subscribe, () => swipe, () => null);

export function startSwipe(to: string, leaving: HTMLElement): void {
  set({ id: ++swipes, to, leaving, still: prefersReducedMotion(), gaveUp: false, arrived: false });
}

export function endSwipe(id: number): void {
  if (swipe?.id === id) set(null);
}

/** For the room: true while the swipe still hides that its table has not answered. `message`: it has something else to say. */
export function useSwipeArrival(roomCode: string, state: PublicTableState | null, message: boolean): boolean {
  const current = useSwipe();
  const waiting = current?.to === roomCode && !current.arrived ? current : null;
  const shows = !!state || message || !!waiting?.gaveUp;
  const id = waiting?.id;
  useLayoutEffect(() => {
    if (id === undefined || !shows || swipe?.id !== id) return;
    set({ ...swipe, arrived: true });
  }, [id, shows]);
  useEffect(() => {
    if (id === undefined) return;
    const timer = window.setTimeout(() => {
      if (swipe?.id === id) set({ ...swipe, gaveUp: true });
    }, GIVE_UP_MS);
    return () => window.clearTimeout(timer);
  }, [id]);
  return !!waiting && !shows;
}

const FLOOR = '[data-room-floor]';
const TABLE = '[data-room-table]';

/** The room on the screen: floor, table, and beside them the controls. `not`: skip a room inside this element. */
export function roomOnScreen(not?: Element): HTMLElement | null {
  const floor = [...document.querySelectorAll(FLOOR)].find((f) => !not?.contains(f));
  return floor?.parentElement ?? null;
}
export const tablesOf = (room: Element) => [...room.querySelectorAll(TABLE)];
export const controlsOf = (room: Element) => [...room.querySelectorAll(`:scope > :not(${FLOOR}, ${TABLE})`)];

/** The tap answers at once: the table steps back while the next one is looked for. Returns the way back, if there is none. */
export function stepBack(): () => void {
  const room = roomOnScreen(swipe?.leaving);
  if (!room || prefersReducedMotion()) return () => undefined;
  const steps = tablesOf(room).map((table) => table.animate([{}, { scale: BACK_SCALE }], { duration: BACK_MS, easing: GLIDE, fill: 'both' }));
  return () => {
    for (const step of steps) {
      step.reverse();
      step.onfinish = () => step.cancel();
    }
  };
}

/** Still picture of the room on the screen, with every light and card exactly where it is now. */
export function pictureOfRoom(): HTMLElement | null {
  const room = roomOnScreen(swipe?.leaving);
  if (!room) return null;
  const originals = [...room.querySelectorAll('*')];
  const running = room.getAnimations({ subtree: true });
  for (const animation of running) {
    if (animation instanceof CSSAnimation) continue;
    try {
      animation.commitStyles();
    } catch {
      /* its element is hidden: nothing to see */
    }
  }
  const picture = room.cloneNode(true) as HTMLElement;
  const copies = [...picture.querySelectorAll<HTMLElement>('*')];
  for (const el of copies) el.removeAttribute('data-qa');
  // A copied element would play its CSS animations from the start: the running ones stay at their moment, the others are over.
  for (const animation of running) {
    if (!(animation instanceof CSSAnimation) || !(animation.effect instanceof KeyframeEffect) || animation.effect.pseudoElement) continue;
    const copy = copies[originals.indexOf(animation.effect.target as Element)];
    if (copy) moments.set(copy, { ...moments.get(copy), [animation.animationName]: Number(animation.currentTime ?? 0) });
  }
  return picture;
}

const moments = new WeakMap<Element, Record<string, number>>();

/** Call once the picture is in the page. */
export function holdStill(picture: HTMLElement): void {
  for (const animation of picture.getAnimations({ subtree: true })) {
    if (!(animation instanceof CSSAnimation) || !(animation.effect instanceof KeyframeEffect)) continue;
    const target = animation.effect.target;
    const moment = target ? moments.get(target)?.[animation.animationName] : undefined;
    animation.pause();
    const end = Number(animation.effect.getComputedTiming().endTime);
    animation.currentTime = moment ?? (Number.isFinite(end) ? end : 0);
  }
}
