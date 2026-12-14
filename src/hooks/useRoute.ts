import { useCallback, useEffect, useState } from 'react';

export type Route = { name: 'lobby' } | { name: 'room'; roomCode: string };

const ROOM_RE = /^\/room\/([A-Za-z0-9-]+)\/?$/;

export function parseRoute(pathname: string): Route {
  const m = ROOM_RE.exec(pathname);
  if (m && m[1]) return { name: 'room', roomCode: m[1].toUpperCase() };
  return { name: 'lobby' };
}

/** Minimal History-API router for `/` and `/room/:id` (no router dependency). */
export function useRoute(): { route: Route; navigate: (path: string) => void } {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.pathname));

  useEffect(() => {
    const onPop = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((path: string) => {
    window.history.pushState({}, '', path);
    setRoute(parseRoute(path));
  }, []);

  return { route, navigate };
}

const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

export function generateRoomCode(): string {
  const bytes = new Uint8Array(5);
  crypto.getRandomValues(bytes);
  let out = 'CLUB-';
  for (const b of bytes) out += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return out;
}

export function roomUrl(roomCode: string): string {
  return `${window.location.origin}/room/${roomCode}`;
}

/** Accepts a full invite link or a bare code such as `club-8k4p9`. */
export function extractRoomCode(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const fromUrl = /\/room\/([A-Za-z0-9-]+)/.exec(trimmed);
  const raw = (fromUrl?.[1] ?? trimmed).toUpperCase();
  return /^[A-Z0-9-]{4,24}$/.test(raw) ? raw : null;
}
