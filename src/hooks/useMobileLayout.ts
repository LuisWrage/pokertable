import { useEffect, useState } from 'react';
import type { TableLayoutMode } from '../utils/actionSession';
import { tableLayoutMode } from '../utils/tableLayoutMode';

/**
 * Phone detection for the dedicated mobile layout (portrait table, thumb dock, slim HUD).
 * Desktop viewports (fine pointer and wider than 820px) never count as mobile, so the desktop layout stays as it is.
 */
export type MobileOrientation = 'portrait' | 'landscape';

export interface MobileLayout {
  isMobile: boolean;
  orientation: MobileOrientation;
  /** Installed PWA (display-mode standalone), iOS home-screen web app or an active Fullscreen API element. */
  isStandalone: boolean;
  /** The Fullscreen API exists here (Android Chrome yes, iPhone Safari no). */
  canRequestFullscreen: boolean;
  /** Fullscreen API element is active right now. */
  isFullscreen: boolean;
}

/** Plain inputs of the detection, so the rules can be tested without a browser. */
export interface ViewportEnv {
  width: number;
  height: number;
  coarse: boolean;
  standaloneDisplay?: boolean;
  iosStandalone?: boolean;
  fullscreen?: boolean;
  fullscreenApi?: boolean;
}

export const MOBILE_MAX_WIDTH = 820;
export const MOBILE_NARROW_WIDTH = 680;
export const MOBILE_FLAT_HEIGHT = 520;

/**
 * `isMobile`: (width <= 820 and coarse pointer) or width <= 680 or (height <= 520 and coarse pointer).
 * `orientation`: portrait when the viewport is taller than wide.
 */
export function detectMobileLayout(env: ViewportEnv): MobileLayout {
  const isMobile =
    (env.width <= MOBILE_MAX_WIDTH && env.coarse) ||
    env.width <= MOBILE_NARROW_WIDTH ||
    (env.height <= MOBILE_FLAT_HEIGHT && env.coarse);
  const isFullscreen = !!env.fullscreen;
  return {
    isMobile,
    orientation: env.height >= env.width ? 'portrait' : 'landscape',
    isStandalone: !!env.standaloneDisplay || !!env.iosStandalone || isFullscreen,
    canRequestFullscreen: !!env.fullscreenApi,
    isFullscreen,
  };
}

function readEnv(): ViewportEnv {
  if (typeof window === 'undefined') return { width: 1440, height: 900, coarse: false };
  const mq = (q: string) => typeof window.matchMedia === 'function' && window.matchMedia(q).matches;
  const doc = document as Document & { webkitFullscreenElement?: Element | null };
  const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  return {
    width: window.innerWidth,
    height: window.innerHeight,
    coarse: mq('(pointer: coarse)'),
    standaloneDisplay: mq('(display-mode: standalone)') || mq('(display-mode: fullscreen)'),
    iosStandalone: (navigator as Navigator & { standalone?: boolean }).standalone === true,
    fullscreen: !!(document.fullscreenElement || doc.webkitFullscreenElement),
    fullscreenApi: Boolean(root.requestFullscreen || root.webkitRequestFullscreen) && document.fullscreenEnabled !== false,
  };
}

function same(a: MobileLayout, b: MobileLayout): boolean {
  return (
    a.isMobile === b.isMobile &&
    a.orientation === b.orientation &&
    a.isStandalone === b.isStandalone &&
    a.canRequestFullscreen === b.canRequestFullscreen &&
    a.isFullscreen === b.isFullscreen
  );
}

/** Reactive on resize, orientationchange, matchMedia (pointer / display-mode) and fullscreenchange. */
export function useMobileLayout(): MobileLayout {
  const [layout, setLayout] = useState<MobileLayout>(() => detectMobileLayout(readEnv()));
  useEffect(() => {
    const update = () => setLayout((cur) => {
      const next = detectMobileLayout(readEnv());
      return same(cur, next) ? cur : next;
    });
    update();
    const queries = ['(pointer: coarse)', '(display-mode: standalone)', '(orientation: portrait)'].map((q) => window.matchMedia(q));
    for (const q of queries) q.addEventListener('change', update);
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    document.addEventListener('fullscreenchange', update);
    document.addEventListener('webkitfullscreenchange', update);
    return () => {
      for (const q of queries) q.removeEventListener('change', update);
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      document.removeEventListener('fullscreenchange', update);
      document.removeEventListener('webkitfullscreenchange', update);
    };
  }, []);
  return layout;
}

/** One tap: enter or leave the Fullscreen API (Android hides the tab strip and the navigation bar). */
export function toggleFullscreen(): void {
  const doc = document as Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void };
  const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  if (document.fullscreenElement || doc.webkitFullscreenElement) {
    if (document.exitFullscreen) void document.exitFullscreen().catch(() => {});
    else doc.webkitExitFullscreen?.();
    return;
  }
  if (root.requestFullscreen) void root.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  else root.webkitRequestFullscreen?.();
}

/**
 * Layout family of the table screen for the current viewport (see utils/tableLayoutMode.ts). Re-evaluated on
 * resize, rotation and pointer changes; the returned value only changes when the family changes.
 */
export function useTableLayoutMode(maxSeats: number): TableLayoutMode {
  const read = () => {
    const env = readEnv();
    return tableLayoutMode({ width: env.width, height: env.height, coarse: env.coarse }, maxSeats);
  };
  const [mode, setMode] = useState<TableLayoutMode>(read);
  useEffect(() => {
    const update = () => setMode(read());
    update();
    const queries = ['(pointer: coarse)', '(orientation: portrait)'].map((q) => window.matchMedia(q));
    for (const q of queries) q.addEventListener('change', update);
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    window.visualViewport?.addEventListener('resize', update);
    return () => {
      for (const q of queries) q.removeEventListener('change', update);
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      window.visualViewport?.removeEventListener('resize', update);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maxSeats]);
  return mode;
}
