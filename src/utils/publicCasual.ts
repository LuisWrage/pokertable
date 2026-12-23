import { askServer } from './ownServer';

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

/** Watching consumes no chair. The room serializes actual joins against current occupancy. */
export async function watchCasual(exclude?: string, signal?: AbortSignal): Promise<string> {
  const answer = await askServer('/api/match/watch', { method: 'POST', body: { exclude }, signal });
  if (answer.kind === 'limited') throw Error('Bitte warte kurz vor dem nächsten Wechsel.');
  if (answer.kind !== 'ok') throw Error('Gerade ist kein Tisch verfügbar.');
  const { roomCode } = answer.body as { roomCode?: unknown };
  if (typeof roomCode !== 'string' || !isListableCode(roomCode) || roomCode === exclude) throw Error('Kein weiterer Tisch verfügbar.');
  return roomCode;
}
