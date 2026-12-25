/**
 * The table, a shared hand, the hand of the day, a planned evening and the shop are files of their own, so the start page loads only what it shows. A deploy replaces these
 * files under new names: a page that was open before asks for one that no longer exists. Then one reload brings the
 * new version. If the file is missing again, the error page takes over (ErrorBoundary).
 */

const RELOADED_AT = 'poker_part_reload_at';
const ONE_RELOAD_PER_MS = 60_000;

/** True when a reload is worth it: none happened just now. Without a session memory never, that could loop. */
export function claimReload(storage: Pick<Storage, 'getItem' | 'setItem'>, now: number): boolean {
  try {
    if (now - Number(storage.getItem(RELOADED_AT) ?? 0) < ONE_RELOAD_PER_MS) return false;
    storage.setItem(RELOADED_AT, String(now));
    return storage.getItem(RELOADED_AT) === String(now);
  } catch {
    return false;
  }
}

/** For `lazy`: a part that is already here appears at once. A real promise would show the waiting page for 300 ms. */
const atOnce = <T>(value: T): Promise<T> => ({ then: (done: (value: T) => unknown) => done(value) }) as unknown as Promise<T>;

function part<T>(load: () => Promise<T>) {
  let here: T | null = null;
  const fetchPart = async () => (here = await load());
  return {
    /** Fetches it in the background. A failure only counts when the part is really needed. */
    preload: () => void fetchPart().catch(() => undefined),
    open: (): Promise<T> =>
      here
        ? atOnce(here)
        : fetchPart().catch((error: unknown) => {
            // Without a connection a reload would replace the page by the browser's own error.
            if (!navigator.onLine || !claimReload(window.sessionStorage, Date.now())) throw error;
            window.location.reload();
            return new Promise<T>(() => undefined);
          }),
  };
}

export const roomPart = part(() => import('../components/hud/RoomShell'));
export const handPart = part(() => import('../components/replay/ReplayPage'));
export const dailyPart = part(() => import('../components/replay/DailyPage'));
export const eveningPart = part(() => import('../components/evening/EveningPage'));
export const shopPart = part(() => import('../components/lobby/CosmeticShopView'));

export function afterPageLoad(run: () => void): () => void {
  if (document.readyState === 'complete') {
    run();
    return () => undefined;
  }
  window.addEventListener('load', run, { once: true });
  return () => window.removeEventListener('load', run);
}
