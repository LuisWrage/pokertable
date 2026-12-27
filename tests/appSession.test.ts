/** What the pages inside the iOS app do around the account, against a made-up keychain and server. */
import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const SERVER = 'https://club.example';
vi.stubGlobal('__APP_SERVER__', SERVER);

const native = {
  secret: null as string | null,
  locked: false,
  opened: [] as string[],
  /** How the system's window ends. */
  back: (_url: string): string => 'pokerclub://konto?ergebnis=neu&code=c0de',
  refuses: null as string | null,
};
vi.mock('../src/platform/ios/pokerClub', () => ({
  PokerClub: {
    async getSecret() {
      if (native.locked) throw new Error('Keychain');
      return { value: native.secret };
    },
    async setSecret({ value }: { value: string | null }) { native.secret = value; },
    async webSignIn({ url }: { url: string }) {
      if (native.refuses) throw Object.assign(new Error('no'), { code: native.refuses });
      native.opened.push(url);
      return { url: native.back(url) };
    },
    async appleSignIn({ nonce }: { nonce: string }) {
      native.opened.push(nonce);
      return { identityToken: 'id', authorizationCode: 'code', name: null };
    },
  },
}));

interface Asked { path: string; method: string; bearer: string | null; body: Record<string, unknown> | null; credentials?: string }
let asked: Asked[];
let answers: Record<string, { status?: number; body: unknown }>;
vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
  expect(url.startsWith(SERVER)).toBe(true);
  const path = url.slice(SERVER.length);
  const headers = new Headers(init.headers);
  asked.push({ path, method: init.method ?? 'GET', bearer: headers.get('Authorization'), body: init.body ? JSON.parse(init.body as string) as Record<string, unknown> : null, credentials: init.credentials });
  const { status = 200, body } = answers[`${init.method ?? 'GET'} ${path}`] ?? { status: 404, body: {} };
  return Response.json(body, { status });
});

let account: typeof import('../src/platform/ios/account');
let socket: typeof import('../src/platform/ios/socket');
/** The app was closed and opened again. */
async function startApp() {
  vi.resetModules();
  vi.doMock('#platform/server', () => import('../src/platform/ios/server'));
  account = await import('../src/platform/ios/account');
  socket = await import('../src/platform/ios/socket');
}
beforeEach(async () => {
  Object.assign(native, { secret: null, locked: false, opened: [], refuses: null, back: () => 'pokerclub://konto?ergebnis=neu&code=c0de' });
  asked = [];
  answers = {};
  await startApp();
});

describe('signing in', () => {
  it('opens the provider with a challenge and gets the session for its verifier', async () => {
    answers['POST /api/account/app/token'] = { body: { token: 'session-1', result: 'neu' } };
    expect(await account.signIn('google', false)).toBe('neu');
    const page = new URL(native.opened[0]);
    expect(page.origin + page.pathname).toBe(`${SERVER}/api/account/oauth/google/start`);
    expect(page.searchParams.get('app')).toBe('1');
    const { code, verifier } = asked[0].body as { code: string; verifier: string };
    expect(code).toBe('c0de');
    expect(page.searchParams.get('challenge')).toBe(createHash('sha256').update(verifier).digest('base64url'));
    expect(native.secret).toBe('session-1');
  });

  it('adds a provider to the account with a ticket and stays in its session', async () => {
    native.secret = 'session-1';
    native.back = () => 'pokerclub://konto?ergebnis=verbunden&code=c0de';
    answers['POST /api/account/app/link'] = { body: { ticket: 't1' } };
    answers['POST /api/account/app/token'] = { body: { token: 'session-1', result: 'verbunden' } };
    expect(await account.signIn('discord', true)).toBe('verbunden');
    expect(new URL(native.opened[0]).searchParams.get('link')).toBe('t1');
    expect(asked.map((a) => a.bearer)).toEqual(['Bearer session-1', 'Bearer session-1']);
    expect(native.secret).toBe('session-1');
  });

  it('says how it ended without a session', async () => {
    native.back = () => 'pokerclub://konto?ergebnis=vergeben';
    expect(await account.signIn('google', false)).toBe('vergeben');
    expect(asked).toEqual([]);
    native.refuses = 'CANCELLED';
    expect(await account.signIn('google', false)).toBe('abgebrochen');
    native.refuses = 'BUSY';
    expect(await account.signIn('google', false)).toBeNull();
    native.refuses = null;
    native.back = () => 'pokerclub://konto?ergebnis=neu&code=c0de';
    answers['POST /api/account/app/token'] = { status: 400, body: { error: 'BAD_CODE' } };
    expect(await account.signIn('google', false)).toBe('fehler');
    expect(native.secret).toBeNull();
  });

  it('gives Apple the hash of the nonce and our server the nonce itself', async () => {
    answers['POST /api/account/app/apple'] = { body: { token: 'session-2', result: 'angemeldet' } };
    expect(await account.signIn('apple', false)).toBe('angemeldet');
    const { nonce, ...sent } = asked[0].body as { nonce: string };
    expect(native.opened[0]).toBe(createHash('sha256').update(nonce).digest('hex'));
    expect(sent).toEqual({ identityToken: 'id', authorizationCode: 'code' });
    expect(native.secret).toBe('session-2');
  });
});

describe('the session', () => {
  it('goes along with every request and never as a cookie', async () => {
    native.secret = 'session-1';
    answers['GET /api/account/me'] = { body: { account: { id: 'a' }, providers: [] } };
    await account.askAccount('/api/account/me');
    expect(asked[0]).toMatchObject({ bearer: 'Bearer session-1', credentials: 'omit' });
    expect(native.secret).toBe('session-1');
  });

  it.each([
    ['GET', '/api/account/me', { body: { account: null, providers: [] } }],
    ['PATCH', '/api/account/me', { status: 401, body: { error: 'SIGNED_OUT' } }],
    ['POST', '/api/account/logout', { body: { ok: true } }],
    ['DELETE', '/api/account/me', { body: { ok: true } }],
  ] as const)('is forgotten once the server ended it: %s %s', async (method, path, answer) => {
    native.secret = 'session-1';
    answers[`${method} ${path}`] = answer;
    await account.askAccount(path, { method, ...(method === 'GET' ? {} : { body: {} }) });
    expect(native.secret).toBeNull();
  });

  it('survives a server that does not answer and a keychain that is locked', async () => {
    native.secret = 'session-1';
    answers['GET /api/account/me'] = { status: 503, body: {} };
    expect(await account.askAccount('/api/account/me')).toEqual({ kind: 'unreachable' });
    expect(native.secret).toBe('session-1');
    await startApp();
    native.locked = true;
    asked = [];
    expect(await account.askAccount('/api/account/me')).toEqual({ kind: 'unreachable' });
    expect(asked).toEqual([]);
    native.locked = false;
    answers['GET /api/account/me'] = { body: { account: { id: 'a' }, providers: [] } };
    expect((await account.askAccount('/api/account/me')).kind).toBe('ok');
    expect(asked[0].bearer).toBe('Bearer session-1');
  });

  it('of a sign-in that happened meanwhile is not taken for the ended one', async () => {
    const { dropSession, keepSession } = await import('../src/platform/ios/session');
    await keepSession('new');
    await dropSession('old');
    expect(native.secret).toBe('new');
  });
});

describe('a socket', () => {
  it('of a guest brings nothing, one of an account a ticket', async () => {
    expect(await socket.introduction()).toEqual({});
    expect(asked).toEqual([]);
    await startApp();
    native.secret = 'session-1';
    answers['POST /api/account/app/ticket'] = { body: { ticket: 't1' } };
    expect(await socket.introduction()).toEqual({ _ticket: 't1' });
  });

  it('waits when there is no ticket to be had, and is a guest once the session has ended', async () => {
    native.secret = 'session-1';
    answers['POST /api/account/app/ticket'] = { status: 503, body: {} };
    await expect(socket.introduction()).rejects.toThrow();
    answers['POST /api/account/app/ticket'] = { status: 401, body: { error: 'SIGNED_OUT' } };
    expect(await socket.introduction()).toEqual({});
  });
});

describe('a link that opens the app', () => {
  it('leads to a table, a hand or an evening, and to nothing else', async () => {
    const { pathOfLink } = await import('../src/platform/ios/links');
    expect(pathOfLink('pokerclub://room/CLUB-AB234')).toBe('/room/CLUB-AB234');
    expect(pathOfLink(`${SERVER}/room/CLUB-AB234?x=1`)).toBe('/room/CLUB-AB234');
    expect(pathOfLink(`${SERVER}/hand/QAHAND23456789ABCDEF`)).toBe('/hand/QAHAND23456789ABCDEF');
    for (const other of ['pokerclub://konto?ergebnis=neu&code=x', 'pokerclub://room/', 'pokerclub://', 'https://evil.example/room/CLUB-AB234', `${SERVER}/api/account/me`, 'javascript:alert(1)', 'nothing']) {
      expect(pathOfLink(other), other).toBeNull();
    }
  });
});
