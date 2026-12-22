import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { useReducedMotion } from 'framer-motion';
import type { StickerDef } from '../../cosmetics/loadout';
import { FLIGHT_LOST_MS, isFlying, type SentSticker } from '../../utils/stickerRow';
import Sticker from '../common/Sticker';

/** Life of a sticker at the table (useRoomConnection takes it off after this long). */
const LIFE_MS = 2800;
/** Waits at most this long for the table to stand still; the flown sticker is still there then (LANDED_HOLD_MS). */
const SETTLE_MAX_MS = 120;

interface Props {
  sticker: StickerDef;
  at: CSSProperties;
  /** Own sticker only: what last left the sticker row. */
  sent: SentSticker | null;
}

/**
 * A sent sticker at its stool (portrait phone). It pops in, except when it is just flying there out of the sticker
 * row: then it waits unseen until the flight reports its landing and appears exactly on it, so it is one sticker all
 * the way, however slow the phone or the server is.
 */
export default function MobileStickerBubble({ sticker, at, sent }: Props) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const born = useRef(performance.now());
  /** 'pop' = usual entrance, 'wait' = still in flight, a number = took over with this much life left (ms). */
  const [show, setShow] = useState<'pop' | 'wait' | number>(() => (!reduce && isFlying(sent, sticker.id, performance.now()) ? 'wait' : 'pop'));
  const landed = sent?.id !== sticker.id || sent.landedAt !== undefined;
  useLayoutEffect(() => {
    if (show !== 'wait') return;
    let live = true;
    const take = () => {
      if (live) setShow(Math.max(0, Math.round(LIFE_MS - (performance.now() - born.current))));
    };
    // The table comes down again as the row closes: take over once it stands still, or there are two for a moment.
    if (landed) void Promise.allSettled((ref.current?.closest('.kyoto-stage')?.getAnimations() ?? []).map((a) => a.finished)).then(take);
    const timer = window.setTimeout(take, landed ? SETTLE_MAX_MS : FLIGHT_LOST_MS);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [show, landed]);
  const life = typeof show === 'number' ? { ['--life' as string]: `${show}ms` } : null;
  return (
    <div
      ref={ref}
      className={`kyoto-emoji m-emoji${show === 'wait' ? ' is-waiting' : life ? ' has-flown' : ''}`}
      data-qa="sticker-bubble"
      style={{ ...at, ...life }}
    >
      <Sticker src={sticker.src} fallback={sticker.src} label={sticker.label} />
    </div>
  );
}
