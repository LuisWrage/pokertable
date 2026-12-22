import { useEffect, useLayoutEffect, useState } from 'react';

/** Date.now(), kept up to date every `intervalMs` while `active`. */
export function useNow(active: boolean, intervalMs = 250): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [active, intervalMs]);
  return now;
}

/** Date.now(), kept up to date until `deadline` has passed. Without a countdown on the screen nothing renders again. */
export function useNowUntil(deadline: number, intervalMs = 250): number {
  const [now, setNow] = useState(() => Date.now());
  const running = deadline > now;
  // Before the paint: `now` stood still until this countdown began, the first number would be too large.
  useLayoutEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [running, intervalMs]);
  return now;
}
