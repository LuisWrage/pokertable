/** The whole worker with stand-ins for its rooms and Durable Objects. The test file has to mock `partyserver` with `partyserver()`. */
import type { FakeD1 } from './sqlite';

export const SITE = 'https://unit.invalid';

/** What reached a room. */
export const reached: Request[] = [];

/** Carries requests to /parties/main/<code> past the gate like the real one. */
export const partyserver = () => ({
  getServerByName: async () => ({}),
  Server: class {},
  routePartykitRequest: async (request: Request, _env: unknown, hooks: Record<string, (r: Request, lobby: object) => Promise<Request | Response>>) => {
    const name = /^\/parties\/main\/([^/]+)$/.exec(new URL(request.url).pathname)?.[1];
    if (!name) return null;
    const passed = await hooks[request.headers.has('Upgrade') ? 'onBeforeConnect' : 'onBeforeRequest'](request, { className: 'Main', name });
    if (passed instanceof Response) return passed;
    reached.push(passed);
    return new Response('room', { headers: { 'Set-Cookie': 'x=1' } });
  },
});

export interface Site {
  env: Record<string, unknown>;
  /** What was charged to which budget. */
  charged: string[];
  /** What reached the hub of the friends. */
  hub: Request[];
}

export function site(db: FakeD1, extra: Record<string, unknown> = {}): Site {
  const charged: string[] = [];
  const hub: Request[] = [];
  const only = (stub: object) => ({ idFromName: () => 1, get: () => stub });
  return {
    charged, hub,
    env: {
      LEDGER_DB: db, ACCOUNTS: 'on', GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsecret',
      ASSETS: { fetch: async () => new Response('page') },
      MatchDirectory: only({ charge: async (budget: string) => (charged.push(budget), 0), fetch: async () => new Response('directory') }),
      SocialHub: only({ fetch: async (r: Request) => (hub.push(r), new Response('hub')), signedOut: async () => {}, forget: async () => {} }),
      ...extra,
    },
  };
}
