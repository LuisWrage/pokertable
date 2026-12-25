/** Planned evenings as this browser asks the server for them (worker/evenings.ts). */
import type { PlannedEvening } from '../../shared/evening/types';
import { knownVisitor, visitor } from '../replay/ownHands';
import { askServer, type ServerAnswer } from '../utils/ownServer';

const asked = () => {
  const guest = knownVisitor();
  return guest ? `?visitor=${guest}` : '';
};

export const askEvening = (id: string, signal?: AbortSignal): Promise<ServerAnswer> => askServer(`/api/evenings/${id}${asked()}`, { signal });

/** `signedIn`: a guest who never left anything here has no evening. */
export async function askNextEvening(signedIn: boolean, signal: AbortSignal): Promise<PlannedEvening | null> {
  if (!signedIn && !knownVisitor()) return null;
  const answer = await askServer(`/api/evenings${asked()}`, { signal });
  return answer.kind === 'ok' ? (answer.body as { next: PlannedEvening | null }).next : null;
}

type Plan = Pick<PlannedEvening, 'code' | 'startMs' | 'seats' | 'sb' | 'bb' | 'stack'> & { name: string };

export const planEvening = (plan: Plan): Promise<ServerAnswer> => askServer('/api/evenings', { method: 'POST', body: { ...plan, visitor: visitor() } });
export const answerEvening = (id: string, coming: boolean, name: string): Promise<ServerAnswer> =>
  askServer(`/api/evenings/${id}/answer`, { method: 'POST', body: { coming, name, visitor: visitor() } });
export const moveEvening = (id: string, startMs: number): Promise<ServerAnswer> => askServer(`/api/evenings/${id}`, { method: 'PATCH', body: { startMs, visitor: visitor() } });
export const callOffEvening = (id: string): Promise<ServerAnswer> => askServer(`/api/evenings/${id}`, { method: 'DELETE', body: { visitor: visitor() } });
