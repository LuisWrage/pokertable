import type { BadgeId, ChipSkinId, DeckId, FrameId, RimId, TableSkinId, TitleId, WinEffectId } from '../cosmetics/loadout';
import { evaluateHand, potsOf, type PotContribution } from '../engine/pokerEngine';
import type { CardCode, HandLogEntry, PlayerActionType, PublicSeatState, PublicTableState, Street } from '../types/protocol';

/**
 * A finished hand as it can be watched again. It holds what lay open for everybody and, only if that player wants it, the
 * cards of the one who shares it. Seats are turned so that this player sits on seat 0; nobody's id is in it.
 */
export interface HandReplay {
  v: 1;
  /** When the hand ended (epoch ms). */
  at: number;
  maxSeats: number;
  sb: number;
  bb: number;
  skin?: TableSkinId;
  dealer: number;
  sbSeat: number;
  bbSeat: number;
  /** Everybody dealt in, by seat. */
  seats: ReplaySeat[];
  actions: ReplayAction[];
  board: CardCode[];
  /** The board came twice: this is the first one, `board` the second, and the seats that took each half. */
  twice?: { board: CardCode[]; first: number[]; second: number[] };
  /** Board cards uncovered after a hand that ended early. */
  rabbit?: CardCode[];
  /** Chips nobody had called, handed back when the betting closed. */
  back?: { seat: number; chips: number };
  wins: Array<{ seat: number; chips: number; hand?: string }>;
}

export interface ReplayLook {
  frame?: FrameId;
  rim?: RimId;
  deck?: DeckId;
  badge?: BadgeId;
  title?: TitleId;
  chips?: ChipSkinId;
  win?: WinEffectId;
}

export interface ReplaySeat {
  seat: number;
  name: string;
  /** Before the blinds. */
  stack: number;
  look?: ReplayLook;
  /** Two entries; null: this one stayed face down. Absent: neither was seen. */
  cards?: Array<CardCode | null>;
  /** When the cards lay open: at the showdown (after an all-in from there on) or afterwards. Absent: only the sharer saw them. */
  open?: 'showdown' | 'after';
}

type ReplayStreet = Exclude<Street, 'waiting' | 'showdown'>;

interface ReplayAction {
  seat: number;
  street: ReplayStreet;
  action: PlayerActionType;
  /** Chips this action put in. */
  chips: number;
}

export interface ReplayFrame {
  state: PublicTableState;
  /** How long it stands before the next one. */
  holdMs: number;
  /** Where the jump buttons land. */
  mark: ReplayStreet | 'end';
}

const HOLD = { deal: 2_400, action: 1_250, street: 2_000, runout: 2_300, allInCalled: 2_600, afterShow: 2_600, half: 3_000, end: 4_500 } as const;
const STREETS: readonly ReplayStreet[] = ['preflop', 'flop', 'turn', 'river'];
const CARDS_ON: Record<ReplayStreet, number> = { preflop: 0, flop: 3, turn: 4, river: 5 };
const playerOf = (seat: number) => `seat-${seat}`;

/** Both cards of the sharer are known: the hand is watched from their chair. */
export const watchesFromSeat = (r: HandReplay): 0 | null => (r.seats.find((s) => s.seat === 0)?.cards?.every(Boolean) ? 0 : null);

/**
 * The hand as the snapshots the table would have received, one per event. The chips are worked out from the actions the
 * same way the server does it (party/table/), so the table plays a replay with its usual movements.
 */
export function replayFrames(r: HandReplay): ReplayFrame[] {
  const viewer = watchesFromSeat(r);
  const handId = `replay-${r.at}`;
  const frames: ReplayFrame[] = [];
  const contrib = new Map<number, PotContribution>(r.seats.map((s) => [s.seat, { playerId: playerOf(s.seat), seatIndex: s.seat, committed: 0, folded: false }]));
  const seats = new Map<number, PublicSeatState>(r.seats.map((s) => [s.seat, {
    ...s.look, seatIndex: s.seat, playerId: playerOf(s.seat), name: s.name, stack: s.stack, currentBet: 0, totalCommitted: 0,
    status: 'active', isHost: false, isConnected: true, hasCards: true, holeCards: s.seat === viewer ? (s.cards as CardCode[]) : null,
  }]));
  let state: PublicTableState = {
    roomCode: 'REPLAY',
    config: {
      roomCode: 'REPLAY', mode: 'casual', maxSeats: r.maxSeats, smallBlind: r.sb, bigBlind: r.bb, startingStack: r.bb * 100, turnTimerSec: 25,
      allowRabbitHunt: true, fillEmptySeatsWithBots: false, ...(r.skin ? { tableSkinId: r.skin } : {}),
    },
    isPaused: false, handId, actionSeq: 1, street: 'preflop', board: [], potTotal: 0, sidePots: [],
    dealerSeatIndex: r.dealer, sbSeatIndex: r.sbSeat, bbSeatIndex: r.bbSeat, activeSeatIndex: r.actions[0]?.seat ?? null,
    turnDeadlineTs: null, currentHighBet: r.bb, minRaiseTo: r.bb * 2, seats: [], ledger: [], lastHandLog: null, pendingRebuys: [],
    rabbitHuntCards: [], uncalledReturn: null, canDealerRevealRemainingBoard: false, nextHandAt: null, showWindowHandId: null,
  };
  const committed = () => [...contrib.values()].reduce((sum, c) => sum + c.committed, 0);
  const push = (holdMs: number, mark: ReplayFrame['mark'], change: Partial<PublicTableState>) => {
    state = { ...state, ...change, actionSeq: state.actionSeq + 1, seats: Array.from({ length: r.maxSeats }, (_, i) => (seats.has(i) ? { ...seats.get(i)! } : null)) };
    frames.push({ state, holdMs, mark });
  };
  const pay = (seat: PublicSeatState, chips: number) => {
    seat.stack -= chips;
    seat.currentBet += chips;
    seat.totalCommitted += chips;
    contrib.get(seat.seatIndex)!.committed += chips;
  };
  const uncover = (s: ReplaySeat) => {
    const seat = seats.get(s.seat)!;
    seat.holeCards = s.cards!.map((c) => c ?? ('' as CardCode));
    seat.revealSeq = (seat.revealSeq ?? 0) + 1;
    return seat;
  };

  for (const [index, blind, label] of [[r.sbSeat, r.sb, 'SB'], [r.bbSeat, r.bb, 'BB']] as const) {
    const seat = seats.get(index)!;
    const chips = Math.min(blind, seat.stack);
    pay(seat, chips);
    seat.lastActionLabel = `${label} ${chips}`;
    if (seat.stack === 0) seat.status = 'allin';
  }
  push(HOLD.deal, 'preflop', { potTotal: committed() });

  /** The street is over: bets go to the middle, chips nobody called go back. */
  const closeStreet = (last: boolean): Partial<PublicTableState> => {
    for (const seat of seats.values()) {
      seat.currentBet = 0;
      if (seat.status === 'active') seat.lastActionLabel = undefined;
    }
    if (last && r.back) {
      const owner = seats.get(r.back.seat)!;
      owner.stack += r.back.chips;
      owner.totalCommitted -= r.back.chips;
      contrib.get(r.back.seat)!.committed -= r.back.chips;
    }
    return {
      potTotal: committed(), sidePots: potsOf([...contrib.values()]), currentHighBet: 0, activeSeatIndex: null,
      ...(last && r.back ? { uncalledReturn: { handId, playerId: playerOf(r.back.seat), seatIndex: r.back.seat, amount: r.back.chips } } : {}),
    };
  };
  const live = () => [...contrib.values()].filter((c) => !c.folded);
  const boardOf = (street: ReplayStreet) => ({ street, board: r.board.slice(0, CARDS_ON[street]) });

  r.actions.forEach((a, i) => {
    const seat = seats.get(a.seat)!;
    const highBefore = state.currentHighBet;
    pay(seat, a.chips);
    if (a.action === 'fold') {
      seat.status = 'folded';
      contrib.get(a.seat)!.folded = true;
      if (a.seat !== viewer) seat.holeCards = null;
    } else if (seat.stack === 0) seat.status = 'allin';
    seat.lastActionLabel = labelOf(a, seat, highBefore);
    const next = r.actions[i + 1];
    if (next?.street === a.street) {
      push(HOLD.action, a.street, { activeSeatIndex: next.seat, currentHighBet: Math.max(highBefore, seat.currentBet), potTotal: committed() });
    } else if (next) {
      push(HOLD.street, next.street, { ...closeStreet(false), ...boardOf(next.street), activeSeatIndex: next.seat });
    }
  });

  const lastStreet = r.actions.at(-1)?.street ?? 'preflop';
  const showdown = live().length > 1;
  let closed: Partial<PublicTableState> = showdown ? closeStreet(true) : { potTotal: committed(), currentHighBet: 0, activeSeatIndex: null };
  if (showdown && lastStreet !== 'river') {
    // All in: the hands lie open and the board runs out. The last card comes together with the result.
    for (const s of r.seats) if (s.open === 'showdown' && !contrib.get(s.seat)!.folded) uncover(s).shownCardIndices = [0, 1];
    push(HOLD.allInCalled, lastStreet, closed);
    const missing = STREETS.slice(STREETS.indexOf(lastStreet) + 1);
    if (r.twice) {
      const { board, first } = r.twice;
      const live = r.seats.filter((s) => s.open === 'showdown' && !contrib.get(s.seat)!.folded);
      const madeBy = new Map(live.map((s) => [s.seat, evaluateHand([...(s.cards as CardCode[]), ...board]).name]));
      for (const street of missing) push(HOLD.runout, street, { street, board: board.slice(0, CARDS_ON[street]), twice: { run: 1, winners: null } });
      for (const [seat, hand] of madeBy) seats.get(seat)!.lastActionLabel = hand;
      const winners = first.map((seat) => ({ playerId: playerOf(seat), name: r.seats.find((s) => s.seat === seat)!.name, hand: madeBy.get(seat)! }));
      push(HOLD.half, 'river', { twice: { run: 1, winners } });
      for (const seat of madeBy.keys()) seats.get(seat)!.lastActionLabel = undefined;
      push(HOLD.runout, lastStreet, { ...boardOf(lastStreet), twice: { run: 2, winners } });
    }
    for (const street of missing.slice(0, -1)) push(HOLD.runout, street, boardOf(street));
    closed = {};
  }

  // The result: names of the hands, the pots to the winners.
  if (showdown) {
    for (const s of r.seats) {
      if (contrib.get(s.seat)!.folded || s.open !== 'showdown') continue;
      const seat = seats.get(s.seat)!;
      if (!seat.shownCardIndices) uncover(s);
      seat.lastActionLabel = evaluateHand([...(s.cards as CardCode[]), ...r.board]).name;
    }
  }
  for (const w of r.wins) {
    const seat = seats.get(w.seat)!;
    seat.stack += w.chips;
    if (!showdown) seat.lastActionLabel = `Gewinnt ${w.chips}`;
  }
  const log = logOf(r, handId, showdown, contrib);
  for (const seat of seats.values()) Object.assign(seat, { currentBet: 0, totalCommitted: 0 });
  const late = r.seats.filter((s) => s.open === 'after' && s.cards);
  push(late.length || r.rabbit?.length ? HOLD.afterShow : HOLD.end, 'end', {
    ...closed, ...(showdown ? { street: 'showdown' as const, board: r.board } : {}), potTotal: 0, sidePots: [], lastHandLog: log,
  });
  if (r.rabbit?.length) push(HOLD.end, 'end', { rabbitHuntCards: r.rabbit });
  for (const s of late) {
    uncover(s).shownCardIndices = [0, 1].filter((i) => s.cards![i]);
    push(HOLD.end, 'end', {});
  }
  return frames;
}

function labelOf(a: ReplayAction, seat: PublicSeatState, highBefore: number): string {
  if (a.action === 'fold') return 'Fold';
  if (a.action === 'check') return 'Check';
  if (a.action === 'call') return `Call ${a.chips}`;
  if (a.action === 'allin') return `All-In ${seat.currentBet > highBefore ? seat.currentBet : a.chips}`;
  return `${a.action === 'bet' ? 'Bet' : 'Raise'} ${seat.currentBet}`;
}

function logOf(r: HandReplay, handId: string, showdown: boolean, contrib: ReadonlyMap<number, PotContribution>): HandLogEntry {
  const nameOf = (seat: number) => r.seats.find((s) => s.seat === seat)!.name;
  const winnerNet = Object.fromEntries(r.wins.map((w) => [playerOf(w.seat), w.chips - contrib.get(w.seat)!.committed]));
  const tabled = showdown ? r.seats.filter((s) => s.open === 'showdown') : [];
  return {
    handId, timestamp: r.at, summary: '', sawFlop: r.board.length > 0, rakeCollected: 0, winnerNet,
    winners: r.wins.map((w) => ({ playerId: playerOf(w.seat), name: nameOf(w.seat), amount: w.chips, ...(w.hand ? { handName: w.hand } : {}) })),
    board: r.board,
    ...(r.twice ? { twice: { board: r.twice.board, first: r.twice.first.map(playerOf), second: r.twice.second.map(playerOf) } } : {}),
    revealedHands: tabled.map((s) => ({ seatIndex: s.seat, playerId: playerOf(s.seat), playerName: s.name, cards: s.cards!, isWinner: r.wins.some((w) => w.seat === s.seat) })),
    ...(r.back ? { uncalledReturn: { playerId: playerOf(r.back.seat), amount: r.back.chips } } : {}),
    actions: [],
  };
}
