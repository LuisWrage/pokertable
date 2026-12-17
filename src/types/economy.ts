import type { CardCode, PlayerActionType, Street } from './protocol';

export type GameMode = 'casual' | 'competitive';

export type StakeTierId =
  | 'tier-1-backroom'
  | 'tier-2-green-salon'
  | 'tier-3-walnut-lounge'
  | 'tier-4-monte-carlo'
  | 'tier-5-high-roller';

export interface StakeTierConfig {
  id: StakeTierId;
  order: number;
  name: string;
  smallBlind: number;
  bigBlind: number;
  buyIn: number;           // 100 BB
  unlockBankroll: number;  // ~2.5x Buy-In for healthy bankroll management
  rakePercent: number;     // e.g. 0.025 (2.5% No Flop No Drop -> Weekly Club Pot)
  rakeCapBB: number;       // e.g. 2 BB max cap
  prestigeReward: string;
  feltTheme: string;
}

export interface WalletSummary {
  playerId: string;
  clubCoins: number;
  highestUnlockedTier: StakeTierId;
  dailyStreakDays: number;
  lastDailyClaimTs: number | null;
  lastHouseRefillTs: number | null;
  seasonRank?: number;
}

export interface HandActionRecord {
  seq: number;
  street: Exclude<Street, 'waiting' | 'showdown'>;
  seatIndex: number;
  playerId: string;
  action: PlayerActionType;
  amount: number;
  potBefore: number;
  isAllIn: boolean;
  ts: number;
}

/**
 * Structured hand history emitted at the end of every hand.
 * In Build 1: kept in room memory / optional hand log.
 * In Phase 2: persisted server-side for VPIP/PFR/Thin-Value/Bluff skill bonuses & leaderboards.
 */
export interface CompletedHandRecord {
  handId: string;
  roomCode: string;
  mode: GameMode;
  tierId?: StakeTierId;
  startedAt: number;
  endedAt: number;
  smallBlind: number;
  bigBlind: number;
  dealerSeatIndex: number;
  playerCount: number;
  sawFlop: boolean;
  reachedShowdown: boolean;
  board: CardCode[];
  potTotal: number;
  rakeCollected: number;
  actions: HandActionRecord[];
  /** Unmatched showdown chips, included in gross commitments but excluded from winners. */
  uncalledReturn?: { playerId: string; amount: number };
  winners: Array<{
    playerId: string;
    amount: number;
    handName?: string;
  }>;
}

export interface BuyInResult {
  approved: boolean;
  grantedStack: number;
  reason?: string;
}

export interface CashOutResult {
  creditedCoins: number;
}

export interface RakeResult {
  rakeAmount: number;
  netPotAfterRake: number;
}

/**
 * Clean architectural seam between the Poker Room Server and the Coin Economy.
 * Build 1 uses `casualEconomyAdapter` (no DB/Auth required).
 * Phase 2 swaps in a server-authoritative wallet adapter without changing the poker engine.
 */
export interface EconomyAdapter {
  readonly mode: GameMode;
  onPlayerBuyIn(params: {
    playerId: string;
    roomCode: string;
    requestedAmount: number;
    tierId?: StakeTierId;
  }): Promise<BuyInResult>;
  onPlayerCashOut(params: {
    playerId: string;
    roomCode: string;
    remainingStack: number;
    tierId?: StakeTierId;
  }): Promise<CashOutResult>;
  calculateRake(params: {
    potTotal: number;
    bigBlind: number;
    sawFlop: boolean;
    tierId?: StakeTierId;
  }): RakeResult;
  onHandCompleted(record: CompletedHandRecord): Promise<void>;
}
