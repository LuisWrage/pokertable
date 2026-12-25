import type { CardCode, PlayerActionType, Street } from './protocol';

export type GameMode = 'casual' | 'competitive';

export type StakeTierId =
  | 'tier-1-backroom'
  | 'tier-2-green-salon'
  | 'tier-3-walnut-lounge'
  | 'tier-4-monte-carlo'
  | 'tier-5-high-roller';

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
 * The room keeps the last ones in memory. Playing-style bonuses (docs/ECONOMY_ROADMAP.md) would be computed from it.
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

interface BuyInResult {
  approved: boolean;
  grantedStack: number;
  reason?: string;
}

interface CashOutResult {
  creditedCoins: number;
}

export interface RakeResult {
  rakeAmount: number;
  netPotAfterRake: number;
}

/**
 * The seam between the table and a coin economy. Every table uses `createCasualEconomyAdapter()`; the planned coins
 * (docs/ECONOMY_ROADMAP.md) would come in as a second adapter, without a change to table or engine.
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
