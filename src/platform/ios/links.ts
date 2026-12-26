/**
 * Links that open the app: `pokerclub://room/<code>`, the same address on the website, and a tap on a notification. The
 * plugins keep what arrives until somebody listens, so this holds for the link that started the app as well.
 */
import { App } from '@capacitor/app';
import { PushNotifications } from '@capacitor/push-notifications';
import { APP_SCHEME } from '../../../shared/app/contract';
import { parseRoute } from '../../hooks/useRoute';
import { site } from './server';

/** The page behind a link, null when it leads to none of ours. */
export function pathOfLink(link: string, home = site()): string | null {
  if (!URL.canParse(link)) return null;
  const { protocol, host, origin, pathname } = new URL(link);
  const path = protocol === `${APP_SCHEME}:` ? `/${host}${pathname}` : origin === home ? pathname : null;
  return path && parseRoute(path).name !== 'lobby' ? path : null;
}

export function onLink(open: (path: string) => void): () => void {
  const follow = (link: string) => {
    const path = pathOfLink(link);
    if (path) open(path);
  };
  const listening = [
    App.addListener('appUrlOpen', ({ url }) => follow(url)),
    PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
      const { path } = (notification.data ?? {}) as { path?: unknown };
      if (typeof path === 'string') follow(site() + path);
    }),
  ];
  return () => listening.forEach((l) => void l.then((handle) => handle.remove()));
}
