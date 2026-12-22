import { useCallback, useEffect, useState } from 'react';

export type Route = { name: 'lobby' } | { name: 'room'; roomCode: string; inviteKey?: string };

const ROOM_RE = /^\/room\/([A-Za-z0-9-]+)\/?$/;

export function parseRoute(pathname: string): Route {
  const m = ROOM_RE.exec(pathname);
  if (m && m[1]) return { name: 'room', ...splitInviteCode(m[1].toUpperCase()) };
  return { name: 'lobby' };
}

/** Invite code of a public table: `CLUB-XXXXX-KKKKKK`. The last part is the key that gives invited guests priority. */
export function splitInviteCode(code: string): { roomCode: string; inviteKey?: string } {
  const m = /^(CLUB-[A-Z0-9]{5})-([A-Z0-9]{6})$/.exec(code);
  return m ? { roomCode: m[1]!, inviteKey: m[2]! } : { roomCode: code };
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

const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

function randomCode(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (const b of bytes) out += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return out;
}

export function generateRoomCode(): string {
  return `CLUB-${randomCode(5)}`;
}

export function generateInviteKey(): string {
  return randomCode(6);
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
