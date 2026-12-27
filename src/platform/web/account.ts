/** Signing in on the website: a trip of the whole page to the provider. It comes back to /?konto=<result>. */
import type { ProviderId, ReturnResult } from '../../account/accountSync';
import { askServer } from '../../utils/ownServer';

/** The page leaves: nobody waits for an answer. */
export function signIn(provider: ProviderId, link: boolean): Promise<ReturnResult | null> {
  window.location.assign(`/api/account/oauth/${provider}/start${link ? '?link=1' : ''}`);
  return Promise.resolve(null);
}

/** The server itself sets and clears the session cookie. */
export const askAccount = askServer;
