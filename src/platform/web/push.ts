/** Web Push: the browser's own subscription, which the server needs to reach a closed page (worker/push.ts, public/push.js). */
import type { PushWants } from '../../../shared/push/types';
import { askServer } from '../../utils/ownServer';
import type { PushDevice } from '../types';

const WORKER = '/push.js';

async function subscription(): Promise<PushSubscription | null> {
  const worker = await navigator.serviceWorker.register(WORKER);
  await navigator.serviceWorker.ready;
  const known = await worker.pushManager.getSubscription();
  if (known) return known;
  const answer = await askServer('/api/push');
  if (answer.kind !== 'ok') return null;
  return worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: (answer.body as { key: string }).key });
}

export const pushDevice: PushDevice = {
  hint: {
    open: null,
    home: 'Auf dem iPhone geht das, sobald Poker Club auf dem Home-Bildschirm liegt: in Safari auf „Teilen“ tippen, dann „Zum Home-Bildschirm“.',
    blocked: 'Dein Browser blockiert Benachrichtigungen für Poker Club. In seinen Einstellungen kannst du sie erlauben.',
    none: 'Dieser Browser kann keine Benachrichtigungen zeigen.',
  },
  renews: false,
  way() {
    if (!('serviceWorker' in navigator)) return 'none';
    if (!('PushManager' in window) || !('Notification' in window)) return /iPhone|iPad/.test(navigator.userAgent) ? 'home' : 'none';
    return Notification.permission === 'denied' ? 'blocked' : 'open';
  },
  onChange: () => undefined,
  allowed: () => Notification.permission === 'granted',
  ask: async () => (await Notification.requestPermission()) === 'granted',
  async register(wants: PushWants, visitor: string) {
    const sub = await subscription();
    if (!sub) return false;
    const { endpoint, keys } = sub.toJSON();
    const answer = await askServer('/api/push', { method: 'PUT', body: { endpoint, p256dh: keys?.p256dh, auth: keys?.auth, wants, visitor } });
    return answer.kind === 'ok';
  },
  async forget() {
    const sub = await (await navigator.serviceWorker.getRegistration(WORKER))?.pushManager.getSubscription();
    if (!sub) return;
    await askServer('/api/push', { method: 'DELETE', body: { endpoint: sub.endpoint } });
    await sub.unsubscribe();
  },
};
