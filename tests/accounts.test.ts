import { describe, expect, it } from 'vitest';
import { handleAccount, type AccountEnv, FRESH_ACCOUNT_MS } from '../worker/accounts';
import type { FetchLike } from '../worker/providers';
import { MAX_OPEN_STATES, STATE_TTL_MS } from '../worker/sessions';
import { INTRO_HANDS } from '../shared/croupier/intro';
import { rows, sqliteD1, type FakeD1 } from './support/sqlite';

const ORIGIN = 'https://pokertable.test';
const T = Date.UTC(2026, 11, 21, 18, 0, 0);

function env(db: FakeD1, extra: Partial<AccountEnv> = {}): AccountEnv {
  return {
    LEDGER_DB: db, ACCOUNTS: 'on',
    GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsecret', DISCORD_CLIENT_ID: 'did', DISCORD_CLIENT_SECRET: 'dsecret',
    ...extra,
  };
}

/** A browser: keeps cookies between requests like a real one (per name, Max-Age=0 deletes). */
function browser() {
  const jar = new Map<string, string>();
  const take = (res: Response) => {
    for (const line of res.headers.getSetCookie()) {
      const [pair, ...attrs] = line.split(';');
      const [name, value] = pair.split('=');
      if (attrs.some(a => a.trim() === 'Max-Age=0')) jar.delete(name.trim());
      else jar.set(name.trim(), value.trim());
    }
    return res;
  };
  const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  return {
    jar,
    get: (path: string, e: AccountEnv, f?: FetchLike, now = T) =>
      handleAccount(new Request(ORIGIN + path, { headers: { Cookie: cookieHeader() } }), e, now, f).then(take),
    send: (method: string, path: string, body: unknown, e: AccountEnv, headers: Record<string, string> = {}, now = T) =>
      handleAccount(new Request(ORIGIN + path, {
        method, body: JSON.stringify(body),
        headers: { Cookie: cookieHeader(), Origin: ORIGIN, 'Content-Type': 'application/json', ...headers },
      }), e, now).then(take),
  };
}

/** Provider stand-in: every code maps to a user; records the token requests. */
function provider(users: Record<string, { sub?: string; id?: string; name?: string; given_name?: string; global_name?: string; username?: string }>) {
  const calls: { url: string; body: string }[] = [];
  const f: FetchLike = async (url, init) => {
    if (url.endsWith('/token')) {
      const body = String(init?.body ?? '');
      calls.push({ url, body });
      const code = new URLSearchParams(body).get('code')!;
      return users[code] ? Response.json({ access_token: `tok-${code}` }) : new Response('bad', { status: 400 });
    }
    const code = (init!.headers as Record<string, string>).Authorization.replace('Bearer tok-', '');
    return Response.json(users[code]);
  };
  return { f, calls };
}

async function signIn(b: ReturnType<typeof browser>, e: AccountEnv, p: 'google' | 'discord', code: string, f: FetchLike, link = false, now = T) {
  const start = await b.get(`/api/account/oauth/${p}/start${link ? '?link=1' : ''}`, e, undefined, now);
  expect(start.status).toBe(302);
  const to = new URL(start.headers.get('Location')!);
  const state = to.searchParams.get('state')!;
  const back = await b.get(`/api/account/oauth/${p}/callback?state=${state}&code=${code}`, e, f, now);
  expect(back.status).toBe(302);
  return { to, back: new URL(back.headers.get('Location')!) };
}

describe('accounts are off until switched on', () => {
  it('answers 404 ACCOUNTS_OFF without the var or without D1', async () => {
    const db = sqliteD1();
    for (const e of [env(db, { ACCOUNTS: undefined }), { ACCOUNTS: 'on' } as AccountEnv]) {
      const res = await handleAccount(new Request(ORIGIN + '/api/account/me'), e);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: 'ACCOUNTS_OFF' });
    }
  });

  it('lists only providers with id and secret', async () => {
    const db = sqliteD1();
    const res = await browser().get('/api/account/me', env(db, { DISCORD_CLIENT_SECRET: undefined }));
    expect(await res.json()).toEqual({ account: null, providers: ['google'] });
  });
});

describe('Google / Discord sign-in', () => {
  it('creates an account on first sign-in, signs in again later, and sends the right authorize parameters', async () => {
    const db = sqliteD1();
    const e = env(db);
    const { f, calls } = provider({ c1: { sub: 'g-123', name: 'Luis W', given_name: 'Luis' } });
    const b = browser();
    const first = await signIn(b, e, 'google', 'c1', f);
    expect(first.to.origin + first.to.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(first.to.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/api/account/oauth/google/callback`);
    expect(first.to.searchParams.get('scope')).toBe('openid profile');
    expect(first.to.searchParams.get('code_challenge_method')).toBe('S256');
    expect(first.back.search).toBe('?konto=neu');
    expect(new URLSearchParams(calls[0].body).get('code_verifier')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(b.jar.has('__Host-pt_session')).toBe(true);
    expect(b.jar.has('__Host-pt_oauth')).toBe(false);

    const me = await (await b.get('/api/account/me', e)).json();
    expect(me.account).toMatchObject({ name: 'Luis', logins: ['google'], loadout: {} });
    expect(me.account.id).toMatch(/^acc_/);

    // A second device signs in with the same Google account: same account, no second one.
    const other = browser();
    expect((await signIn(other, e, 'google', 'c1', f)).back.search).toBe('?konto=angemeldet');
    expect((await (await other.get('/api/account/me', e)).json()).account.id).toBe(me.account.id);
    expect(rows(db.db, 'SELECT count(*) n FROM accounts')).toEqual([{ n: 1 }]);
    // Stored: only the hash of the session token, never the token.
    const token = b.jar.get('__Host-pt_session')!;
    expect(rows(db.db, 'SELECT count(*) n FROM sessions WHERE token_hash = ?', token)).toEqual([{ n: 0 }]);
  });

  it('Discord uses its own endpoints and global_name, without PKCE', async () => {
    const db = sqliteD1();
    const e = env(db);
    const { f, calls } = provider({ d1: { id: '9001', username: 'luis_w', global_name: 'Luis D' } });
    const b = browser();
    const r = await signIn(b, e, 'discord', 'd1', f);
    expect(r.to.origin + r.to.pathname).toBe('https://discord.com/oauth2/authorize');
    expect(r.to.searchParams.get('scope')).toBe('identify');
    expect(r.to.searchParams.has('code_challenge')).toBe(false);
    expect(calls[0].url).toBe('https://discord.com/api/oauth2/token');
    expect(new URLSearchParams(calls[0].body).has('code_verifier')).toBe(false);
    expect((await (await b.get('/api/account/me', e)).json()).account).toMatchObject({ name: 'Luis D', logins: ['discord'] });
  });

  it('refuses a callback whose state is not this browser\'s, a reused state and an expired one', async () => {
    const db = sqliteD1();
    const e = env(db);
    const { f } = provider({ c1: { sub: 'g-1', name: 'A' } });
    const victim = browser();
    const start = await victim.get('/api/account/oauth/google/start', e);
    const state = new URL(start.headers.get('Location')!).searchParams.get('state')!;
    // Login CSRF: an attacker's browser (no state cookie) cannot complete the victim's flow, and vice versa.
    const attacker = browser();
    const res = await attacker.get(`/api/account/oauth/google/callback?state=${state}&code=c1`, e, f);
    expect(res.headers.get('Location')).toBe(`${ORIGIN}/?konto=fehler`);
    expect(attacker.jar.size).toBe(0);
    // The attempt did not burn the victim's state: the real flow still completes, exactly once.
    expect((await victim.get(`/api/account/oauth/google/callback?state=${state}&code=c1`, e, f)).headers.get('Location'))
      .toBe(`${ORIGIN}/?konto=neu`);
    victim.jar.set('__Host-pt_oauth', state);
    expect((await victim.get(`/api/account/oauth/google/callback?state=${state}&code=c1`, e, f)).headers.get('Location'))
      .toBe(`${ORIGIN}/?konto=fehler`);
    // Expired.
    const late = browser();
    const s2 = new URL((await late.get('/api/account/oauth/google/start', e)).headers.get('Location')!).searchParams.get('state')!;
    expect((await late.get(`/api/account/oauth/google/callback?state=${s2}&code=c1`, e, f, T + STATE_TTL_MS + 1)).headers.get('Location'))
      .toBe(`${ORIGIN}/?konto=fehler`);
    expect(rows(db.db, 'SELECT count(*) n FROM accounts')).toEqual([{ n: 1 }]);
  });

  it('a denied consent or a failing token exchange creates nothing', async () => {
    const db = sqliteD1();
    const e = env(db);
    const { f } = provider({});
    const b = browser();
    const s = new URL((await b.get('/api/account/oauth/google/start', e)).headers.get('Location')!).searchParams.get('state')!;
    expect((await b.get(`/api/account/oauth/google/callback?state=${s}&error=access_denied`, e, f)).headers.get('Location'))
      .toBe(`${ORIGIN}/?konto=abgebrochen`);
    const s2 = new URL((await b.get('/api/account/oauth/google/start', e)).headers.get('Location')!).searchParams.get('state')!;
    expect((await b.get(`/api/account/oauth/google/callback?state=${s2}&code=nope`, e, f)).headers.get('Location'))
      .toBe(`${ORIGIN}/?konto=fehler`);
    expect(rows(db.db, 'SELECT count(*) n FROM players')).toEqual([{ n: 0 }]);
  });

  it('caps pending sign-ins and clears expired ones', async () => {
    const db = sqliteD1();
    const e = env(db);
    db.db.exec('BEGIN');
    const ins = db.db.prepare("INSERT INTO oauth_states VALUES (?, 'google', 'v', NULL, ?, ?)");
    for (let i = 0; i < MAX_OPEN_STATES; i++) ins.run(`s${i}`, T, T + STATE_TTL_MS);
    db.db.exec('COMMIT');
    // A flood of abandoned sign-ins never locks real players out: the oldest one makes room.
    const { f } = provider({ g: { sub: 'g-1', name: 'A' } });
    expect((await signIn(browser(), e, 'google', 'g', f, false, T + 1)).back.search).toBe('?konto=neu');
    expect(rows(db.db, 'SELECT count(*) n FROM oauth_states')).toEqual([{ n: MAX_OPEN_STATES - 1 }]);
    await browser().get('/api/account/oauth/google/start', e, undefined, T + 2);
    await browser().get('/api/account/oauth/google/start', e, undefined, T + 3);
    expect(rows(db.db, 'SELECT count(*) n FROM oauth_states')).toEqual([{ n: MAX_OPEN_STATES }]);
    const later = await browser().get('/api/account/oauth/google/start', e, undefined, T + 3 + STATE_TTL_MS);
    expect(new URL(later.headers.get('Location')!).hostname).toBe('accounts.google.com');
    expect(rows(db.db, 'SELECT count(*) n FROM oauth_states')).toEqual([{ n: 1 }]);
  });

  it('connects Discord to a Google account, and refuses a Discord login that already has another account', async () => {
    const db = sqliteD1();
    const e = env(db);
    const { f } = provider({ g: { sub: 'g-1', name: 'A' }, d: { id: 'd-1', username: 'a' }, d2: { id: 'd-2', username: 'b' } });
    const a = browser();
    await signIn(a, e, 'google', 'g', f);
    expect((await signIn(a, e, 'discord', 'd', f, true)).back.search).toBe('?konto=verbunden');
    expect((await (await a.get('/api/account/me', e)).json()).account.logins).toEqual(['discord', 'google']);
    // Signing in with Discord alone now reaches the same account.
    const other = browser();
    await signIn(other, e, 'discord', 'd', f);
    expect((await (await other.get('/api/account/me', e)).json()).account.logins).toEqual(['discord', 'google']);
    // d-2 belongs to a second account: it cannot be connected to the first one.
    const b = browser();
    await signIn(b, e, 'discord', 'd2', f);
    const { f: f2 } = provider({ d2: { id: 'd-2', username: 'b' } });
    expect((await signIn(a, e, 'discord', 'd2', f2, true)).back.search).toBe('?konto=vergeben');
    // Signed out (or in as somebody else) while the provider page was open: nothing gets connected.
    const start = await a.get('/api/account/oauth/discord/start?link=1', e);
    const state = new URL(start.headers.get('Location')!).searchParams.get('state')!;
    await a.send('POST', '/api/account/logout', {}, e);
    const { f: f3 } = provider({ d3: { id: 'd-3', username: 'c' } });
    const back = await a.get(`/api/account/oauth/discord/callback?state=${state}&code=d3`, e, f3);
    expect(back.headers.get('Location')).toBe(`${ORIGIN}/?konto=abgemeldet`);
    expect(rows(db.db, "SELECT count(*) n FROM identities WHERE subject_key = 'd-3'")).toEqual([{ n: 0 }]);
    // link=1 without a session goes nowhere.
    const none = await browser().get('/api/account/oauth/discord/start?link=1', e);
    expect(none.headers.get('Location')).toBe(`${ORIGIN}/?konto=abgemeldet`);
  });

  it('does not offer a provider whose secrets are missing', async () => {
    const db = sqliteD1();
    const res = await browser().get('/api/account/oauth/discord/start', env(db, { DISCORD_CLIENT_ID: undefined }));
    expect(res.headers.get('Location')).toBe(`${ORIGIN}/?konto=aus`);
    expect((await browser().get('/api/account/oauth/apple/start', env(db))).status).toBe(404);
  });
});

describe('guest migration and profile', () => {
  const guest = {
    matchId: 'p_ABCDEFGHJKLMNPQRSTUV', competitiveId: '3f0c2a1e-7b7d-4c55-9a43-2f1e9a3c0b11', name: 'Tischkönig',
    loadout: { deck: 'deck_indigo_wave', frame: 'frame_bamboo', bogus: 1 }, profile: { bankroll: 5000, rp: 1200 },
  };

  it('moves the device into a fresh account: name, loadout, guest ids and a snapshot', async () => {
    const db = sqliteD1();
    const e = env(db);
    const { f } = provider({ g: { sub: 'g-1', given_name: 'Luis' } });
    const b = browser();
    await signIn(b, e, 'google', 'g', f);
    const res = await b.send('POST', '/api/account/guest', { guest }, e);
    const { account } = await res.json();
    expect(account.name).toBe('Tischkönig');
    expect(account.loadout).toEqual({ deck: 'deck_indigo_wave', frame: 'frame_bamboo' });
    const devices = rows<{ guest_id: string; kind: string; snapshot: string | null }>(db.db, 'SELECT guest_id, kind, snapshot FROM account_devices ORDER BY kind');
    expect(devices.map(d => [d.guest_id, d.kind])).toEqual([[guest.competitiveId, 'competitive'], [guest.matchId, 'match']]);
    expect(JSON.parse(devices[1].snapshot!)).toMatchObject({ name: 'Tischkönig', profile: { bankroll: 5000, rp: 1200 } });
  });

  it('an existing account keeps its own name and look; a guest id stays with the first account', async () => {
    const db = sqliteD1();
    const e = env(db);
    const { f } = provider({ g: { sub: 'g-1', given_name: 'Luis' }, h: { sub: 'g-2', given_name: 'Mia' } });
    const b = browser();
    await signIn(b, e, 'google', 'g', f);
    await b.send('POST', '/api/account/guest', { guest }, e);
    await b.send('PATCH', '/api/account/me', { loadout: { deck: 'deck_washi_minimal' } }, e);
    // Later, another device with other guest data signs in to the same account.
    const phone = browser();
    await signIn(phone, e, 'google', 'g', f, false, T + 1000);
    const later = { matchId: 'p_PHONEPHONEPHONEPHONE', name: 'Handy', loadout: { frame: 'frame_indigo_ink' } };
    const { account } = await (await phone.send('POST', '/api/account/guest', { guest: later }, e, {}, T + 1000)).json();
    expect(account.name).toBe('Tischkönig');
    expect(account.loadout).toEqual({ deck: 'deck_washi_minimal' });
    expect(rows(db.db, 'SELECT count(*) n FROM account_devices')).toEqual([{ n: 3 }]);
    // Mia's account cannot take over Luis' device id.
    const mia = browser();
    await signIn(mia, e, 'google', 'h', f);
    await mia.send('POST', '/api/account/guest', { guest }, e);
    expect(rows(db.db, 'SELECT DISTINCT account_id FROM account_devices WHERE guest_id = ?', guest.matchId)).toHaveLength(1);
  });

  it('the guest name is not taken by an account older than the fresh window', async () => {
    const db = sqliteD1();
    const e = env(db);
    const { f } = provider({ g: { sub: 'g-1', given_name: 'Luis' } });
    const b = browser();
    await signIn(b, e, 'google', 'g', f);
    const { account } = await (await b.send('POST', '/api/account/guest', { guest: { name: 'Spät' } }, e, {}, T + FRESH_ACCOUNT_MS + 1)).json();
    expect(account.name).toBe('Luis');
  });

  it('PATCH cleans the name and the loadout; refuses foreign origins and plain forms', async () => {
    const db = sqliteD1();
    const e = env(db);
    const { f } = provider({ g: { sub: 'g-1', given_name: 'Luis' } });
    const b = browser();
    await signIn(b, e, 'google', 'g', f);
    const ok = await (await b.send('PATCH', '/api/account/me', { name: '  Der\u0007   sehr lange Name XYZ ', loadout: { deck: 'nope' } }, e)).json();
    expect(ok.account.name).toBe('Der sehr lange N');
    expect(ok.account.loadout).toEqual({});
    expect((await b.send('PATCH', '/api/account/me', { name: '   ' }, e)).status).toBe(400);
    expect((await b.send('PATCH', '/api/account/me', { name: 'X' }, e, { Origin: 'https://evil.test' })).status).toBe(403);
    expect((await b.send('PATCH', '/api/account/me', { name: 'X' }, e, { 'Content-Type': 'text/plain' })).status).toBe(415);
    expect((await browser().send('PATCH', '/api/account/me', { name: 'X' }, e)).status).toBe(401);
  });

  it('logout revokes the session; delete removes everything of the account', async () => {
    const db = sqliteD1();
    const e = env(db);
    const { f } = provider({ g: { sub: 'g-1', given_name: 'Luis' } });
    const b = browser();
    await signIn(b, e, 'google', 'g', f);
    const token = b.jar.get('__Host-pt_session')!;
    await b.send('POST', '/api/account/logout', {}, e);
    expect(b.jar.has('__Host-pt_session')).toBe(false);
    // The old cookie no longer works, even if someone kept it.
    b.jar.set('__Host-pt_session', token);
    expect((await (await b.get('/api/account/me', e)).json()).account).toBeNull();

    await signIn(b, e, 'google', 'g', f);
    await b.send('POST', '/api/account/guest', { guest }, e);
    expect((await b.send('DELETE', '/api/account/me', {}, e)).status).toBe(200);
    for (const t of ['players', 'accounts', 'identities', 'sessions', 'account_devices', 'account_loadouts']) {
      expect(rows(db.db, `SELECT count(*) n FROM ${t}`)).toEqual([{ n: 0 }]);
    }
  });

  it('plain http (local dev) uses cookies without the __Host- prefix and without Secure', async () => {
    const db = sqliteD1();
    const res = await handleAccount(new Request('http://localhost:8787/api/account/oauth/google/start'), env(db));
    const set = res.headers.get('Set-Cookie')!;
    expect(set.startsWith('pt_oauth=')).toBe(true);
    expect(set).not.toContain('Secure');
  });
});

describe('learning the game', () => {
  const start = async () => {
    const db = sqliteD1();
    const e = env(db);
    const { f } = provider({ g: { sub: 'g-1', given_name: 'Luis' } });
    const b = browser();
    await signIn(b, e, 'google', 'g', f);
    const tell = async (intro: unknown, who = b) => {
      const res = await who.send('PATCH', '/api/account/me', { intro }, e);
      return { status: res.status, intro: res.ok ? (await res.json()).account.intro : null };
    };
    return { db, e, f, b, tell };
  };

  it('a new account has not begun; the played hands are kept and never go down', async () => {
    const { e, b, tell } = await start();
    expect((await (await b.get('/api/account/me', e)).json()).account.intro).toEqual({ hands: 0, understood: false });
    expect((await tell({ hands: 4, understood: false })).intro).toEqual({ hands: 4, understood: false });
    expect((await tell({ hands: 2, understood: true })).intro).toEqual({ hands: 4, understood: true });
    expect((await tell({ hands: 7, understood: false })).intro).toEqual({ hands: 7, understood: true });
    expect((await tell({ hands: 5000, understood: false })).intro).toEqual({ hands: INTRO_HANDS, understood: true });
  });

  it('a second device of the same account sees it', async () => {
    const { e, f, tell } = await start();
    await tell({ hands: 6, understood: false });
    const phone = browser();
    await signIn(phone, e, 'google', 'g', f);
    expect((await (await phone.get('/api/account/me', e)).json()).account.intro).toEqual({ hands: 6, understood: false });
  });

  it('refuses what is no progress and stores nothing of it', async () => {
    const { db, tell } = await start();
    for (const bad of [null, 'viel', 3, [], {}, { hands: -1, understood: false }, { hands: 1.5, understood: false }, { hands: '3', understood: false }, { hands: 3 }]) {
      expect((await tell(bad)).status).toBe(400);
    }
    expect(rows(db.db, 'SELECT count(*) n FROM account_intro')).toEqual([{ n: 0 }]);
  });

  it('is deleted together with the account', async () => {
    const { db, e, b, tell } = await start();
    await tell({ hands: 3, understood: true });
    expect((await b.send('DELETE', '/api/account/me', {}, e)).status).toBe(200);
    for (const t of ['accounts', 'account_intro']) expect(rows(db.db, `SELECT count(*) n FROM ${t}`)).toEqual([{ n: 0 }]);
  });
});

describe('migration 0008', () => {
  it('keeps every ledger table and lets identities hold discord', () => {
    const db = sqliteD1();
    expect(rows(db.db, "SELECT sql FROM sqlite_master WHERE name = 'identities'")[0]).toMatchObject({ sql: expect.stringContaining("'discord'") });
    expect(rows(db.db, "SELECT count(*) n FROM sqlite_master WHERE name = 'identities_v2'")).toEqual([{ n: 0 }]);
    expect(rows(db.db, "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'account_identities'")).toHaveLength(1);
  });
});
