/**
 * Pure lobby state: the four top-level views of the fullscreen lobby and the one player name that Casual and
 * Competitive share. No React, no DOM: the storage is passed in, so the rules are testable.
 */
import type { CompetitiveProfile } from '../../competitive/profileStore';
import { NAME_KEY } from '../../room/roomSession';
import type { KeyValueStorage } from '../../utils/browserStorage';

/** `freunde` and `konto` (account) belong to the player: they open from the top line and are not part of the flat navigation. */
export type LobbyView = 'casual' | 'competitive' | 'challenges' | 'rangliste' | 'shop' | 'freunde' | 'konto';

/** One flat navigation, in display order. There is no second tab level below it. */
export const LOBBY_VIEWS: ReadonlyArray<{ id: LobbyView; label: string }> = [
  { id: 'casual', label: 'Casual' },
  { id: 'competitive', label: 'Competitive' },
  { id: 'challenges', label: 'Challenges' },
  { id: 'rangliste', label: 'Rangliste' },
  { id: 'shop', label: 'Atelier' },
];

export const LOBBY_VIEW_KEY = 'kyoto_lobby_mode';
export const MAX_PLAYER_NAME = 16;

function isLobbyView(v: unknown): v is LobbyView {
  return typeof v === 'string' && LOBBY_VIEWS.some((x) => x.id === v);
}

/** Views that put the table in the spotlight; the others dim the room behind an editorial sheet. */
export function isTableView(view: LobbyView): boolean {
  return view === 'casual' || view === 'competitive';
}

/* A phone held upright shows the navigation in two places: the two ways to play in the top line, and at the foot the
   pages that are read, beside "Spielen". */
export const PLAY_VIEWS = LOBBY_VIEWS.filter((v) => isTableView(v.id));
export const PAGE_VIEWS = LOBBY_VIEWS.filter((v) => !isTableView(v.id));

/**
 * View the lobby opens with: a pending session summary always returns to Competitive, otherwise the stored view.
 * Older builds stored only `casual` / `competitive` under the same key, which still parse.
 */
export function readLobbyView(storage: KeyValueStorage, hasSummary = false): LobbyView {
  if (hasSummary) return 'competitive';
  const raw = storage.getItem(LOBBY_VIEW_KEY);
  return isLobbyView(raw) ? raw : 'casual';
}

export function writeLobbyView(storage: KeyValueStorage, view: LobbyView): void {
  storage.setItem(LOBBY_VIEW_KEY, view);
}

function cleanPlayerName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_PLAYER_NAME);
}

export function readPlayerName(storage: KeyValueStorage, profile: Pick<CompetitiveProfile, 'displayName'>): string {
  return cleanPlayerName(storage.getItem(NAME_KEY) ?? '') || cleanPlayerName(profile.displayName);
}

/**
 * Saves an inline name edit for both modes at once: the casual join name (storage) and the competitive profile.
 * An empty edit is a cancel and keeps `previous`. Returns the name that is now valid.
 */
export function commitPlayerName(
  raw: string,
  previous: string,
  storage: KeyValueStorage,
  updateProfile: (fn: (p: CompetitiveProfile) => CompetitiveProfile) => unknown,
): string {
  const next = cleanPlayerName(raw);
  if (!next) return previous;
  storage.setItem(NAME_KEY, next);
  updateProfile((p) => (p.displayName === next ? p : { ...p, displayName: next }));
  return next;
}
