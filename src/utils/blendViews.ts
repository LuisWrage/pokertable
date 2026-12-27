import { flushSync } from 'react-dom';

/** The next view is waited for this long at most, so its pictures do not come in one after the other. */
const PATIENCE_MS = 250;

/**
 * From one view to the next on the floor that both stand on: what stood there fades, then the next comes (::view-transition
 * in styles/base.css). `go` draws the next view. A browser that cannot do it shows the next one at once.
 */
export function blendViews(go: () => void): void {
  if (!document.startViewTransition) {
    go();
    return;
  }
  const blend = document.startViewTransition(async () => {
    flushSync(go);
    const drawn = Promise.allSettled([...document.images].map((picture) => picture.decode()));
    await Promise.race([drawn, new Promise((done) => setTimeout(done, PATIENCE_MS))]);
  });
  // Skipped (a page in the background): the next view stands there all the same.
  blend.ready.catch(() => undefined);
}
