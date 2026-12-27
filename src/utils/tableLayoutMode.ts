import { clamp } from '../components/common/game';
import { layoutFor } from '../components/table/layout';
import type { TableLayoutMode } from './actionSession';

/**
 * Which of the three table layouts a viewport gets. Decided from the usable width AND height (plus the pointer
 * for the tablet range), never from a device list:
 *
 *   - portrait:  taller than wide and narrow (phone upright, narrow window): portrait table + thumb dock.
 *   - landscape: wide and short (phone on its side): the action column is docked right, its real width is reserved
 *                and the table takes the rest; ranking and settings move into the menu.
 *   - column:    a larger window where the floating desktop console would lie on a seat (e.g. a 9-handed table
 *                at 1366 x 768): the desktop screen with the same docked action column.
 *   - desktop:   the floating bottom-right console, only where its rectangle clears every seat, card and bet.
 */

export interface LayoutEnv {
  width: number;
  height: number;
  coarse: boolean;
}

/** Up to this width an upright viewport is a phone (any pointer). */
export const PORTRAIT_MAX_WIDTH = 680;
/** Upright touch tablets up to this width keep the phone layout as well. */
const PORTRAIT_TOUCH_MAX_WIDTH = 900;
/** From this height / width ratio on, an upright window up to PORTRAIT_TOUCH_MAX_WIDTH is upright for a mouse too. */
const UPRIGHT_MIN_RATIO = 1.2;
/** A viewport this short never has room for the floating console. */
export const FLAT_MAX_HEIGHT = 520;

/**
 * The bar bottom right (actionConsole.css .kyoto-action-dock): amount controls in one line, the time, the buttons. Its
 * width follows the window; below `oneLine` the quick sizes take a line of their own.
 */
export const CONSOLE = { w: (width: number) => clamp(width * 0.43, 376, 680), oneLine: 540, h: 116, hTwoLines: 160, right: 22, bottom: 20 } as const;
/**
 * Stool radius with its rim (cqw of the stage) and the reach of cards / chips around an anchor. The bar only shows on
 * the own turn, when no other stool wears the wider turn ring.
 */
const STOOL_R = 3.6;
const ITEM_R = 2.6;
const AIR_PX = 2;

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function hits(a: Rect, b: Rect): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/**
 * True when the floating console (bottom right) misses every stool, hole card, stack and bet of a `maxSeats` table
 * in a `width` x `height` viewport. The stage is the centred 16:9 box of table.css.
 */
export function desktopConsoleFits(width: number, height: number, maxSeats: number): boolean {
  const stageW = Math.min(width, (height * 16) / 9);
  const stageH = (stageW * 9) / 16;
  const ox = (width - stageW) / 2;
  const oy = (height - stageH) / 2;
  const cqw = stageW / 100;
  const w = Math.min(CONSOLE.w(width), width - 2 * CONSOLE.right);
  const box: Rect = {
    left: width - CONSOLE.right - w - AIR_PX,
    top: height - CONSOLE.bottom - (w < CONSOLE.oneLine ? CONSOLE.hTwoLines : CONSOLE.h) - AIR_PX,
    right: width,
    bottom: height,
  };
  const around = (p: { x: number; y: number }, r: number): Rect => {
    const cx = ox + (p.x / 100) * stageW;
    const cy = oy + (p.y / 100) * stageH;
    return { left: cx - r * cqw, right: cx + r * cqw, top: cy - r * cqw, bottom: cy + r * cqw };
  };
  // A stool is round: it only collides where the circle itself reaches into the console, not its bounding box
  // (a 9-handed table at 1920 x 1080 passes the console corner diagonally with room to spare).
  const stoolHits = (p: { x: number; y: number }): boolean => {
    const cx = ox + (p.x / 100) * stageW;
    const cy = oy + (p.y / 100) * stageH;
    const nx = Math.max(box.left, Math.min(cx, box.right));
    const ny = Math.max(box.top, Math.min(cy, box.bottom));
    return Math.hypot(cx - nx, cy - ny) < STOOL_R * cqw;
  };
  for (const slot of layoutFor(maxSeats)) {
    if (stoolHits(slot.stool)) return false;
    for (const p of [slot.cards, slot.betChips, slot.stackChips]) if (hits(around(p, ITEM_R), box)) return false;
  }
  return true;
}

export function tableLayoutMode(env: LayoutEnv, maxSeats = 9): TableLayoutMode {
  const upright = env.height >= env.width;
  if (upright && (env.width <= PORTRAIT_MAX_WIDTH || (env.coarse && env.width <= PORTRAIT_TOUCH_MAX_WIDTH))) return 'portrait';
  // A clearly upright mouse window in the tablet range (e.g. 768 x 1024): the 16:9 table would be a small oval
  // between two large empty areas. It gets the upright table as well; the pointer does not matter for that.
  if (upright && env.width <= PORTRAIT_TOUCH_MAX_WIDTH && env.height / env.width >= UPRIGHT_MIN_RATIO) return 'portrait';
  if (!upright && env.height <= FLAT_MAX_HEIGHT) return 'landscape';
  // Touch (tablet on its side, large upright tablet): the floating console is built for a mouse (26px quick
  // sizes). Fingers get the docked column with its 44px targets.
  if (env.coarse) return 'column';
  // A mouse window: the console floats bottom right wherever it clears every seat.
  return desktopConsoleFits(env.width, env.height, maxSeats) ? 'desktop' : 'column';
}
