import { ACCOUNT_HEADER, json } from '../party/http';
import { TICKET_PARAM } from '../shared/app/contract';
import { parseCompetitiveRoomCode, parseSetupFromQuery } from '../party/roomConfig';

/** Room codes as the client writes them (src/hooks/useRoute.ts). Anything else never becomes a room. */
export const ROOM_CODE = /^[A-Z0-9-]{4,24}$/;

/** Headers partyserver and the worker use between the worker and a room; from outside they are forgeries. */
const INTERNAL_HEADERS = ['x-partykit-props', 'x-partykit-room', ACCOUNT_HEADER];

/**
 * Everything that reaches a room from the internet passes here first (routePartykitRequest hooks):
 * only tables, only well-formed codes, only from our own pages, and with a connection id the worker chose. A client
 * that picked its own id (`_pk`) could take over the id of an open connection.
 */
export function gateParty(request: Request, lobby: { className: string; name: string }): Request | Response {
  if (lobby.className !== 'Main' || !ROOM_CODE.test(lobby.name)) return json({ error: 'NOT_FOUND' }, 404);
  const url = new URL(request.url);
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) return json({ error: 'FOREIGN_ORIGIN' }, 403);

  const socket = request.headers.get('Upgrade')?.toLowerCase() === 'websocket';
  // Competitive tables are configured by their code alone; there is nothing to read or set over HTTP.
  if (!socket && parseCompetitiveRoomCode(lobby.name)) return json({ error: 'NOT_FOUND' }, 404);
  url.searchParams.delete(TICKET_PARAM); // the door of the app took it out; from elsewhere it means nothing
  if (socket) url.searchParams.set('_pk', crypto.randomUUID());
  const clean = new Request(url, request);
  for (const name of INTERNAL_HEADERS) clean.headers.delete(name);
  return clean;
}

/** True for a request that gives a table rules of its own. The room keeps those for weeks, so they are counted. */
export function bringsRules(request: Request): boolean {
  return request.method === 'POST' || parseSetupFromQuery(Object.fromEntries(new URL(request.url).searchParams)) !== null;
}
