/**
 * Notifications on this device: whether they are possible, which ones are wanted, and whom they are for. How the device is
 * reached is its own matter (platform/).
 */
import { pushDevice } from '#platform/push';
import { useSyncExternalStore } from 'react';
import { PUSH_TOPICS, type PushTopic, type PushWants } from '../../shared/push/types';
import type { AccountState } from '../account/accountSync';
import type { PushWay } from '../platform/types';
import { visitor } from '../replay/ownHands';
import { deviceStore, readObject } from '../utils/browserStorage';

export interface PushState {
  way: PushWay;
  wants: PushWants;
}

interface Kept {
  wants: PushWants;
  /** Whose devices this one was counted among: the account, or a guest. */
  as: string;
}

const KEY = 'pokerclub:push';
const NOTHING: PushWants = { invites: false, evenings: false, hands: false };
const GUEST = 'guest';

const readKept = (): Kept | null => {
  const kept = readObject<Kept>(deviceStore, KEY, (k) => typeof k.as === 'string' && !!k.wants && typeof k.wants === 'object');
  return kept && { as: kept.as, wants: Object.fromEntries(PUSH_TOPICS.map((t) => [t, kept.wants[t] === true])) as PushWants };
};

let state: PushState | null = null;
/** Null: nobody has asked the server yet. */
let who: string | null = null;
/** Whom the server has heard of since this page was opened. */
let told: string | null = null;
const listeners = new Set<() => void>();

function now(): PushState {
  const way = pushDevice.way();
  return { way, wants: way === 'open' && pushDevice.allowed() ? readKept()?.wants ?? NOTHING : NOTHING };
}
const set = (next: PushState) => {
  state = next;
  listeners.forEach((l) => l());
};
function get(): PushState {
  if (!state) {
    state = now();
    pushDevice.onChange(() => {
      set(now());
      void introduce();
    });
    // What the server could not be told last time.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void introduce();
    });
  }
  return state;
}

async function tellServer(wants: PushWants): Promise<boolean> {
  const ok = await pushDevice.register(wants, visitor());
  if (ok) deviceStore.setItem(KEY, JSON.stringify({ wants, as: who ?? GUEST } satisfies Kept));
  return ok;
}

/** Switches notifications on or off. Has to run in a tap: the device asks its own question the first time. False: it did not work. */
export async function wantPush(patch: Partial<Record<PushTopic, boolean>>): Promise<boolean> {
  const wants = { ...get().wants, ...patch };
  const before = get();
  try {
    if (!PUSH_TOPICS.some((t) => wants[t])) {
      await pushDevice.forget();
      deviceStore.removeItem(KEY);
      set({ way: pushDevice.way(), wants });
      return true;
    }
    if (!(await pushDevice.ask())) {
      set({ ...before, way: pushDevice.way() });
      return false;
    }
    set({ way: 'open', wants });
    if (await tellServer(wants)) return true;
  } catch { /* the device has no push service, or it does not answer */ }
  set(before);
  return false;
}

/** The server hears whose device this is, when that changed. */
async function introduce(): Promise<void> {
  const { way } = get();
  const kept = readKept();
  if (who === null || !kept || way !== 'open' || !pushDevice.allowed()) return;
  if (kept.as === who && (told === who || !pushDevice.renews)) return;
  const whom = who;
  try {
    if (await tellServer(kept.wants)) told = whom;
  } catch { /* the next visit tries again */ }
}

/** Whoever signs in or out on this device is the one its messages are for from now on. */
export async function pushBelongsTo({ status, account }: Pick<AccountState, 'status' | 'account'>): Promise<void> {
  if (status !== 'guest' && status !== 'signed-in') return;
  const next = account?.id ?? GUEST;
  if (next === who) return;
  who = next;
  await introduce();
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
export const usePush = (): PushState => useSyncExternalStore(subscribe, get, get);

/** Why there is nothing to switch on. Null: there is, or nobody has to know about it. */
export const PUSH_HINT = pushDevice.hint;
