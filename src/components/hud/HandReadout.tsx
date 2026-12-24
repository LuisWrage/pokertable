import { useEffect, useEffectEvent, useId, useMemo, useRef, useState } from 'react';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { boardReadS, ownCardsReadS } from '../../config/cardMotion';
import { useBoardLead } from '../../hooks/useSeatActionEvents';
import type { CardCode, PublicTableState } from '../../../shared/types/protocol';
import { BEST_HAND_LEAVE_GRACE_MS, deriveBestHandHighlight } from '../../utils/bestHandHover';
import { useDealLedger } from '../../utils/dealLedger';
import { getHeroHandHighlight } from '../../../shared/utils/handHighlight';
import { useHeroCardsPointer, useSetHandHighlight } from '../table/handHighlightContext';
import { germanHandText } from './handReadoutText';

/** Read as one phrase ("Paar Könige", "Drilling Achten"); every other hand gets a quiet "·" ("Flush · Ass hoch"). */
const JOINED = new Set(['Paar', 'Drilling', 'Vierling']);

interface Props {
  hole: CardCode[];
  board: CardCode[];
  /** Phone layout: a tap lights the hand's cards for this long (ms) instead of pinning it until the next press. */
  tapPulseMs?: number;
}

/**
 * Hero hand readout plate below the hole cards (`Zwei Paare · Asse & Zehnen`). Hover (mouse), keyboard focus or a
 * tap (toggle) lights exactly the cards forming the hand on the table and dims the other hero and board cards.
 * Hovering the hero's own hole cards (mouse / pen) lights the very same highlight; a running drag-to-fold hides it.
 */
export default function HandReadout({ hole, board, tapPulseMs }: Props) {
  const res = useMemo(() => getHeroHandHighlight(hole, board), [hole, board]);
  const text = res ? germanHandText(res) : null;
  const setLit = useSetHandHighlight();
  const ref = useRef<HTMLButtonElement>(null);
  const hintId = useId();
  const [hover, setHover] = useState(false);
  const [focusVisible, setFocusVisible] = useState(false);
  const [pinned, setPinned] = useState(false);
  const { isHoveringHeroCards, isDraggingToFold, isTapHighlighted } = useHeroCardsPointer();
  const isHoveringHandRank = hover || focusVisible || pinned;
  const cardsKey = res?.highlightedCards.join(',') ?? '';
  const featured = res?.featuredCard;
  const isBestHandHighlighted = deriveBestHandHighlight({
    isHoveringHandRank,
    isHoveringHeroCards,
    isDraggingToFold,
    hasEvaluatedBestHand: cardsKey !== '',
    isTapHighlighted,
  });

  // On: at once. Off: after a short grace, so moving between the cards and the label never flickers;
  // a drag-to-fold clears it at once.
  useEffect(() => {
    if (isBestHandHighlighted) {
      setLit({ lit: new Set(cardsKey.split(',') as CardCode[]), featured });
      return;
    }
    if (isDraggingToFold) {
      setLit(null);
      return;
    }
    const t = window.setTimeout(() => setLit(null), BEST_HAND_LEAVE_GRACE_MS);
    return () => window.clearTimeout(t);
  }, [isBestHandHighlighted, isDraggingToFold, cardsKey, featured, setLit]);
  useEffect(() => () => setLit(null), [setLit]);

  // Phone: a tap shows the hand for a moment, then releases by itself.
  useEffect(() => {
    if (!pinned || !tapPulseMs) return;
    const t = window.setTimeout(() => setPinned(false), tapPulseMs);
    return () => window.clearTimeout(t);
  }, [pinned, tapPulseMs]);

  // A pinned highlight (tap / click / Enter) releases on a press anywhere else or on Escape.
  useEffect(() => {
    if (!pinned) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && e.target instanceof Node && !ref.current.contains(e.target)) setPinned(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPinned(false);
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [pinned]);

  if (!res || !text) return null;
  const spoken = text.detail ? `${text.label}, ${text.detail}` : text.label;
  return (
    <div className="kyoto-hand-readout" aria-live="polite">
      <button
        ref={ref}
        type="button"
        className={`kyoto-hand-plate ${isBestHandHighlighted ? 'is-active' : ''} ${text.detail ? '' : 'is-single'}`}
        data-qa="hand-readout"
        aria-label={`Deine Hand: ${spoken}`}
        aria-describedby={hintId}
        aria-pressed={pinned}
        onPointerEnter={(e) => { if (e.pointerType === 'mouse') setHover(true); }}
        onPointerLeave={(e) => { if (e.pointerType === 'mouse') setHover(false); }}
        onFocus={(e) => setFocusVisible(e.currentTarget.matches(':focus-visible'))}
        onBlur={() => setFocusVisible(false)}
        onClick={() => setPinned((p) => (tapPulseMs ? true : !p))}
      >
        <span className="kyoto-hand-label">{text.label}</span>
        {text.detail && (
          <>
            {!JOINED.has(text.label) && <span className="kyoto-hand-sep" aria-hidden>·</span>}
            <span className="kyoto-hand-detail">{text.detail}</span>
          </>
        )}
      </button>
      <span id={hintId} className="kyoto-sr-only">
        Hebt die Karten dieser Hand auf dem Tisch hervor
      </span>
    </div>
  );
}

interface LiveProps extends Omit<Props, 'board'> {
  state: PublicTableState;
  /** Position of the own seat in the deal (0 = first card). */
  dealOrder: number;
  /** Seconds the deal waited for the cards of the last hand to leave (`useDealLead`). */
  dealLead: number;
}

/**
 * The readout of a running hand (keyed by `handId`). It names only what the player can already see: nothing while the
 * own cards still lie on their backs, and a new board card once it has turned over. The snapshot carries the card up
 * to a second before that (sweep of the bets, glide, turn).
 */
export function LiveHandReadout({ state, dealOrder, dealLead, ...rest }: LiveProps) {
  const reduce = !!useReducedMotion();
  const lead = useBoardLead(state);
  const dealt = useDealLedger()(`readout:${state.handId}`);
  const count = state.board.length;
  const [ownSeen, setOwnSeen] = useState(!dealt || reduce);
  const [boardSeen, setBoardSeen] = useState(count);
  // Each wait belongs to its deal: later snapshots of the hand do not restart it.
  const waitForOwn = useEffectEvent(() => {
    if (ownSeen) return undefined;
    const t = window.setTimeout(() => setOwnSeen(true), (dealLead + ownCardsReadS(dealOrder)) * 1000);
    return () => window.clearTimeout(t);
  });
  useEffect(() => waitForOwn(), []);
  const waitForBoard = useEffectEvent(() => {
    if (count <= boardSeen) return undefined;
    const t = window.setTimeout(() => setBoardSeen(count), reduce ? 0 : boardReadS(count - boardSeen, lead) * 1000);
    return () => window.clearTimeout(t);
  });
  useEffect(() => waitForBoard(), [count]);
  const board = useMemo(() => state.board.slice(0, boardSeen), [state.board, boardSeen]);
  return ownSeen ? <HandReadout {...rest} board={board} /> : null;
}
