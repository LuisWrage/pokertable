/** The code of a table says what kind of table it is. */
import { randomCode } from './randomCode';

/** The round in which a new player learns the game: a public round of their own, on no list (party/table/bots.ts). */
export function isIntroRound(code: string): boolean {
  return /^INTRO-[A-Z0-9]{8}$/.test(code);
}

/** The built-in public rounds: fixed rules, no host. */
export function isPublicCasual(code: string): boolean {
  return /^CASUAL-[A-Z0-9]{8}$/.test(code) || isIntroRound(code);
}

/** A table strangers can join: the built-in public rounds and tables a player created as public. */
export function isPublicTable(t: { roomCode: string; config: { visibility?: 'private' | 'public' } }): boolean {
  return isPublicCasual(t.roomCode) || t.config.visibility === 'public';
}

/** Codes the public directory may list. */
export function isListableCode(code: string): boolean {
  return (isPublicCasual(code) && !isIntroRound(code)) || /^CLUB-[A-Z0-9]{5}$/.test(code);
}

/** What friends may know about the table somebody sits at. An intro round is for one person alone. */
export function playsAt(code: string): 'open' | 'ranked' | null {
  if (/^COMP-/.test(code)) return 'ranked';
  return isListableCode(code) ? 'open' : null;
}

/** Invite code of a public table: `CLUB-XXXXX-KKKKKK`. The last part is the key that gives invited guests priority. */
export function splitInviteCode(code: string): { roomCode: string; inviteKey?: string } {
  const m = /^(CLUB-[A-Z0-9]{5})-([A-Z0-9]{6})$/.exec(code);
  return m ? { roomCode: m[1], inviteKey: m[2] } : { roomCode: code };
}

export function generateRoomCode(): string {
  return `CLUB-${randomCode(5)}`;
}

export function generateInviteKey(): string {
  return randomCode(6);
}

/** Accepts a full invite link or a bare code such as `club-8k4p9`. */
export function extractRoomCode(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const fromUrl = /\/room\/([A-Za-z0-9-]+)/.exec(trimmed);
  const raw = (fromUrl?.[1] ?? trimmed).toUpperCase();
  return /^[A-Z0-9-]{4,24}$/.test(raw) ? raw : null;
}
