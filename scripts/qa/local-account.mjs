/** Signs a made-up person in at `npm run dev` without a browser and returns the cookie their requests carry. */
const MOCK = process.env.QA_OAUTH_MOCK ?? 'http://localhost:9999';

const cookies = (res) => res.headers.getSetCookie().map((c) => c.split(';')[0]).filter((c) => !c.endsWith('=')).join('; ');

/** `user`: letters only, that is all the stand-in for Google takes. The same name is the same account. */
export async function signIn(base, user) {
  const visit = (url, cookie = '') => fetch(url, { redirect: 'manual', headers: { Cookie: cookie } });
  const start = await visit(`${base}/api/account/oauth/google/start`);
  const consent = await visit(start.headers.get('location'), `mock_user=${user}`);
  const back = await visit(consent.headers.get('location'), cookies(start));
  const session = cookies(back);
  if (!session) throw new Error(`${user} was not signed in at ${base} (is the stand-in on ${MOCK} running?)`);
  return session;
}

/** A new person for every run. */
export const someone = () => `Qa${Array.from({ length: 10 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('')}`;
