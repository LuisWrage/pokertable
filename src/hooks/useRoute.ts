import { useCallback, useEffect, useState } from 'react';
import { EVENING_ID } from '../../shared/evening/types';
import { HAND_ID } from '../../shared/replay/sharedHand';
import { splitInviteCode } from '../../shared/utils/tableCodes';

export type Route = { name: 'lobby' } | { name: 'room'; roomCode: string; inviteKey?: string } | { name: 'hand'; id: string } | { name: 'daily' } | { name: 'evening'; id: string };

/** The hand of the day. */
export const DAILY_PATH = '/heute';

const ROOM_RE = /^\/room\/([A-Za-z0-9-]+)\/?$/;
const EVENING_RE = /^\/abend\/([A-Za-z0-9]+)\/?$/;
const HAND_RE = /^\/hand\/([A-Za-z0-9]+)\/?$/;

export function parseRoute(pathname: string): Route {
  const m = ROOM_RE.exec(pathname);
  if (m && m[1]) return { name: 'room', ...splitInviteCode(m[1].toUpperCase()) };
  if (pathname.replace(/\/$/, '') === DAILY_PATH) return { name: 'daily' };
  const evening = EVENING_RE.exec(pathname)?.[1].toUpperCase();
  if (evening && EVENING_ID.test(evening)) return { name: 'evening', id: evening };
  const hand = HAND_RE.exec(pathname)?.[1].toUpperCase();
  if (hand && HAND_ID.test(hand)) return { name: 'hand', id: hand };
  return { name: 'lobby' };
}

/** `replace`: the page left is not a place to come back to with the browser's back button. */
export type Navigate = (path: string, options?: { replace?: boolean }) => void;

/** Minimal History-API router for `/`, `/room/:id`, `/hand/:id`, `/abend/:id` and `/heute` (no router dependency). */
export function useRoute(): { route: Route; navigate: Navigate } {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.pathname));

  useEffect(() => {
    const onPop = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback<Navigate>((path, { replace = false } = {}) => {
    if (replace) window.history.replaceState({}, '', path);
    else window.history.pushState({}, '', path);
    setRoute(parseRoute(path));
  }, []);

  return { route, navigate };
}

export function roomUrl(roomCode: string): string {
  return `${window.location.origin}/room/${roomCode}`;
}

export const eveningPath = (id: string): string => `/abend/${id}`;

export function handUrl(id: string): string {
  return `${window.location.origin}/hand/${id}`;
}
