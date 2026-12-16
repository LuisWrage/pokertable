/**
 * On-screen keyboard: iOS Safari lays the keyboard over the page without changing the layout viewport, so a
 * dialog centred in `100dvh` can end up under the keys. While a keyboard is open, `--vv-h` / `--vv-top` describe
 * the part of the screen that is really visible; dialogs centre themselves in it (see `.hud-modal-scrim`).
 * Without a keyboard both variables are removed and the plain `dvh` layout applies.
 */
export interface ViewportProbe {
  innerHeight: number;
  vvHeight: number;
  vvOffsetTop: number;
  vvScale: number;
}

/** Height a keyboard takes before we treat the visual viewport as "covered" (browser bars move far less). */
export const KEYBOARD_MIN_PX = 120;

/** The visible box while a keyboard is open, or null (no keyboard, or the user pinch-zoomed the page). */
export function visibleBox(p: ViewportProbe): { top: number; height: number } | null {
  if (Math.abs(p.vvScale - 1) > 0.01) return null;
  if (p.innerHeight - p.vvHeight < KEYBOARD_MIN_PX) return null;
  return { top: Math.max(0, Math.round(p.vvOffsetTop)), height: Math.round(p.vvHeight) };
}

/** Keeps `--vv-h` and `--vv-top` on <html> in step with the visual viewport. Returns the cleanup. */
export function installVisualViewportVars(win: Window = window): () => void {
  const vv = win.visualViewport;
  const root = win.document.documentElement;
  if (!vv) return () => {};
  const apply = () => {
    const box = visibleBox({ innerHeight: win.innerHeight, vvHeight: vv.height, vvOffsetTop: vv.offsetTop, vvScale: vv.scale });
    if (box) {
      root.style.setProperty('--vv-h', `${box.height}px`);
      root.style.setProperty('--vv-top', `${box.top}px`);
    } else {
      root.style.removeProperty('--vv-h');
      root.style.removeProperty('--vv-top');
    }
  };
  apply();
  vv.addEventListener('resize', apply);
  vv.addEventListener('scroll', apply);
  return () => {
    vv.removeEventListener('resize', apply);
    vv.removeEventListener('scroll', apply);
    root.style.removeProperty('--vv-h');
    root.style.removeProperty('--vv-top');
  };
}
