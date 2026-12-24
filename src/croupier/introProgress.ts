import { useSyncExternalStore } from 'react';
import { readProfile } from '../hooks/useCompetitiveProfile';
import { NAME_KEY } from '../room/roomSession';
import { deviceStore, readObject, type KeyValueStorage } from '../utils/browserStorage';
import { readRecentRooms } from '../utils/recentRooms';
import { INTRO_HANDS, mergeIntro, sameIntro, type IntroProgress } from '../../shared/croupier/intro';
import type { LessonId } from './lessons';

/**
 * What this device knows about a player who is learning the game. How far they are (intro.ts) also goes to the
 * account of whoever has one (account/accountSync.ts); what was explained and the switch stay here.
 */
export interface CroupierProgress extends IntroProgress {
  /** What he has explained already. */
  seen: LessonId[];
  /** Switch in the menu. */
  on: boolean;
}

const KEY = 'pokerclub:croupier';

/** `playedBefore` decides once, on a device that has no record yet. */
export function createProgress(storage: KeyValueStorage, playedBefore: () => boolean) {
  let current: CroupierProgress | null = null;
  const listeners = new Set<() => void>();

  const read = (): CroupierProgress | null => {
    const stored = readObject<CroupierProgress>(storage, KEY, (p) => typeof p.hands === 'number' && Array.isArray(p.seen));
    if (!stored) return null;
    const hands = Math.min(INTRO_HANDS, Math.max(0, Math.floor(stored.hands) || 0));
    return { hands, understood: stored.understood === true, seen: stored.seen, on: stored.on !== false };
  };
  const get = (): CroupierProgress => {
    if (current) return current;
    current = read();
    if (current) return current;
    current = { hands: playedBefore() ? INTRO_HANDS : 0, understood: false, seen: [], on: true };
    storage.setItem(KEY, JSON.stringify(current));
    return current;
  };
  const set = (patch: Partial<CroupierProgress>) => {
    current = { ...get(), ...patch };
    storage.setItem(KEY, JSON.stringify(current));
    for (const l of listeners) l();
  };
  /** Another tab may have learned something since. */
  const refresh = () => {
    current = read() ?? get();
    for (const l of listeners) l();
  };

  return {
    get,
    refresh,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    handPlayed: () => {
      if (get().hands < INTRO_HANDS) set({ hands: get().hands + 1 });
    },
    understood: () => {
      if (!get().understood) set({ understood: true });
    },
    explained: (id: LessonId) => {
      if (!get().seen.includes(id)) set({ seen: [...get().seen, id] });
    },
    /** The clock ran out in the middle of it: it is explained again. */
    forget: (ids: readonly LessonId[]) => {
      const seen = get().seen.filter((id) => !ids.includes(id));
      if (seen.length !== get().seen.length) set({ seen });
    },
    switchOn: (on: boolean) => set({ on }),
    /** What another device of this account knows. */
    learn: (other: IntroProgress) => {
      const merged = mergeIntro(get(), other);
      if (!sameIntro(merged, get())) set(merged);
    },
  };
}

/** A name, a table of friends or a ranked match on this device: this is nobody's first visit. */
const playedBefore = () => !!deviceStore.getItem(NAME_KEY)?.trim() || readRecentRooms(1).length > 0 || readProfile().handsPlayed > 0;

export const progress = createProgress(deviceStore, playedBefore);
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === KEY) progress.refresh(); });
export const useCroupierProgress = (): CroupierProgress => useSyncExternalStore(progress.subscribe, progress.get, progress.get);
