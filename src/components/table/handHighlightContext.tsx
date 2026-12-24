import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { CardCode } from '../../../shared/types/protocol';
import { nextHeroCardsHover, type HeroCardsHoverEvent } from '../../utils/bestHandHover';
import { nextTapHighlight, type TapHighlightEvent } from '../../utils/tapHighlight';

/**
 * Hero hand highlight: the HUD readout plate publishes the cards of the hero's made hand while it (or the hero's
 * own hole cards) is hovered, keyboard-focused or pinned by tap; hero and board cards read it and mark themselves
 * with `data-hand-hl`. The hole cards report their hover and drag-to-fold state through `useHeroCardsPointer`.
 * Independent of the showdown look (`is-lit` / `is-dim`).
 * - `on`: part of the hand · `feat`: the High Card itself (extra lift + calm breath) · `dim`: not part of it
 */
export type HandHlMark = 'off' | 'on' | 'feat' | 'dim';

export interface HandHl {
  lit: ReadonlySet<CardCode>;
  /** High Card only: the one card that gets the extra focus. */
  featured?: CardCode;
}

type Lit = HandHl | null;

/** Hover / drag state of the hero's own hole-card wrapper (second highlight source next to the label). */
export interface HeroCardsPointer {
  isHoveringHeroCards: boolean;
  isDraggingToFold: boolean;
  /** Phone: best-hand highlight pinned by a tap on the hero's own cards. */
  isTapHighlighted: boolean;
}

export interface HeroCardsPointerApi {
  hover: (ev: HeroCardsHoverEvent) => void;
  setDragging: (dragging: boolean) => void;
  /** Phone tap-to-highlight events (tap on the cards, press outside, drag start, fold, hand end, new hand). */
  tap: (ev: TapHighlightEvent) => void;
}

const IDLE_POINTER: HeroCardsPointer = { isHoveringHeroCards: false, isDraggingToFold: false, isTapHighlighted: false };

const LitContext = createContext<Lit>(null);
const SetContext = createContext<(lit: Lit) => void>(() => {});
const PointerContext = createContext<HeroCardsPointer>(IDLE_POINTER);
const PointerApiContext = createContext<HeroCardsPointerApi>({ hover: () => {}, setDragging: () => {}, tap: () => {} });

export function HandHighlightProvider({ children }: { children: ReactNode }) {
  const [lit, setLit] = useState<Lit>(null);
  const [pointer, setPointer] = useState<HeroCardsPointer>(IDLE_POINTER);
  const hover = useCallback((ev: HeroCardsHoverEvent) => {
    setPointer((p) => {
      const next = nextHeroCardsHover(p.isHoveringHeroCards, ev);
      return next === p.isHoveringHeroCards ? p : { ...p, isHoveringHeroCards: next };
    });
  }, []);
  const setDragging = useCallback((dragging: boolean) => {
    setPointer((p) => {
      if (p.isDraggingToFold === dragging) return p;
      // Drag start hides the highlight at once; drag end (back or folded) restarts the card hover from false.
      return {
        isDraggingToFold: dragging,
        isHoveringHeroCards: nextHeroCardsHover(p.isHoveringHeroCards, { type: 'drag' }),
        isTapHighlighted: dragging ? nextTapHighlight(p.isTapHighlighted, { type: 'drag-start' }) : p.isTapHighlighted,
      };
    });
  }, []);
  const tap = useCallback((ev: TapHighlightEvent) => {
    setPointer((p) => {
      const next = nextTapHighlight(p.isTapHighlighted, ev);
      return next === p.isTapHighlighted ? p : { ...p, isTapHighlighted: next };
    });
  }, []);
  const api = useMemo(() => ({ hover, setDragging, tap }), [hover, setDragging, tap]);
  return (
    <SetContext.Provider value={setLit}>
      <PointerApiContext.Provider value={api}>
        <PointerContext.Provider value={pointer}>
          <LitContext.Provider value={lit}>{children}</LitContext.Provider>
        </PointerContext.Provider>
      </PointerApiContext.Provider>
    </SetContext.Provider>
  );
}

/** Hover / drag state of the hero's hole cards, read by the readout plate. */
export function useHeroCardsPointer(): HeroCardsPointer {
  return useContext(PointerContext);
}

/** Reporter for the hero's hole-card wrapper. */
export function useHeroCardsPointerApi(): HeroCardsPointerApi {
  return useContext(PointerApiContext);
}

/** Setter for the readout plate: pass the hand's cards (and the featured High Card) to highlight, or null to clear. */
export function useSetHandHighlight(): (lit: Lit) => void {
  return useContext(SetContext);
}

/** Mark for one card that takes part in the highlight (hero hole cards and board cards). */
export function useHandHighlightMark(code: CardCode | null): HandHlMark {
  const hl = useContext(LitContext);
  if (!hl || !code) return 'off';
  if (hl.featured === code) return 'feat';
  return hl.lit.has(code) ? 'on' : 'dim';
}
