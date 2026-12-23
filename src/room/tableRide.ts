/**
 * The ride to the next table. One camera glides sideways through the club: the table just left moves out, others pass,
 * the new one rolls in. The way is cut into steps of one window width, and in every step one table leaves while the
 * next arrives. The ride lasts exactly until the new table has answered, then the running step ends and it brakes.
 * This file holds the state and the timing; components/hud/TableRide.tsx moves the pictures.
 */
import { useEffect, useLayoutEffect, useSyncExternalStore } from 'react';
import { prefersReducedMotion } from '../hooks/useReducedMotion';
import type { PublicTableState } from '../types/protocol';

/** Full speed: one table passes in this time. */
export const STEP_MS = 340;
/** Setting off from a standstill covers one step in twice the time, then the camera has exactly full speed. */
export const SET_OFF_MS = 2 * STEP_MS;
/** t² as a curve. */
export const SET_OFF_EASE = 'cubic-bezier(0.3333, 0, 0.6667, 0.3333)';
/** --ease-glide. It starts 1 / 0.22 times as fast as its average, so this duration takes over full speed without a jolt. */
export const BRAKE_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
export const BRAKE_MS = Math.round(STEP_MS / 0.22);
/** From here on the new table is as good as still: its controls are there and can be used. */
export const LANDED_MS = Math.round(BRAKE_MS * 0.45);
/** The browser needs this long to take over a movement that is prepared now. */
const LEAD_MS = 40;
/** A table that has not answered by then: the ride ends in the empty room, where TableGate explains and leads back. */
const GIVE_UP_MS = 4000;

/** Steps at full speed before the brake, for a table that answers `sinceStart` ms after setting off. */
export function stepsBeforeBrake(sinceStart: number): number {
  return Math.max(0, Math.ceil((sinceStart + LEAD_MS - SET_OFF_MS) / STEP_MS));
}

export interface TableFacts {
  smallBlind: number;
  bigBlind: number;
  seated: number;
}

export interface Ride {
  id: number;
  to: string;
  /** Still picture of the room that was left. */
  leaving: HTMLElement;
  /** "Weniger Bewegung": the old room fades into the new one. */
  still: boolean;
  gaveUp: boolean;
  /** Set when the new room stands in the page. `facts` is null when it has only a message to show. */
  arrival: { facts: TableFacts | null } | null;
}

let ride: Ride | null = null;
let rides = 0;
const listeners = new Set<() => void>();
function set(next: Ride | null) {
  ride = next;
  for (const l of listeners) l();
}
function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
export const useRide = (): Ride | null => useSyncExternalStore(subscribe, () => ride, () => null);

export function startRide(to: string, leaving: HTMLElement): void {
  set({ id: ++rides, to, leaving, still: prefersReducedMotion(), gaveUp: false, arrival: null });
}

export function endRide(id: number): void {
  if (ride?.id === id) set(null);
}

/** For the room: true while the ride still hides that its table has not answered. `message`: it has something else to say. */
export function useRideArrival(roomCode: string, state: PublicTableState | null, message: boolean): boolean {
  const current = useRide();
  const waiting = current?.to === roomCode && !current.arrival ? current : null;
  const shows = !!state || message || !!waiting?.gaveUp;
  const id = waiting?.id;
  useLayoutEffect(() => {
    if (id === undefined || !shows || ride?.id !== id) return;
    const facts = state && {
      smallBlind: state.config.smallBlind,
      bigBlind: state.config.bigBlind,
      seated: state.seats.filter((s) => s !== null).length,
    };
    set({ ...ride, arrival: { facts } });
  }, [id, shows, state]);
  useEffect(() => {
    if (id === undefined) return;
    const timer = window.setTimeout(() => {
      if (ride?.id === id) set({ ...ride, gaveUp: true });
    }, GIVE_UP_MS);
    return () => window.clearTimeout(timer);
  }, [id]);
  return !!waiting && !shows;
}

/** The parts of a room that move with the camera: floor and table. Everything beside them is a control and only fades. */
export const RIDE_PANEL = '[data-ride-panel]';

/** Still picture of the room on the screen, with every light and card exactly where it is now. */
export function pictureOfRoom(): HTMLElement | null {
  const room = document.querySelector(RIDE_PANEL)?.parentElement;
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
