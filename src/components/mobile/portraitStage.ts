/** Size of the upright phone table, its room above an open row, and its anchors in the words of the shared table pieces. */
import { useLayoutEffect, useState, type CSSProperties, type RefObject } from 'react';
import {
  CARD_RATIO,
  HERO_CARD_W,
  SEAT_D,
  betChipsAt,
  toStagePct,
  type MPt,
  type MobileSlot,
  type PortraitGeometry,
} from '../../config/mobileSeatAnchors';
import { ROW_AIR_PX, ROW_GAP_PX } from '../../utils/stickerRow';
import type { BoardGeom } from '../table/BoardSlots';
import type { SlotLayout } from '../table/layout';

/** Free floor between the stage and the open amount row (px). */
const RAISE_AIR = 4;
/** The croupier stands on the edge of the dock and holds his note beside him, up to three lines high (px). */
const CROUPIER_ROOM = 154;
/** Gap between the amount row and the action buttons (px, `.m-raise` in portraitDock.css). */
const RAISE_GAP = 8;

/** Board geometry for BoardSlots in the portrait stage (deck above the board). */
export function boardGeom(g: PortraitGeometry): BoardGeom {
  return {
    centerX: g.board.cx,
    centerY: (g.board.cy / g.h) * 100,
    cardWidthPct: g.board.cardW,
    gapPct: g.board.gap,
    dealFrom: (i) => ({ x: -(i - 2) * (g.board.cardW + g.board.gap), y: -16 }),
    drop: 13,
  };
}

/** Highest sticker centre (cqw): the status line above the stage stays free. */
const STICKER_TOP = 3.6;
/** A sent sticker shows above the sender's stool, clear of name, stack and timer (the stool keeps its text). */
export const stickerSpot = (stool: { x: number; y: number }) => ({ x: stool.x, y: Math.max(STICKER_TOP, stool.y - SEAT_D / 2 - 5.8) });

/**
 * Stage-% slot for the shared chip flight rules. Opponents' chips come out from under their stool; the own chips
 * leave and return to the own stack on the cloth (roomy tables) or the spot right above the own hole cards.
 */
export function toSlotLayout(s: MobileSlot, seatIndex: number, h: number, betPerColumn: number, heroStack?: MPt): SlotLayout {
  const stool = toStagePct(s.stool, h);
  const own = heroStack ? toStagePct(heroStack, h) : s.clock === 6 ? toStagePct({ x: s.cards.x, y: s.cards.y - (HERO_CARD_W * CARD_RATIO) / 2 - 2.6 }, h) : null;
  return {
    seatIndex,
    angleDeg: 0,
    stool,
    cards: toStagePct(s.cards, h),
    betChips: toStagePct(betChipsAt(s), h),
    betPerColumn,
    stackChips: own ?? stool,
    dealerButton: toStagePct(s.dealer, h),
    emojiBubble: stool,
  };
}

/**
 * Stage size from the table zone: the full width, on a phone as on a tablet; a zone shorter than the layout needs
 * narrows the stage (keeps every anchor in proportion). Returns the stage width (px) and its height in cqw.
 */
export function useStageFit(zoneRef: RefObject<HTMLDivElement | null>, minH: number): { w: number; h: number; side: number } {
  const [fit, setFit] = useState({ w: 390, h: 187, side: 0 });
  useLayoutEffect(() => {
    const el = zoneRef.current;
    if (!el) return;
    const measure = () => {
      const zw = el.clientWidth;
      const zh = el.clientHeight;
      if (zw <= 0 || zh <= 0) return;
      const w = Math.min(zw, (zh * 100) / minH);
      const h = Math.max(minH, (zh / w) * 100);
      // Floor left and right of the stage (the stage is narrower than the zone on short phones).
      const side = Math.max(0, (zw - w) / 2);
      setFit((cur) => (Math.abs(cur.w - w) < 0.5 && Math.abs(cur.h - h) < 0.05 && Math.abs(cur.side - side) < 0.5 ? cur : { w, h, side }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [zoneRef, minH]);
  return fit;
}

/** Air between a message and the stool below it (px): the ring of the clock lies in it. */
const MESSAGE_AIR = 6;

/** How far a message under the status line reaches into the table zone (px), 0 while there is none. */
function useMessageHead(zoneRef: RefObject<HTMLDivElement | null>): number {
  const [head, setHead] = useState(0);
  useLayoutEffect(() => {
    const zone = zoneRef.current;
    const messages = zone?.closest('.m-room')?.querySelector<HTMLElement>('.hud-top-center');
    if (!zone || !messages) return;
    const measure = () => setHead(messages.offsetHeight > 0 ? Math.max(0, messages.offsetTop + messages.offsetHeight + MESSAGE_AIR - zone.getBoundingClientRect().top) : 0);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(messages);
    return () => ro.disconnect();
  }, [zoneRef]);
  return head;
}

type Opened = 'raise' | 'stickers' | 'croupier';

interface StageLift {
  scale: number;
  style?: CSSProperties;
  /** At rest: what the table has last made room for. */
  backFrom?: Opened;
}

/**
 * The amount row (or the sticker row, or the croupier with his note) opens above the action buttons and lies over the lower end of the table zone. The table makes room
 * with one calm transform (moved up, a little smaller) instead of being laid out again: no anchor changes, so chips
 * in flight, cards and timers keep running on their own coordinates. A message at the top gets its room the same way: the
 * highest stool ends below it.
 */
export function useStageLift(zoneRef: RefObject<HTMLDivElement | null>, open: Opened | null, stage: { h: number; airTop: number; topStool: number }): StageLift {
  const head = useMessageHead(zoneRef);
  const [measured, setNeed] = useState(0);
  const need = open === 'croupier' ? CROUPIER_ROOM : measured;
  const [last, setLast] = useState(open);
  if (open && open !== last) setLast(open);
  useLayoutEffect(() => {
    const room = zoneRef.current?.closest('.m-room');
    if (open === 'stickers') {
      const row = room?.querySelector<HTMLElement>('.m-sticker-row');
      return setNeed(row ? row.offsetHeight + ROW_GAP_PX + ROW_AIR_PX : 0);
    }
    const drawer = open ? room?.querySelector<HTMLElement>('.m-raise') : null;
    const dock = room?.querySelector<HTMLElement>('.m-dock-zone');
    const actions = room?.querySelector<HTMLElement>('.m-dock .m-actions');
    if (!drawer || !dock || !actions) return setNeed(0);
    const measure = () => setNeed(Math.max(0, drawer.offsetHeight + RAISE_GAP + actions.offsetHeight + RAISE_AIR - dock.clientHeight));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(drawer);
    ro.observe(dock);
    return () => ro.disconnect();
  }, [zoneRef, open]);
  const scale = Math.min(1, need > 0 ? (stage.h - need) / (stage.h - stage.airTop) : 1, head > 0 ? (stage.h - need - head) / (stage.h - stage.topStool) : 1);
  if (need <= 0 && scale === 1) return { scale, backFrom: last ?? undefined };
  return { scale, style: {
    transform: `translateY(${(stage.h - need - stage.h * scale).toFixed(1)}px) scale(${scale.toFixed(4)})`,
    // Undoes the scale on the sticker button, which stays a 44px target (.m-sticker-btn).
    ['--unlift' as string]: (1 / scale).toFixed(4),
  } };
}
