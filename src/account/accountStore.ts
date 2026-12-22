import { useSyncExternalStore } from 'react';
import { matchPlayerId } from '../competitive/matchClient';
import { getLoadout, setLoadout, subscribeLoadout } from '../cosmetics/loadoutStore';
import { readProfile, updateProfile } from '../hooks/useCompetitiveProfile';
import { NAME_KEY } from '../room/roomSession';
import { deviceStore } from '../utils/browserStorage';
import { askServer } from '../utils/ownServer';
import { createAccountSync, type AccountState, type ProviderId, type ReturnResult } from './accountSync';

export type { ProviderId, ReturnResult } from './accountSync';

/**
 * The account of this page (rules in accountSync.ts). The session is an HttpOnly cookie; this module never sees it.
 *
 * Coming back from Google / Discord the URL carries `?konto=<result>`.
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

let sync: ReturnType<typeof createAccountSync> | null = null;

/** Equip clicks come in bursts (sticker tray): one write after they settle. */
const SETTLE_MS = 600;

function accountSync() {
  if (sync) return sync;
  const started = createAccountSync({
    ask: askServer,
    storage: deviceStore,
    cameBack: takeReturnResult(),
    device: {
      readLoadout: getLoadout,
      writeLoadout: setLoadout,
      writeName(name) {
        deviceStore.setItem(NAME_KEY, name);
        updateProfile((p) => (p.displayName === name ? p : { ...p, displayName: name }));
      },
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
  sync = started;
  let settle: ReturnType<typeof setTimeout> | undefined;
  subscribeLoadout(() => {
    clearTimeout(settle);
    settle = setTimeout(() => void started.save(), SETTLE_MS);
  });
  void started.load();
  return started;
}

export function useAccount(): AccountState {
  const account = accountSync();
  return useSyncExternalStore(account.subscribe, account.get, account.get);
}

/** Full-page round trip to the provider; we come back to /?konto=<result>. */
export function signInWith(provider: ProviderId, link = false) {
  window.location.assign(`/api/account/oauth/${provider}/start${link ? '?link=1' : ''}`);
}

export const renameAccount = (name: string) => accountSync().rename(name);
export const clearReturned = () => accountSync().shown();
export const signOut = () => accountSync().signOut();
export const deleteAccount = () => accountSync().remove();
