/**
 * Pure bet sizing helpers for the chip staging system, the "− Betrag +" stepper and the precision slider.
 *
 * Amount vocabulary (used everywhere in the betting UI):
 * - "amount" / draft: chips the hero ADDS this street (taken from the stack, 0..heroStack).
 * - "total" / targetTotal: the hero's street bet after the action = currentBet + amount. The server's
 *   bet/raise `amount` field is this "raise to" total (party/table/betting.ts), as are the slider and presets.
 */

/** Clean, even slider steps for a blind level. */
export function getCoarseSliderStep(bigBlind: number): number {
  const bb = Number.isFinite(bigBlind) ? bigBlind : 0;
  if (bb <= 4) return 5;
  if (bb <= 10) return 10;
  if (bb <= 25) return 25;
  if (bb <= 50) return 50;
  if (bb <= 100) return 100;
  // Above 100: the big blind rounded up to a clean half-magnitude (150 -> 150, 120 -> 150, 1200 -> 1500).
  const half = 10 ** Math.floor(Math.log10(bb)) / 2;
  return Math.ceil(bb / half) * half;
}

/**
 * A typed amount in whole chips, or null for anything that is not a number. German notation: points only group
 * digits, wherever they stand (a digit typed behind "1.200" makes "1.2000", and that is 12.000). A comma in front of
 * exactly three digits is read the same way, any other comma starts a fraction.
 */
export function parseChipAmount(text: string): number | null {
  const plain = text.replace(/[\s.]/g, '').replace(/,(?=\d{3}(?!\d))/g, '').replace(',', '.');
  if (!/^\d+(\.\d*)?$/.test(plain)) return null;
  const n = Math.round(Number(plain));
  return Number.isSafeInteger(n) ? n : null;
}

function clampInt(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

/**
 * Snap a raw slider value.
 * - fineMode: 1-chip precision (Math.round), clamped to [minBet, maxBet].
 * - coarse: rounds UP to an even multiple of `step`; minBet (far left) and maxBet / all-in (far right)
 *   always stay exactly reachable.
 * If the all-in is smaller than the minimum (maxBet <= minBet) the only legal size is maxBet.
 */
export function snapBetAmountUp(raw: number, minBet: number, maxBet: number, step: number, fineMode: boolean): number {
  if (maxBet <= minBet) return maxBet;
  if (!Number.isFinite(raw)) return minBet;
  if (fineMode) return clampInt(Math.round(raw), minBet, maxBet);
  if (raw <= minBet) return minBet;
  if (raw >= maxBet) return maxBet;
  const s = step > 0 ? step : 1;
  // The epsilon keeps exact multiples (e.g. 0.1 float noise from pointer math) on their own grid line.
  const snapped = Math.ceil(raw / s - 1e-9) * s;
  return clampInt(snapped, minBet, maxBet);
}

/**
 * Where an amount sits on the slider, 0..1. Equal ways multiply the amount by the same factor: from 20 to 40 is as
 * far as from 500 to 1.000, so the small everyday sizes get as much room as the big ones.
 */
export function sliderFraction(value: number, minBet: number, maxBet: number): number {
  const lo = Math.max(1, minBet);
  if (maxBet <= lo) return 1;
  return Math.log(Math.max(lo, Math.min(maxBet, value)) / lo) / Math.log(maxBet / lo);
}

/**
 * The amount under a slider position (inverse of sliderFraction), on clean values: the blind level's step for small
 * amounts, 2, 5, 10, ... times that step once it is no more than a twentieth of the amount. Both ends stay exact.
 */
export function sliderAmount(fraction: number, minBet: number, maxBet: number, step: number): number {
  if (maxBet <= minBet || fraction >= 1) return maxBet;
  if (!(fraction > 0)) return minBet;
  const lo = Math.max(1, minBet);
  const raw = lo * (maxBet / lo) ** fraction;
  let grid = step > 0 ? step : 1;
  for (let ten = grid; ten * 2 <= raw / 20; ten *= 10) {
    for (const m of [2, 5, 10]) if (ten * m <= raw / 20) grid = ten * m;
  }
  return clampInt(Math.round(raw / grid) * grid, minBet, maxBet);
}

/**
 * One keyboard step of the slider. Coarse: the next / previous grid value (multiples of `step`, with the
 * exact min / max at the ends). Fine: one chip.
 */
export function stepBetAmount(value: number, dir: 1 | -1, minBet: number, maxBet: number, step: number, fineMode: boolean): number {
  if (maxBet <= minBet) return maxBet;
  const v = clampInt(Math.round(value), minBet, maxBet);
  if (fineMode) return clampInt(v + dir, minBet, maxBet);
  const s = step > 0 ? step : 1;
  if (dir > 0) return snapBetAmountUp(v + 1, minBet, maxBet, s, false);
  const down = Math.floor((v - 1) / s) * s;
  return clampInt(down, minBet, maxBet);
}

/** PageUp / PageDown: a tenth of the slider's way, on the clean values of that place; at the very ends at least one step. */
export function pageBetAmount(value: number, dir: 1 | -1, minBet: number, maxBet: number, step: number): number {
  const next = sliderAmount(sliderFraction(value, minBet, maxBet) + dir / 10, minBet, maxBet, step);
  return dir > 0 === next > value && next !== value ? next : stepBetAmount(value, dir, minBet, maxBet, step, false);
}

type DraggedBetActionType = 'call' | 'bet' | 'raise' | 'allin';

export interface DraggedBetParams {
  /** Chips the hero adds this street (staged / dragged amount). */
  amount: number;
  /** Hero's street bet before the action. */
  currentBet: number;
  /** Highest street bet at the table. */
  currentHighBet: number;
  /** Minimum legal "raise to" total from the public state. */
  minRaiseTo: number;
  /** Hero's remaining stack (all-in = adding all of it). */
  heroStack: number;
}

export interface DraggedBetResolution {
  status: 'valid' | 'below_min';
  /** Valid: the action to send. Below min: the action the chips are heading for. */
  actionType: DraggedBetActionType;
  /** Added chips, clamped to [0, heroStack]. */
  amount: number;
  /** Hero's street total after the action (the server's "raise to" amount for bet / raise). */
  targetTotal: number;
  /** Smallest added amount that makes the action valid (equals `amount` when valid). */
  minValidAmount: number;
  /** Street total reached by `minValidAmount`. */
  minTotal: number;
  /** Plain-number label, e.g. `RAISE 150`, `CALL 60`, `ALL-IN`, `MIN RAISE 120`. */
  hintText: string;
}

/**
 * Decide what a staged / dragged chip amount means: call, bet, raise, all-in, or still below the minimum.
 * All-in is always valid (also when it is smaller than a call or a min-raise).
 */
export function resolveDraggedBetAction(params: DraggedBetParams): DraggedBetResolution {
  const heroStack = Math.max(0, Math.floor(params.heroStack));
  const currentBet = Math.max(0, params.currentBet);
  const highBet = Math.max(0, params.currentHighBet);
  const amount = clampInt(Math.floor(Number.isFinite(params.amount) ? params.amount : 0), 0, heroStack);
  const toCall = Math.max(0, highBet - currentBet);
  const maxTotal = currentBet + heroStack;
  const minRaiseTotal = Math.max(params.minRaiseTo, highBet + 1);
  const aggressive: DraggedBetActionType = highBet === 0 ? 'bet' : 'raise';

  const result = (r: Omit<DraggedBetResolution, 'hintText'>): DraggedBetResolution => ({
    ...r,
    hintText: betResolutionText({ ...r, hintText: '' }, String).hint,
  });

  if (heroStack > 0 && amount >= heroStack) {
    return result({ status: 'valid', actionType: 'allin', amount, targetTotal: maxTotal, minValidAmount: amount, minTotal: maxTotal });
  }
  if (toCall > 0 && amount < toCall) {
    // Short stack facing a bet it cannot cover: the only way to continue is all-in.
    if (toCall >= heroStack) {
      return result({ status: 'below_min', actionType: 'allin', amount, targetTotal: currentBet + amount, minValidAmount: heroStack, minTotal: maxTotal });
    }
    return result({ status: 'below_min', actionType: 'call', amount, targetTotal: currentBet + amount, minValidAmount: toCall, minTotal: highBet });
  }
  if (toCall > 0 && amount === toCall) {
    return result({ status: 'valid', actionType: 'call', amount, targetTotal: highBet, minValidAmount: amount, minTotal: highBet });
  }
  const target = currentBet + amount;
  if (target >= minRaiseTotal && amount > 0) {
    return result({ status: 'valid', actionType: aggressive, amount, targetTotal: target, minValidAmount: amount, minTotal: target });
  }
  if (minRaiseTotal >= maxTotal) {
    return result({ status: 'below_min', actionType: 'allin', amount, targetTotal: target, minValidAmount: heroStack, minTotal: maxTotal });
  }
  return result({
    status: 'below_min',
    actionType: aggressive,
    amount,
    targetTotal: target,
    minValidAmount: minRaiseTotal - currentBet,
    minTotal: minRaiseTotal,
  });
}

/**
 * Display texts for a resolution. `plaque` is the short centre-plaque text (`RAISE 150`, `MIN 120`),
 * `hint` the full line (`MIN RAISE 120`) used in the toast. `fmt` formats chip totals (chips or BB).
 */
export function betResolutionText(res: DraggedBetResolution, fmt: (n: number) => string): { plaque: string; hint: string } {
  const word: Record<DraggedBetActionType, string> = { call: 'CALL', bet: 'BET', raise: 'RAISE', allin: 'ALL-IN' };
  if (res.status === 'valid') {
    if (res.actionType === 'allin') return { plaque: 'ALL-IN', hint: 'ALL-IN' };
    // Call shows what it costs (like the server's "Call 60"); bet / raise show the "raise to" total.
    const n = res.actionType === 'call' ? res.amount : res.targetTotal;
    const text = `${word[res.actionType]} ${fmt(n)}`;
    return { plaque: text, hint: text };
  }
  const n = res.actionType === 'call' ? res.minValidAmount : res.minTotal;
  return { plaque: `MIN ${fmt(n)}`, hint: `MIN ${word[res.actionType]} ${fmt(n)}` };
}
