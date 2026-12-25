import { useCallback, useEffect, useState } from 'react';
import { splitInviteCode } from '../../shared/utils/tableCodes';

export type Route = { name: 'lobby' } | { name: 'room'; roomCode: string; inviteKey?: string };

const ROOM_RE = /^\/room\/([A-Za-z0-9-]+)\/?$/;

export function parseRoute(pathname: string): Route {
  const m = ROOM_RE.exec(pathname);
  if (m && m[1]) return { name: 'room', ...splitInviteCode(m[1].toUpperCase()) };
  return { name: 'lobby' };
}

/** `replace`: the page left is not a place to come back to with the browser's back button. */
export type Navigate = (path: string, options?: { replace?: boolean }) => void;

/** Minimal History-API router for `/` and `/room/:id` (no router dependency). */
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
