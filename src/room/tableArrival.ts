/**
 * From the lobby to a table: the floor stays, the table of the lobby becomes the table of the room, the menus fade over.
 * The room is drawn at once and can be used; above it lies a picture of the lobby that was left, which
 * components/hud/TableArrival.tsx moves. Only a way taken inside the page does this: a link that is opened, the swipe to
 * the next table and the browser's back button change the page as they always do.
 * This file holds the state and takes the picture.
 */
import { useSyncExternalStore } from 'react';
import { prefersReducedMotion } from '../hooks/useReducedMotion';
import type { Route } from '../hooks/useRoute';

/** The lobby's table taken apart for its way: all measures in px, as it was seen. */
export interface Flight {
  box: DOMRect;
  /** Turns, grows and travels as a whole. */
  turn: HTMLElement;
  /** The two round ends and the straight run between them. */
  left: HTMLElement;
  mid: HTMLElement;
  right: HTMLElement;
  shadow: HTMLElement;
  /** `x`: centre of the stool from the middle of the table. */
  stools: { el: HTMLElement; x: number }[];
}

export interface LeftLobby {
  picture: HTMLElement;
  /** What was scrolled, to be scrolled again once the picture is in the page. */
  scrolls: { el: HTMLElement; top: number }[];
  /** Missing: no table to take along (or "Weniger Bewegung"), the picture only fades. */
  flight: Flight | null;
}

interface Arrival {
  id: number;
  /** The room on the way to; null: back in the lobby. */
  to: string | null;
  /** The lobby that was left; null on the way back, where the lobby only fades in. */
  left: LeftLobby | null;
}

let arrival: Arrival | null = null;
let arrivals = 0;
const listeners = new Set<() => void>();
function set(next: Arrival | null) {
  arrival = next;
  for (const l of listeners) l();
}
function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
export const useArrival = (): Arrival | null => useSyncExternalStore(subscribe, () => arrival, () => null);

export function endArrival(id: number): void {
  if (arrival?.id === id) set(null);
}

/** Call before the page changes its route, while the place that is left is still drawn. */
export function changeRooms(from: Route, to: Route): void {
  if (from.name === 'lobby' && to.name === 'room') {
    const left = leaveLobby();
    set(left && { id: ++arrivals, to: to.roomCode, left });
  } else {
    set(from.name === 'room' && to.name === 'lobby' ? { id: ++arrivals, to: null, left: null } : null);
  }
}

function leaveLobby(): LeftLobby | null {
  const lobby = document.querySelector<HTMLElement>('.lc-lobby');
  if (!lobby) return null;
  const picture = lobby.cloneNode(true) as HTMLElement;
  const originals = [...lobby.querySelectorAll<HTMLElement>('*')];
  const copies = [...picture.querySelectorAll<HTMLElement>('*')];
  const scrolls = originals.flatMap((el, i) => (el.scrollTop > 0 ? [{ el: copies[i], top: el.scrollTop }] : []));
  // The picture is no lobby: the checks of the site do not find it by these, and no window of it silences the table.
  for (const el of [picture, ...copies]) {
    el.removeAttribute('data-qa');
    el.removeAttribute('aria-modal');
  }
  // Only a table that is seen can become the table of the room.
  const seen = !lobby.matches('.has-result') && !lobby.querySelector('.lc-stage:is(.is-dimmed, .is-cramped)');
  const flight = seen && !prefersReducedMotion() ? flightOf(lobby, picture) : null;
  return { picture, scrolls, flight };
}

function piece(className: string, left?: number, width?: number): HTMLElement {
  const el = document.createElement('span');
  el.className = className;
  if (left !== undefined) el.style.left = `${left}px`;
  if (width !== undefined) el.style.width = `${width}px`;
  return el;
}

/** Puts the table of the picture together from pieces; what lies on its cloth stays behind. */
function flightOf(lobby: HTMLElement, picture: HTMLElement): Flight | null {
  const table = lobby.querySelector<HTMLElement>('.lc-table');
  const image = table?.querySelector<HTMLImageElement>('.lc-table-img');
  const plane = lobby.querySelector<HTMLElement>('.lc-plane');
  const copy = picture.querySelector<HTMLElement>('.lc-table');
  if (!table || !image || !plane || !copy) return null;
  const box = table.getBoundingClientRect();
  const { width: w, height: h } = box;
  if (h <= 0 || w <= h) return null;
  const base = plane.getBoundingClientRect();

  const turn = document.createElement('div');
  turn.className = 'lc-table-flight';
  Object.assign(turn.style, { left: `${box.left - base.left}px`, top: `${box.top - base.top}px`, width: `${w}px`, height: `${h}px` });
  const slice = (x: number, width: number) => {
    const el = piece('lc-table-slice', x, width);
    Object.assign(el.style, { backgroundImage: `url("${image.currentSrc || image.src}")`, backgroundSize: `${w}px ${h}px`, backgroundPosition: `${-x}px 0px` });
    return el;
  };
  // The ends are half circles; each reaches 1px over the run, so that no hairline opens.
  const cap = h / 2;
  const shadow = piece('lc-table-shadow');
  const mid = slice(cap, w - h);
  const left = slice(0, cap + 1);
  const right = slice(w - cap - 1, cap + 1);
  const stools = [...table.querySelectorAll<HTMLImageElement>('.lc-stool:not(.is-away)')].map((stool) => {
    const x = (Number(stool.style.getPropertyValue('--x')) / 100) * w;
    const y = (Number(stool.style.getPropertyValue('--y')) / 100) * h;
    const el = document.createElement('img');
    el.className = 'lc-stool-flight';
    el.src = stool.src;
    el.alt = '';
    Object.assign(el.style, { left: `${x - w / 20}px`, top: `${y - w / 20}px`, width: `${w / 10}px` });
    return { el, x: x - w / 2 };
  });
  turn.append(shadow, mid, left, right, ...stools.map((s) => s.el));
  copy.before(turn);
  for (const el of copy.querySelectorAll('.lc-table-ground, .lc-table-img, .lc-stool')) el.remove();
  return { box, turn, left, mid, right, shadow, stools };
}
