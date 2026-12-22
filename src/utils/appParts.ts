/**
 * The table and the shop are files of their own, so the start page loads only what it shows. A deploy replaces these
 * files under new names: a page that was open before asks for one that no longer exists. Then one reload brings the
 * new version. If the file is missing again, the error page takes over (ErrorBoundary).
 */
const loadRoom = () => import('../components/hud/RoomShell');
const loadShop = () => import('../components/lobby/CosmeticShopView');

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

function orReload<T>(load: () => Promise<T>): () => Promise<T> {
  return () =>
    load().catch((error: unknown) => {
      if (!claimReload(window.sessionStorage, Date.now())) throw error;
      window.location.reload();
      return new Promise<T>(() => undefined);
    });
}

export const openRoom = orReload(loadRoom);
export const openShop = orReload(loadShop);

/** Fetches both in the background once the page itself stands, so taking a seat never waits. A failure shows later. */
export function preloadParts(): void {
  for (const load of [loadRoom, loadShop]) load().catch(() => undefined);
}

export function afterPageLoad(run: () => void): () => void {
  if (document.readyState === 'complete') {
    run();
    return () => undefined;
  }
  window.addEventListener('load', run, { once: true });
  return () => window.removeEventListener('load', run);
}
