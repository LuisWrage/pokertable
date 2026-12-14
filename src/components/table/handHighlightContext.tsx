import { createContext, useContext, useState, type ReactNode } from 'react';
import type { CardCode } from '../../types/protocol';

/**
 * Hero hand highlight: the HUD readout plate publishes the cards of the hero's made hand while it is hovered,
 * keyboard-focused or pinned by tap; hero and board cards read it and mark themselves with `data-hand-hl`.
 * Independent of the showdown look (`is-lit` / `is-dim`).
 */
export type HandHlMark = 'off' | 'on' | 'dim';

type Lit = ReadonlySet<CardCode> | null;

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

/** Setter for the readout plate: pass the hand's cards to highlight, or null to clear. */
export function useSetHandHighlight(): (lit: Lit) => void {
  return useContext(SetContext);
}

/** Mark for one card that takes part in the highlight (hero hole cards and board cards). */
export function useHandHighlightMark(code: CardCode | null): HandHlMark {
  const lit = useContext(LitContext);
  if (!lit || !code) return 'off';
  return lit.has(code) ? 'on' : 'dim';
}
