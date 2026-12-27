/**
 * The one door for the iOS app. Its pages have an origin of their own, so without this the server refuses them like every
 * other strange site. Behind the door a request looks as if it came from this site: the checks of origin and session
 * further in stay what they are for the website.
 *
 * What the app may claim: no cookie gets through. A request is signed in by its bearer, which takes the place of the
 * session cookie, and a socket by a ticket only. A bearer without the origin of the app means nothing, nobody reads it.
 * The browser never gets leave to send cookies along (no Access-Control-Allow-Credentials).
 */
import { APP_ORIGIN, TICKET_PARAM } from '../shared/app/contract';
import { json } from '../party/http';
import type { AppleAppEnv } from './appleSignIn';
import { cookieName } from './sessions';

/** Where the door is. Everywhere else the app is a strange site. */
const OPEN = /^\/(api\/(match\/|account\/(?!oauth\/)|challenges$|chips\/refill$|hands\/|evenings(\/|$)|push\/app$|social\/|players\/profile$)|parties\/main\/)/;
/** A session token, and nothing that could become a second cookie. */
const BEARER = /^Bearer ([\w-]{1,64})$/;

export interface AppCall {
  request: Request;
  /** The ticket a socket brought along, valid or not. */
  ticket: string | null;
}

/** Null: not the app, or nothing for it. A Response: the answer to a preflight. */
export function throughDoor(request: Request): AppCall | Response | null {
  const url = new URL(request.url);
  if (request.headers.get('Origin') !== APP_ORIGIN || !OPEN.test(url.pathname)) return null;
  if (request.method === 'OPTIONS') {
    return forApp(new Response(null, { status: 204, headers: {
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '600',
    } }));
  }
  const socket = request.headers.get('Upgrade')?.toLowerCase() === 'websocket';
  const ticket = socket ? url.searchParams.get(TICKET_PARAM) : null;
  url.searchParams.delete(TICKET_PARAM);
  const token = socket ? null : BEARER.exec(request.headers.get('Authorization') ?? '')?.[1];
  const inside = new Request(url, request);
  inside.headers.set('Origin', url.origin);
  inside.headers.delete('Authorization');
  inside.headers.delete('Cookie');
  if (token) inside.headers.set('Cookie', `${cookieName(url.protocol === 'https:')}=${token}`);
  return { request: inside, ticket };
}

/** The answer as the pages of the app may read it. An opened socket needs no such leave. */
export function forApp(answer: Response): Response {
  if (answer.status === 101) return answer;
  const out = new Response(answer.body, answer);
  out.headers.set('Access-Control-Allow-Origin', APP_ORIGIN);
  out.headers.append('Vary', 'Origin');
  out.headers.set('Access-Control-Expose-Headers', 'Retry-After');
  out.headers.delete('Set-Cookie');
  return out;
}

/** GET /.well-known/apple-app-site-association: links to these pages open in the app, once the app has an owner at Apple. */
export function siteAssociation(env: AppleAppEnv): Response {
  if (!env.APPLE_TEAM_ID || !env.APPLE_BUNDLE_ID) return json({ error: 'NOT_FOUND' }, 404);
  const components = ['/room/*', '/hand/*', '/abend/*'].map((path) => ({ '/': path }));
  return json({ applinks: { details: [{ appIDs: [`${env.APPLE_TEAM_ID}.${env.APPLE_BUNDLE_ID}`], components }] } });
}
