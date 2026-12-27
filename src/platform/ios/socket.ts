import { TICKET_PARAM } from '../../../shared/app/contract';
import { askServer } from '../../utils/ownServer';
import { sessionToken } from './session';

/**
 * A socket carries no header, so a signed-in player brings a ticket, a new one for every connection. Rejects when there is
 * none to be had right now: the socket then tries again instead of coming to the table as a stranger.
 */
export async function introduction(): Promise<Record<string, string>> {
  if (!(await sessionToken())) return {};
  const answer = await askServer('/api/account/app/ticket', { method: 'POST', body: {} });
  if (answer.kind === 'ok') return { [TICKET_PARAM]: (answer.body as { ticket: string }).ticket };
  // The session has ended, or this server has no accounts: a guest, like a browser whose cookie ran out.
  if (answer.kind === 'off' || (answer.kind === 'refused' && answer.status === 401)) return {};
  throw new Error('no ticket');
}

/** iOS puts the app to sleep and ends its connections without telling the page. */
export const asksForLife: boolean = true;
