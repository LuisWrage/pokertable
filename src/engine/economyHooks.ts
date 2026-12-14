import type {
  CompletedHandRecord,
  EconomyAdapter,
  GameMode,
  RakeResult,
  StakeTierConfig,
  StakeTierId,
} from '../types/economy';

/**
 * Pure "No Flop, No Drop" Club-Jackpot-Rake helper.
 * - Casual mode: ALWAYS 0 rake.
 * - Competitive mode: 0 rake if hand ended preflop; otherwise `rakePercent` capped at `rakeCapBB * bigBlind`.
 *   Collected rake feeds the Weekly Club Pot (never vanishes arbitrarily).
 */
export function calculateNoFlopNoDropRake(params: {
  mode: GameMode;
  potTotal: number;
  bigBlind: number;
  sawFlop: boolean;
  rakePercent?: number;
  rakeCapBB?: number;
}): RakeResult {
  const { mode, potTotal, bigBlind, sawFlop, rakePercent = 0.025, rakeCapBB = 2 } = params;
  if (mode === 'casual' || !sawFlop || potTotal <= 0) {
    return { rakeAmount: 0, netPotAfterRake: Math.max(0, potTotal) };
  }
  const rawRake = Math.floor(potTotal * rakePercent);
  const cap = Math.floor(bigBlind * rakeCapBB);
  const rakeAmount = Math.min(rawRake, cap, potTotal);
  return {
    rakeAmount,
    netPotAfterRake: potTotal - rakeAmount,
  };
}

/**
 * Checks whether a player's bankroll qualifies to enter a Competitive Salon Tier.
 * Enforces both the unlock threshold (~2.5x buy-in) and having at least 1 full buy-in.
 */
export function canEnterStakeTier(bankroll: number, tier: StakeTierConfig): {
  allowed: boolean;
  reason?: string;
} {
  if (bankroll < tier.buyIn) {
    return { allowed: false, reason: `Mindestens ${tier.buyIn} Club-Coins für das Buy-In nötig.` };
  }
  if (bankroll < tier.unlockBankroll) {
    return {
      allowed: false,
      reason: `Salon "${tier.name}" wird ab ${tier.unlockBankroll} Club-Coins freigeschaltet.`,
    };
  }
  return { allowed: true };
}

/**
 * House Refill Safety Net (Anti-Frust):
 * If a player's balance drops below 1 Tier-1 buy-in (1,000 Coins) and cooldown expired,
 * tops them back up to exactly 1,000 Coins without creating inflation for rich accounts.
 */
export function calculateHouseRefillAmount(params: {
  currentCoins: number;
  lastRefillTs: number | null;
  nowTs: number;
  floorCoins?: number;
  cooldownHours?: number;
}): { eligible: boolean; topUpAmount: number; nextEligibleTs: number | null } {
  const {
    currentCoins,
    lastRefillTs,
    nowTs,
    floorCoins = 1000,
    cooldownHours = 12,
  } = params;

  if (currentCoins >= floorCoins) {
    return { eligible: false, topUpAmount: 0, nextEligibleTs: null };
  }
  const cooldownMs = cooldownHours * 60 * 60 * 1000;
  if (lastRefillTs !== null && nowTs - lastRefillTs < cooldownMs) {
    return { eligible: false, topUpAmount: 0, nextEligibleTs: lastRefillTs + cooldownMs };
  }
  return {
    eligible: true,
    topUpAmount: floorCoins - currentCoins,
    nextEligibleTs: nowTs + cooldownMs,
  };
}

/**
 * Build 1 Default Adapter: Casual Friends Table.
 * Zero DB, zero Auth, zero Rake — wires the exact lifecycle hooks so Phase 2 drops in cleanly.
 */
export function createCasualEconomyAdapter(
  onRecordHand?: (record: CompletedHandRecord) => void
): EconomyAdapter {
  return {
    mode: 'casual',
    async onPlayerBuyIn({ requestedAmount }) {
      return { approved: true, grantedStack: Math.max(0, Math.floor(requestedAmount)) };
    },
    async onPlayerCashOut({ remainingStack }) {
      return { creditedCoins: Math.max(0, Math.floor(remainingStack)) };
    },
    calculateRake({ potTotal, bigBlind, sawFlop }) {
      return calculateNoFlopNoDropRake({ mode: 'casual', potTotal, bigBlind, sawFlop });
    },
    async onHandCompleted(record) {
      onRecordHand?.(record);
    },
  };
}

export type { StakeTierId };
