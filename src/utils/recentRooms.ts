import { deviceStore, readObject } from './browserStorage';

/**
 * "Zuletzt gespielt" beside "Mit Code beitreten". Purely local (localStorage), no server state. Newest first, each
 * code once. Only tables players made: a public round or a Competitive table is found through its own button.
 */
export interface RecentRoom {
  code: string;
  /** Short display label, e.g. "5 / 10 · 6 Plätze". */
  label: string;
  at: number;
}

const KEY = 'pokerclub:recent-rooms';
const MAX_STORED = 6;

const isPlayersTable = (code: string) => code.startsWith('CLUB-');

function isRecentRoom(v: unknown): v is RecentRoom {
  if (!v || typeof v !== 'object') return false;
  const r = v as Record<string, unknown>;
  return typeof r.code === 'string' && typeof r.label === 'string' && typeof r.at === 'number';
}

export function readRecentRooms(limit = 2): RecentRoom[] {
  const stored = readObject<RecentRoom[]>(deviceStore, KEY, Array.isArray) ?? [];
  return stored.filter(isRecentRoom).filter((r) => isPlayersTable(r.code)).slice(0, limit);
}

/** How many seats a table had when this device last saw it, so its stools stand right before it answers. */
export function rememberedSeats(roomCode: string): number | null {
  const label = readRecentRooms(MAX_STORED).find((r) => r.code.startsWith(roomCode))?.label;
  const seats = Number(/(\d) Plätze$/.exec(label ?? '')?.[1]);
  return seats >= 2 ? seats : null;
}

export function recordRecentRoom(code: string, label?: string): void {
  if (!isPlayersTable(code)) return;
  const all = readRecentRooms(MAX_STORED);
  const prev = all.find((r) => r.code === code);
  const next: RecentRoom = { code, label: label ?? prev?.label ?? 'Tisch', at: Date.now() };
  deviceStore.setItem(KEY, JSON.stringify([next, ...all.filter((r) => r.code !== code)].slice(0, MAX_STORED)));
}

/** Pulls a CLUB-XXXXX code out of pasted invite text or URLs ("Komm an meinen Tisch: https://…/room/CLUB-8K4P9"). */
export function smartExtractRoomCode(input: string): string | null {
  const fromUrl = /\/room\/([A-Za-z0-9-]{4,24})/.exec(input);
  if (fromUrl?.[1]) return fromUrl[1].toUpperCase();
  const club = /\bCLUB-[A-Z0-9]{4,8}(?:-[A-Z0-9]{6})?\b/i.exec(input);
  return club ? club[0].toUpperCase() : null;
}
