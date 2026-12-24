#!/usr/bin/env node
/**
 * LOCAL QA ONLY: a stand-in for Google's and Discord's OAuth endpoints (used via OAUTH_MOCK_BASE in
 * wrangler.local.jsonc). /authorize approves at once and redirects back with a code; the user is picked by
 * the `mock_user` cookie on localhost:9999 (set it with /set?user=<name>), "deny" answers like a refused consent.
 * The token endpoint checks client id/secret, redirect_uri and, for Google, the PKCE verifier (S256).
 *   node scripts/qa/oauth-mock.mjs [port]
 */
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';

const port = Number(process.argv[2] ?? 9999);
const codes = new Map(); // code -> { provider, user, redirect, challenge, clientId }
const tokens = new Map(); // token -> { provider, user }
const SECRETS = { google: ['local-google', 'local-google-secret'], discord: ['local-discord', 'local-discord-secret'] };
const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const userInfo = (provider, user) => provider === 'google'
  ? { sub: `google-${user}`, name: `${user} Google`, given_name: user }
  : { id: `discord-${user}`, username: user.toLowerCase(), global_name: `${user} D` };

const send = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
};

async function answer(req, res) {
  const url = new URL(req.url, `http://localhost:${port}`);
  const [, provider, ...rest] = url.pathname.split('/');
  const action = rest.join('/');
  const cookieUser = /mock_user=([A-Za-z]+)/.exec(req.headers.cookie ?? '')?.[1] ?? 'Mia';
  if (url.pathname === '/set') {
    return send(res, 200, { ok: true }, { 'Set-Cookie': `mock_user=${url.searchParams.get('user')}; Path=/` });
  }
  if (!SECRETS[provider]) return send(res, 404, { error: 'unknown provider' });
  if (action === 'authorize') {
    const redirect = url.searchParams.get('redirect_uri');
    const back = new URL(redirect);
    back.searchParams.set('state', url.searchParams.get('state'));
    if (cookieUser === 'deny') back.searchParams.set('error', 'access_denied');
    else {
      if (url.searchParams.get('client_id') !== SECRETS[provider][0]) return send(res, 400, { error: 'client_id' });
      const code = b64url(randomBytes(12));
      codes.set(code, { provider, user: cookieUser, redirect, challenge: url.searchParams.get('code_challenge') });
      back.searchParams.set('code', code);
    }
    res.writeHead(302, { Location: back.toString() });
    return res.end();
  }
  if (action === 'token' && req.method === 'POST') {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const form = new URLSearchParams(raw);
    const entry = codes.get(form.get('code'));
    codes.delete(form.get('code'));
    if (!entry || entry.provider !== provider) return send(res, 400, { error: 'invalid_grant' });
    if (form.get('client_id') !== SECRETS[provider][0] || form.get('client_secret') !== SECRETS[provider][1]) return send(res, 401, { error: 'invalid_client' });
    if (form.get('redirect_uri') !== entry.redirect) return send(res, 400, { error: 'redirect_uri_mismatch' });
    if (provider === 'google') {
      const v = form.get('code_verifier') ?? '';
      if (b64url(createHash('sha256').update(v).digest()) !== entry.challenge) return send(res, 400, { error: 'pkce' });
    }
    const token = b64url(randomBytes(16));
    tokens.set(token, { provider, user: entry.user });
    return send(res, 200, { access_token: token, token_type: 'Bearer' });
  }
  if (action === 'userinfo' || action === 'users/@me') {
    const t = tokens.get((req.headers.authorization ?? '').replace('Bearer ', ''));
    if (!t || t.provider !== provider) return send(res, 401, { error: 'invalid_token' });
    return send(res, 200, userInfo(provider, t.user));
  }
  send(res, 404, { error: 'not found' });
}

createServer((req, res) => void answer(req, res)).listen(port, () => console.log(`oauth mock on :${port}`));
