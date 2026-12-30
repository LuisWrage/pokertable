/**
 * The table, a shared hand, a planned evening, the reading views of the lobby and the windows over it are files of
 * their own, so the start page loads only what it shows. framer-motion comes with the first of them that needs it: no
 * file of the start page may import it (scripts/qa/app-parts.mjs). A deploy replaces these files under new names: a page that was open before asks for one that no longer exists. Then one reload brings the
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
export const eveningPart = part(() => import('../components/evening/EveningPage'));
export const shopPart = part(() => import('../components/lobby/CosmeticShopView'));
export const rankingPart = part(() => import('../components/competitive/SeasonLeaderboard'));
export const challengesPart = part(() => import('../components/challenges/ChallengesView'));
export const friendsPart = part(() => import('../components/social/FriendsView'));
export const accountPart = part(() => import('../components/lobby/AccountSheet'));
export const playerPart = part(() => import('../components/social/PlayerWindow'));
export const linkPart = part(() => import('../components/common/LinkQuestion'));

/** The page is busy again and again: later than this nothing waits for a quiet moment. */
const QUIET_WITHIN_MS = 1000;
/** iOS knows no quiet moment: there this long after the page has loaded. */
const QUIET_AFTER_MS = 200;

/** Once the page has loaded and has nothing else to do. */
export function whenQuiet(run: () => void): () => void {
  let stop = () => window.removeEventListener('load', wait);
  function wait() {
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(run, { timeout: QUIET_WITHIN_MS });
      stop = () => window.cancelIdleCallback(id);
    } else {
      const id = window.setTimeout(run, QUIET_AFTER_MS);
      stop = () => window.clearTimeout(id);
    }
  }
  if (document.readyState === 'complete') wait();
  else window.addEventListener('load', wait, { once: true });
  return () => stop();
}
