import { createContext, useContext, useState, type ReactNode } from 'react';
import type { CardCode } from '../../types/protocol';

/**
 * Hero hand highlight: the HUD readout plate publishes the cards of the hero's made hand while it is hovered,
 * keyboard-focused or pinned by tap; hero and board cards read it and mark themselves with `data-hand-hl`.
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

const LitContext = createContext<Lit>(null);
const SetContext = createContext<(lit: Lit) => void>(() => {});

export function HandHighlightProvider({ children }: { children: ReactNode }) {
  const [lit, setLit] = useState<Lit>(null);
  return (
    <SetContext.Provider value={setLit}>
      <LitContext.Provider value={lit}>{children}</LitContext.Provider>
    </SetContext.Provider>
  );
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
