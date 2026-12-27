import { askServer } from '../utils/ownServer';
import { isListableCode } from '../../shared/utils/tableCodes';

/** Watching consumes no chair. The room serializes actual joins against current occupancy. */
export async function watchCasual(exclude?: string, signal?: AbortSignal): Promise<string> {
  const answer = await askServer('/api/match/watch', { method: 'POST', body: { exclude }, signal });
  if (answer.kind === 'limited') throw Error('Das waren viele Wechsel auf einmal. Warte einen Moment.');
  if (answer.kind !== 'ok') throw Error('Wir finden gerade keinen Tisch.');
  const { roomCode } = answer.body as { roomCode?: unknown };
  if (typeof roomCode !== 'string' || !isListableCode(roomCode) || roomCode === exclude) throw Error('Gerade gibt es keinen anderen Tisch.');
  return roomCode;
}
