/**
 * "Zuletzt gespielt" for the lobby's "Mit Code beitreten". Purely local (localStorage), no server state.
 * Newest first, de-duplicated by room code. Only own tables: a public round or a Competitive table is found through its
 * own button, and its generated code (CASUAL-4F2EEE2A) says nothing to anybody.
 */
export interface RecentRoom {
  code: string;
  /** Short display label, e.g. "5 / 10 · 6 Plätze". */
  label: string;
  at: number;
}

const KEY = 'pokerclub:recent-rooms';
const MAX_STORED = 6;

const isOwnTable = (code: string) => code.startsWith('CLUB-');

function isRecentRoom(v: unknown): v is RecentRoom {
  if (!v || typeof v !== 'object') return false;
  const r = v as Record<string, unknown>;
  return typeof r.code === 'string' && typeof r.label === 'string' && typeof r.at === 'number';
}

export function readRecentRooms(limit = 2): RecentRoom[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isRecentRoom).filter((r) => isOwnTable(r.code)).slice(0, limit);
  } catch {
    return [];
  }
}

export function recordRecentRoom(code: string, label?: string): void {
  if (!isOwnTable(code)) return;
  try {
    const all = readRecentRooms(MAX_STORED);
    const prev = all.find((r) => r.code === code);
    const next: RecentRoom = { code, label: label ?? prev?.label ?? 'Eigener Tisch', at: Date.now() };
    const list = [next, ...all.filter((r) => r.code !== code)].slice(0, MAX_STORED);
    window.localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable */
  }
}

/** Pulls a CLUB-XXXXX code out of pasted invite text or URLs ("Komm an meinen Tisch: https://…/room/CLUB-8K4P9"). */
export function smartExtractRoomCode(input: string): string | null {
  const fromUrl = /\/room\/([A-Za-z0-9-]{4,24})/.exec(input);
  if (fromUrl?.[1]) return fromUrl[1].toUpperCase();
  const club = /\bCLUB-[A-Z0-9]{4,8}(?:-[A-Z0-9]{6})?\b/i.exec(input);
  return club ? club[0].toUpperCase() : null;
}
