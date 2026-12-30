import { askAccount, signIn } from '#platform/account';
import { useSyncExternalStore } from 'react';
import { matchPlayerId } from '../competitive/matchClient';
import { getLoadout, setLoadout, subscribeLoadout } from '../cosmetics/loadoutStore';
import { progress } from '../croupier/introProgress';
import { readProfile, updateProfile } from '../hooks/useCompetitiveProfile';
import { pushBelongsTo } from '../push/pushStore';
import { NAME_KEY } from '../room/roomSession';
import { deviceStore } from '../utils/browserStorage';
import { createAccountSync, type AccountState, type ProviderId, type ReturnResult } from './accountSync';

export type { ProviderId, ReturnResult } from './accountSync';

/**
 * The account of this page (rules in accountSync.ts). The session is an HttpOnly cookie, in the iOS app a key in the
 * keychain; this module sees neither.
 *
 * Coming back to the website from Google / Discord the URL carries `?konto=<result>`.
 */
const RESULTS: readonly ReturnResult[] = ['neu', 'angemeldet', 'verbunden', 'abgebrochen', 'vergeben', 'fehler', 'aus', 'abgemeldet'];

function takeReturnResult(): ReturnResult | null {
  const url = new URL(window.location.href);
  const r = url.searchParams.get('konto');
  if (r === null) return null;
  url.searchParams.delete('konto');
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  return RESULTS.find((known) => known === r) ?? 'fehler';
}

/** Equip clicks come in bursts (sticker tray): one write after they settle. */
const SETTLE_MS = 600;

const sync = createAccountSync({
  ask: askAccount,
  storage: deviceStore,
  device: {
    readLoadout: getLoadout,
    writeLoadout: setLoadout,
    writeName(name) {
      deviceStore.setItem(NAME_KEY, name);
      updateProfile((p) => (p.displayName === name ? p : { ...p, displayName: name }));
    },
    readIntro: progress.get,
    learnIntro: progress.learn,
    guest() {
      const profile = readProfile();
      return {
        matchId: matchPlayerId(),
        competitiveId: profile.playerId,
        name: deviceStore.getItem(NAME_KEY) ?? profile.displayName,
        loadout: getLoadout(),
        profile,
      };
    },
  },
});

let started = false;

/** The first screen that shows the account asks the server; from then on every change is written back. */
function subscribe(fn: () => void): () => void {
  if (!started) {
    started = true;
    let settle: ReturnType<typeof setTimeout> | undefined;
    const saveSoon = () => {
      clearTimeout(settle);
      settle = setTimeout(() => void sync.save(), SETTLE_MS);
    };
    subscribeLoadout(saveSoon);
    progress.subscribe(saveSoon);
    sync.subscribe(() => void pushBelongsTo(sync.get()));
    void sync.load(takeReturnResult());
  }
  return sync.subscribe(fn);
}

/** Until the server has said who is here (or did not answer), on a screen that asked: what stands there depends on it. */
export const accountKnown = (): Promise<void> =>
  new Promise((done) => {
    const known = () => !started || sync.get().status !== 'loading';
    if (known()) return done();
    const stop = sync.subscribe(() => {
      if (!known()) return;
      stop();
      done();
    });
  });

export const useAccount = (): AccountState => useSyncExternalStore(subscribe, sync.get, sync.get);

/** On the website the page leaves for the provider, in the app the answer comes back here. */
export function signInWith(provider: ProviderId, link = false): void {
  void signIn(provider, link).then((result) => result && sync.load(result));
}

export const renameAccount = (name: string) => sync.rename(name);
export const clearReturned = () => sync.shown();
/** Asks again who is signed in: another tab may have changed it. */
export const checkAccount = () => sync.load();
export const signOut = () => sync.signOut();
export const deleteAccount = () => sync.remove();
