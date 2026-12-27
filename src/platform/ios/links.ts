/**
 * Links that open the app: `pokerclub://room/<code>`, the same address on the website, a tap on a notification, and
 * the site's own addresses on the pages. The plugins keep what arrives until somebody listens, so this holds for the link
 * that started the app as well.
 */
import { App } from '@capacitor/app';
import { PushNotifications } from '@capacitor/push-notifications';
import { APP_SCHEME } from '../../../shared/app/contract';
import { parseRoute } from '../../hooks/useRoute';
import { site } from './server';

/** The page behind a link, null when it leads to none of ours. */
export function pathOfLink(link: string, home = site()): string | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  const { protocol, host, origin, pathname } = url;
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
  // The site's own addresses inside the app's pages: iOS would show them in Safari and send the app to the background.
  const tapped = (e: MouseEvent) => {
    const link = e.target instanceof Element ? e.target.closest('a')?.href : undefined;
    if (!link || !pathOfLink(link)) return;
    e.preventDefault();
    follow(link);
  };
  document.addEventListener('click', tapped);
  return () => {
    listening.forEach((l) => void l.then((handle) => handle.remove()));
    document.removeEventListener('click', tapped);
  };
}
