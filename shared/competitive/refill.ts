/**
 * New chips for Competitive cost Ranking Points (luis, 2026-12-26). A refill fills up to the largest buy-in of one tier.
 * Its price is about 40 percent of what losing such a stack costs, and every further one on the same day costs that
 * much more again. The server takes the RP (worker/seasonBook.ts), the lobby shows the same offer beforehand.
 * Whoever is too short of RP for the lowest tier still gets the free reload once in 24 hours: nobody is ever stuck.
 */
import { canClaimDailyReload, DAILY_RELOAD_THRESHOLD, msUntilDailyReload } from './competitiveEngine';
import { COMPETITIVE_TIERS, type CompetitiveTier, type TierId } from './tiers';

const FIRST_PRICE: Record<TierId, number> = { basalt: 10, aizome: 20, hinoki: 40, shogun: 60 };

/** RP for the next refill, after `refillsToday` ones on this German day, in whatever tier those were. */
export const refillPrice = (tierId: TierId, refillsToday: number): number => FIRST_PRICE[tierId] * (1 + refillsToday);

/** Name of a paid refill among the bookings of the account. No hand and no session is ever called like that. */
export const refillBooking = (id: string): string => `refill:${id}`;

/** Chips after a refill. More than that stays as it is. */
export const refilledBankroll = (tier: Pick<CompetitiveTier, 'maxBuyIn'>, bankroll: number): number => Math.max(bankroll, tier.maxBuyIn);

/** Nobody pays for a table that the payment itself would close. */
export const canPayRefill = (tier: Pick<CompetitiveTier, 'unlockRp'>, rp: number, price: number): boolean => rp - price >= tier.unlockRp;

export type RefillOffer =
  | { kind: 'paid'; price: number; chips: number }
  /** Without RP, on the lowest tier only. `waitMs`: 0 = now. */
  | { kind: 'free'; price: number; waitMs: number }
  /** `needRp`: with so many RP the refill would be possible here. */
  | { kind: 'short'; price: number; needRp: number };

/** What somebody without enough chips for this tier can do about it. */
export function refillOffer(
  tier: CompetitiveTier, have: { rp: number; bankroll: number; refillsToday: number; lastDailyReloadAt: number | null }, now: number,
): RefillOffer {
  const price = refillPrice(tier.id, have.refillsToday);
  if (canPayRefill(tier, have.rp, price)) return { kind: 'paid', price, chips: tier.maxBuyIn };
  if (tier.id === COMPETITIVE_TIERS[0].id && have.bankroll < DAILY_RELOAD_THRESHOLD) {
    return { kind: 'free', price, waitMs: canClaimDailyReload(have.bankroll, have.lastDailyReloadAt, now) ? 0 : msUntilDailyReload(have.lastDailyReloadAt, now) };
  }
  return { kind: 'short', price, needRp: tier.unlockRp + price };
}
