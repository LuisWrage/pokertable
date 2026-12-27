/**
 * The session of the account inside the app: its token lies in the keychain and goes to our own server only. The website
 * has an HttpOnly cookie instead and never sees one.
 */
import { PokerClub } from './pokerClub';

const KEY = 'session';

/** Null once it is known that nobody is signed in. */
let held: Promise<string | null> | null = null;

/** Rejects when the keychain does not answer: better no answer than a player who is a guest without knowing it. */
export function sessionToken(): Promise<string | null> {
  held ??= PokerClub.getSecret({ key: KEY }).then(({ value }) => value, (error: unknown) => {
    held = null;
    throw error;
  });
  return held;
}

export async function keepSession(token: string): Promise<void> {
  await PokerClub.setSecret({ key: KEY, value: token });
  held = Promise.resolve(token);
}

/** `ended`: the token the server does not know any more. Another one, of a sign-in that happened meanwhile, stays. */
export async function dropSession(ended: string): Promise<void> {
  if ((await sessionToken()) !== ended) return;
  held = Promise.resolve(null);
  await PokerClub.setSecret({ key: KEY, value: null });
}
