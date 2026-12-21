/**
 * Pure lobby state: the four top-level views of the fullscreen lobby and the one player name that Casual and
 * Competitive share. No React, no DOM: the storage is passed in, so the rules are testable.
 */
import type { CompetitiveProfile, KeyValueStorage } from '../../competitive/profileStore';

/** `konto` (account) is opened from the name in the top line and is not part of the flat navigation. */
export type LobbyView = 'casual' | 'competitive' | 'rangliste' | 'shop' | 'konto';

/** One flat navigation, in display order. There is no second tab level below it. */
export const LOBBY_VIEWS: ReadonlyArray<{ id: LobbyView; label: string }> = [
  { id: 'casual', label: 'Casual' },
  { id: 'competitive', label: 'Competitive' },
  { id: 'rangliste', label: 'Rangliste' },
  { id: 'shop', label: 'Shop' },
];

export const LOBBY_VIEW_KEY = 'kyoto_lobby_mode';
/** Same key the join dialog and the room connection read (`NAME_KEY` in useRoomConnection). */
export const PLAYER_NAME_KEY = 'pokerclub:name';
export const MAX_PLAYER_NAME = 16;

export function isLobbyView(v: unknown): v is LobbyView {
  return typeof v === 'string' && LOBBY_VIEWS.some((x) => x.id === v);
}

/** Views that put the table in the spotlight; the others dim the room behind an editorial sheet. */
export function isTableView(view: LobbyView): boolean {
  return view === 'casual' || view === 'competitive';
}

/**
 * View the lobby opens with: a pending session summary always returns to Competitive, otherwise the stored view.
 * Older builds stored only `casual` / `competitive` under the same key, which still parse.
 */
export function readLobbyView(storage: KeyValueStorage | null, hasSummary = false): LobbyView {
  if (hasSummary) return 'competitive';
  try {
    const raw = storage?.getItem(LOBBY_VIEW_KEY);
    return isLobbyView(raw) ? raw : 'casual';
  } catch {
    return 'casual';
  }
}

export function writeLobbyView(storage: KeyValueStorage | null, view: LobbyView): void {
  try {
    storage?.setItem(LOBBY_VIEW_KEY, view);
  } catch {
    /* storage unavailable */
  }
}

export function cleanPlayerName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_PLAYER_NAME);
}

export function readPlayerName(storage: KeyValueStorage | null, profile: Pick<CompetitiveProfile, 'displayName'>): string {
  try {
    const stored = storage?.getItem(PLAYER_NAME_KEY);
    if (stored && cleanPlayerName(stored)) return cleanPlayerName(stored);
  } catch {
    /* storage unavailable */
  }
  return cleanPlayerName(profile.displayName);
}

/**
 * Saves an inline name edit for both modes at once: the casual join name (storage) and the competitive profile.
 * An empty edit is a cancel and keeps `previous`. Returns the name that is now valid.
 */
export function commitPlayerName(
  raw: string,
  previous: string,
  storage: KeyValueStorage | null,
  updateProfile: (fn: (p: CompetitiveProfile) => CompetitiveProfile) => unknown,
): string {
  const next = cleanPlayerName(raw);
  if (!next) return previous;
  try {
    storage?.setItem(PLAYER_NAME_KEY, next);
  } catch {
    /* storage unavailable */
  }
  updateProfile((p) => (p.displayName === next ? p : { ...p, displayName: next }));
  return next;
}
