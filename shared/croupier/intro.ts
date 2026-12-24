/**
 * How far somebody is with learning the game, as the device and the account both keep it (worker/accounts.ts).
 * It only ever grows, so two of them are brought together by taking the higher one.
 */

/** Hands until a player has learned the game. Raising it sends players who were done back to the intro table. */
export const INTRO_HANDS = 10;

export interface IntroProgress {
  /** Hands played so far, counted up to INTRO_HANDS. */
  hands: number;
  /** "Hab ich verstanden": the croupier only speaks when he is asked. */
  understood: boolean;
}

export const NO_INTRO: IntroProgress = { hands: 0, understood: false };

/** Still learning: any public or ranked round starts at an intro table, and the croupier explains on his own. */
export const isNewcomer = (p: IntroProgress): boolean => !p.understood && p.hands < INTRO_HANDS;

export function mergeIntro(a: IntroProgress, b: IntroProgress): IntroProgress {
  return { hands: Math.min(INTRO_HANDS, Math.max(a.hands, b.hands)), understood: a.understood || b.understood };
}

export const sameIntro = (a: IntroProgress, b: IntroProgress): boolean => a.hands === b.hands && a.understood === b.understood;
