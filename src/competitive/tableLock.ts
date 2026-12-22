/**
 * Who plays at a competitive table: every tab that sits there holds a shared browser lock on it, from before the
 * buy-in leaves the bankroll until the table page closes. A lobby in another tab only settles a table nobody holds.
 */
const claims = new Map<string, { granted: Promise<void>; release: () => void }>();

const lockName = (room: string) => `pokerclub:table:${room}`;

/** Holds the table for this tab. Calling it again keeps the claim that is already there. */
export function claimTable(room: string): Promise<void> {
  const claim = claims.get(room);
  if (claim) return claim.granted;
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  const granted = new Promise<void>((resolve) => {
    // Plain http (a phone testing against the dev server) has no locks: one tab is assumed there.
    if (!navigator.locks) return resolve();
    void navigator.locks.request(lockName(room), { mode: 'shared' }, () => {
      resolve();
      return released;
    });
  });
  claims.set(room, { granted, release });
  return granted;
}

export function releaseTable(room: string): void {
  claims.get(room)?.release();
  claims.delete(room);
}

/** Runs `work` as soon as no tab holds the table. `onHeld` tells that one does right now. */
export async function whenTableIsFree(room: string, signal: AbortSignal, onHeld: () => void, work: () => Promise<void>): Promise<void> {
  if (!navigator.locks) return work();
  const free = await navigator.locks.request(lockName(room), { ifAvailable: true }, async (lock) => {
    if (lock) await work();
    return !!lock;
  });
  if (free || signal.aborted) return;
  onHeld();
  try {
    await navigator.locks.request(lockName(room), { signal }, work);
  } catch (err) {
    if (!signal.aborted) throw err;
  }
}
