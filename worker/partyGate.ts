import { parseCompetitiveRoomCode } from '../party/roomConfig';

/** Room codes as the client writes them (src/hooks/useRoute.ts). Anything else never becomes a room. */
const ROOM_CODE = /^[A-Z0-9-]{4,24}$/;

/** Headers partyserver uses between the worker and a room; from outside they are forgeries. */
const INTERNAL_HEADERS = ['x-partykit-props', 'x-partykit-room'];

const refuse = (error: string, status: number) =>
  new Response(JSON.stringify({ error }), {
    status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  });

/**
 * Everything that reaches a room from the internet passes here first (routePartykitRequest hooks):
 * only tables, only well-formed codes, only from our own pages, and with a connection id the worker chose. A client
 * that picked its own id (`_pk`) could take over the id of an open connection.
 */
export function gateParty(request: Request, lobby: { className: string; name: string }): Request | Response {
  if (lobby.className !== 'Main' || !ROOM_CODE.test(lobby.name)) return refuse('NOT_FOUND', 404);
  const url = new URL(request.url);
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) return refuse('FOREIGN_ORIGIN', 403);

  const socket = request.headers.get('Upgrade')?.toLowerCase() === 'websocket';
  // Competitive tables are configured by their code alone; there is nothing to read or set over HTTP.
  if (!socket && parseCompetitiveRoomCode(lobby.name)) return refuse('NOT_FOUND', 404);
  if (socket) url.searchParams.set('_pk', crypto.randomUUID());
  const clean = new Request(url, request);
  for (const name of INTERNAL_HEADERS) clean.headers.delete(name);
  return clean;
}
