/**
 * Notifications on this device: whether they are possible, which ones are wanted, and the browser's subscription, which
 * the server needs to reach a closed page (worker/push.ts, public/push.js).
 */
import { useSyncExternalStore } from 'react';
import { PUSH_TOPICS, type PushTopic, type PushWants } from '../../shared/push/types';
import type { AccountState } from '../account/accountSync';
import { visitor } from '../replay/ownHands';
import { deviceStore, readObject } from '../utils/browserStorage';
import { askServer } from '../utils/ownServer';

/** `home`: an iPhone, where only a page on the home screen may do this. `blocked`: refused in the browser's settings. */
export type PushWay = 'open' | 'home' | 'blocked' | 'none';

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
const WORKER = '/push.js';
const NOTHING: PushWants = { invites: false, evenings: false, hands: false };
const GUEST = 'guest';

const readKept = (): Kept | null => {
  const kept = readObject<Kept>(deviceStore, KEY, (k) => typeof k.as === 'string' && !!k.wants && typeof k.wants === 'object');
  return kept && { as: kept.as, wants: Object.fromEntries(PUSH_TOPICS.map((t) => [t, kept.wants[t] === true])) as PushWants };
};

function wayNow(): PushWay {
  if (!('serviceWorker' in navigator)) return 'none';
  if (!('PushManager' in window) || !('Notification' in window)) return /iPhone|iPad/.test(navigator.userAgent) ? 'home' : 'none';
  return Notification.permission === 'denied' ? 'blocked' : 'open';
}

let state: PushState | null = null;
/** Null: nobody has asked the server yet. */
let who: string | null = null;
const listeners = new Set<() => void>();
const get = (): PushState => (state ??= { way: wayNow(), wants: wayNow() === 'open' && Notification.permission === 'granted' ? readKept()?.wants ?? NOTHING : NOTHING });
const set = (next: PushState) => {
  state = next;
  listeners.forEach((l) => l());
};

async function subscription(): Promise<PushSubscription | null> {
  const worker = await navigator.serviceWorker.register(WORKER);
  await navigator.serviceWorker.ready;
  const known = await worker.pushManager.getSubscription();
  if (known) return known;
  const answer = await askServer('/api/push');
  if (answer.kind !== 'ok') return null;
  return worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: (answer.body as { key: string }).key });
}

async function tellServer(sub: PushSubscription, wants: PushWants): Promise<boolean> {
  const { endpoint, keys } = sub.toJSON();
  const answer = await askServer('/api/push', { method: 'PUT', body: { endpoint, p256dh: keys?.p256dh, auth: keys?.auth, wants, visitor: visitor() } });
  if (answer.kind === 'ok') deviceStore.setItem(KEY, JSON.stringify({ wants, as: who ?? GUEST } satisfies Kept));
  return answer.kind === 'ok';
}

/** Switches notifications on or off. Has to run in a tap: the browser asks its own question the first time. False: it did not work. */
export async function wantPush(patch: Partial<Record<PushTopic, boolean>>): Promise<boolean> {
  const wants = { ...get().wants, ...patch };
  const before = get();
  try {
    if (!PUSH_TOPICS.some((t) => wants[t])) {
      const sub = await (await navigator.serviceWorker.getRegistration(WORKER))?.pushManager.getSubscription();
      if (sub) {
        await askServer('/api/push', { method: 'DELETE', body: { endpoint: sub.endpoint } });
        await sub.unsubscribe();
      }
      deviceStore.removeItem(KEY);
      set({ way: wayNow(), wants });
      return true;
    }
    if ((await Notification.requestPermission()) !== 'granted') {
      set({ ...before, way: wayNow() });
      return false;
    }
    set({ way: 'open', wants });
    const sub = await subscription();
    if (sub && (await tellServer(sub, wants))) return true;
  } catch { /* the browser has no push service, or it does not answer */ }
  set(before);
  return false;
}

/** Whoever signs in or out on this device is the one its messages are for from now on. */
export async function pushBelongsTo({ status, account }: Pick<AccountState, 'status' | 'account'>): Promise<void> {
  if (status !== 'guest' && status !== 'signed-in') return;
  const next = account?.id ?? GUEST;
  if (next === who) return;
  who = next;
  const kept = readKept();
  if (!kept || kept.as === who || get().way !== 'open' || Notification.permission !== 'granted') return;
  try {
    const sub = await subscription();
    if (sub) await tellServer(sub, kept.wants);
  } catch { /* the next visit tries again */ }
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
export const usePush = (): PushState => useSyncExternalStore(subscribe, get, get);

/** Why there is nothing to switch on, null when there is. */
export const PUSH_HINT: Record<PushWay, string | null> = {
  open: null,
  home: 'Auf dem iPhone geht das, sobald Poker Club auf dem Home-Bildschirm liegt: in Safari auf „Teilen“ tippen, dann „Zum Home-Bildschirm“.',
  blocked: 'Dein Browser blockiert Benachrichtigungen für Poker Club. In seinen Einstellungen kannst du sie erlauben.',
  none: 'Dieser Browser kann keine Benachrichtigungen zeigen.',
};
