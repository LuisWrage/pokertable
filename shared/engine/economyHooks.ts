import type {
  CompletedHandRecord,
  EconomyAdapter,
  GameMode,
  RakeResult,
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
 * The adapter of every table today: chips are only worth something at the table, nothing is stored, no rake.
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
