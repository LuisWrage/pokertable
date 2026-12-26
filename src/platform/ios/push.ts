/** Notifications of the app through Apple (worker/apns.ts). Nothing to see of it until the build and the server both can. */
import { PushNotifications, type PermissionStatus } from '@capacitor/push-notifications';
import type { PushWants } from '../../../shared/push/types';
import { askServer } from '../../utils/ownServer';
import type { PushDevice, PushWay } from '../types';
import { PokerClub } from './pokerClub';

let way: PushWay = 'none';
let allowed = false;
let sandbox = false;

function take({ receive }: PermissionStatus): boolean {
  way = receive === 'denied' ? 'blocked' : 'open';
  allowed = receive === 'granted';
  return allowed;
}

async function look(): Promise<void> {
  if (way === 'none') {
    const features = await PokerClub.features();
    if (!features.push) return;
    const answer = await askServer('/api/push/app');
    if (answer.kind !== 'ok' || !(answer.body as { on: boolean }).on) return;
    sandbox = features.sandbox;
  }
  take(await PushNotifications.checkPermissions());
}

const PATIENCE_MS = 15_000;

/** The address of this iPhone at Apple. It may be another one after every start of the app. */
async function deviceToken(): Promise<string> {
  let heard: (token: string | null) => void = () => undefined;
  const token = new Promise<string | null>((done) => (heard = done));
  const listening = await Promise.all([
    PushNotifications.addListener('registration', ({ value }) => heard(value)),
    PushNotifications.addListener('registrationError', () => heard(null)),
  ]);
  const timer = setTimeout(() => heard(null), PATIENCE_MS);
  try {
    await PushNotifications.register();
    const value = await token;
    if (!value) throw new Error('no device token');
    return value;
  } finally {
    clearTimeout(timer);
    for (const handle of listening) void handle.remove();
  }
}

export const pushDevice: PushDevice = {
  hint: {
    open: null,
    home: null,
    blocked: 'Mitteilungen von Poker Club sind ausgeschaltet. In den Einstellungen deines iPhones kannst du sie erlauben.',
    none: null,
  },
  renews: true,
  way: () => way,
  onChange(fn) {
    const again = () => {
      if (document.visibilityState !== 'visible') return;
      const before = `${way} ${allowed}`;
      look().then(() => `${way} ${allowed}` !== before && fn(), () => undefined);
    };
    // The player may have been in the settings of the iPhone.
    document.addEventListener('visibilitychange', again);
    again();
  },
  allowed: () => allowed,
  ask: async () => take(await PushNotifications.requestPermissions()),
  async register(wants: PushWants, visitor: string) {
    const answer = await askServer('/api/push/app', { method: 'PUT', body: { token: await deviceToken(), sandbox, wants, visitor } });
    return answer.kind === 'ok';
  },
  async forget() {
    await askServer('/api/push/app', { method: 'DELETE', body: { token: await deviceToken() } });
    await PushNotifications.unregister();
  },
};
