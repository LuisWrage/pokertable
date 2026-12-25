import { lostCallOf } from '../../shared/replay/lostCall';
import { momentOf, netOf, sentenceOf } from '../../shared/replay/handMoment';
import type { HandReplay, ReplayLook, ReplaySeat } from '../../shared/replay/handReplay';
import type { CardCode, HandLogEntry, KeptHand } from '../../shared/types/protocol';
import type { HandState, PlayerMeta, Seated } from './model';
import type { Table } from './table';

/** Finished hands a table remembers. */
const MAX_KEPT = 50;

const LOOK = ['frame', 'rim', 'deck', 'badge', 'title', 'chips', 'win'] as const;

interface Kept {
  handId: string;
  /** Seats as they are at the table, with nothing but what lay open. */
  replay: HandReplay;
  /** Who sat where. */
  who: Map<number, { playerId: string; seated: Seated | null }>;
  /** Hole cards by player. Each player only ever gets their own. */
  hole: Map<string, CardCode[]>;
  /** Links that exist already, by player and choice. */
  links: Map<string, Promise<SharedLink | null>>;
}

export interface SharedLink {
  id: string;
  /** Whoever has it may delete the hand. Only for guests, an account needs none. */
  key: string | null;
}

/** Where shared hands live (worker/handShelf.ts). A table without one keeps its hands to itself. */
export interface HandShelf {
  /** `people`: who sits on which seat of the replay, seat 0 is the one who shares. Null: not stored. */
  put(replay: HandReplay, people: ReadonlyMap<number, Seated>, now: number): Promise<SharedLink | null>;
}

/** The last hands of this table, so that a player can look back at them and share one. */
export class KeptHands {
  private readonly hands: Kept[] = [];
  /** The hand that is running: names, stacks and looks from before the blinds. */
  private start: { handId: string; seats: ReplaySeat[]; who: Kept['who'] } | null = null;

  constructor(private readonly table: Table) {}

  /** The cards are about to be dealt. */
  begin(hand: HandState): void {
    const seats: ReplaySeat[] = [];
    const who: Kept['who'] = new Map();
    for (const { playerId, seatIndex } of hand.contrib.values()) {
      const seat = this.table.state.seats[seatIndex]!;
      const look = Object.fromEntries(LOOK.filter((key) => seat[key]).map((key) => [key, seat[key]])) as ReplayLook;
      seats.push({ seat: seatIndex, name: seat.name, stack: hand.starts.get(playerId)!.startChips, ...(Object.keys(look).length ? { look } : {}) });
      who.set(seatIndex, { playerId, seated: this.table.seating.whoIs(playerId) });
    }
    this.start = { handId: hand.handId, seats, who };
  }

  /** The hand is over and paid. */
  add(hand: HandState, log: HandLogEntry): void {
    const { start } = this;
    this.start = null;
    if (start?.handId !== hand.handId) return;
    const { config } = this.table.state;
    const seatOf = (playerId: string) => hand.contrib.get(playerId)!.seatIndex;
    const tabled = new Map((log.revealedHands ?? []).map((h) => [h.seatIndex, h.cards]));
    const hole: Kept['hole'] = new Map();
    for (const { playerId, seatIndex } of hand.contrib.values()) {
      const seat = this.table.state.seats[seatIndex];
      if (seat?.playerId === playerId && seat.serverHoleCards?.length === 2) hole.set(playerId, [...seat.serverHoleCards]);
    }
    const kept: Kept = {
      handId: hand.handId, who: start.who, hole, links: new Map(),
      replay: {
        v: 1, at: log.timestamp, maxSeats: config.maxSeats, sb: hand.smallBlind, bb: hand.bigBlind,
        ...(config.tableSkinId ? { skin: config.tableSkinId } : {}),
        dealer: hand.dealerSeat, sbSeat: hand.sbSeat, bbSeat: hand.bbSeat,
        seats: start.seats.map((s) => (tabled.has(s.seat) ? { ...s, cards: tabled.get(s.seat)!, open: 'showdown' as const } : s)),
        actions: hand.actions.map((a) => ({ seat: a.seatIndex, street: a.street, action: a.action, chips: a.amount })),
        board: [...log.board],
        ...(log.twice ? { twice: { board: log.twice.board, first: log.twice.first.map(seatOf), second: log.twice.second.map(seatOf) } } : {}),
        ...(hand.uncalledReturn ? { back: { seat: seatOf(hand.uncalledReturn.playerId), chips: hand.uncalledReturn.amount } } : {}),
        wins: log.winners.map((w) => ({ seat: seatOf(w.playerId), chips: w.amount, ...(w.handName ? { hand: w.handName } : {}) })),
      },
    };
    this.hands.push(kept);
    if (this.hands.length > MAX_KEPT) this.hands.shift();
    for (const { playerId } of hand.contrib.values()) this.tell(kept, playerId);
  }

  /** Somebody showed cards after the hand. */
  showed(hand: HandState, playerId: string, cards: Array<CardCode | null>): void {
    const kept = this.of(hand.handId);
    const seat = kept?.replay.seats.find((s) => kept.who.get(s.seat)?.playerId === playerId);
    if (!kept || !seat || seat.open === 'showdown') return;
    seat.cards = cards;
    seat.open = 'after';
    kept.links.clear();
    this.tell(kept, playerId);
  }

  /** The board cards that would have come were uncovered. */
  uncovered(hand: HandState, cards: CardCode[]): void {
    const kept = this.of(hand.handId);
    if (!kept) return;
    kept.replay.rabbit = [...cards];
    kept.links.clear();
  }

  sendList(connId: string, meta: PlayerMeta): void {
    const hands = this.hands.filter((k) => [...k.who.values()].some((w) => w.playerId === meta.playerId)).map((k) => this.rowOf(k, meta.playerId)).reverse();
    this.table.send(connId, { type: 'hand:list', hands });
  }

  /** Writes the hand down for everybody who gets the link. The table plays on meanwhile. */
  share(connId: string, meta: PlayerMeta, handId: string, own: boolean): void {
    const kept = this.of(handId);
    const shelf = this.table.handShelf;
    const fail = () => this.table.sendError(connId, 'SHARE_FAILED', 'Die Hand lässt sich gerade nicht teilen. Bitte versuch es gleich noch einmal.');
    if (!kept || !shelf || ![...kept.who.values()].some((w) => w.playerId === meta.playerId)) return fail();
    const choice = `${meta.playerId}:${own}`;
    let link = kept.links.get(choice);
    if (!link) {
      const { maxSeats } = kept.replay;
      const mine = this.seatIn(kept, meta.playerId);
      const people = new Map<number, Seated>();
      for (const [seat, { playerId, seated }] of kept.who) {
        const person = playerId === meta.playerId ? this.table.seating.whoIs(playerId) : seated;
        if (person) people.set(turned(seat, mine, maxSeats), person);
      }
      link = shelf.put(this.replayFor(kept, meta.playerId, own), people, this.table.now()).catch((err: unknown) => {
        this.table.logger.error('[table] hand not shared', err);
        return null;
      });
      kept.links.set(choice, link);
    }
    void link.then((made) => {
      if (made) return this.table.send(connId, { type: 'hand:shared', handId, own, id: made.id, key: made.key });
      kept.links.delete(choice);
      fail();
    });
  }

  /** Tells the player at once when their hand is one worth sharing. */
  private tell(kept: Kept, playerId: string): void {
    const meta = this.table.players.get(playerId);
    if (!this.table.handShelf || !meta || meta.isBot) return;
    const row = this.rowOf(kept, playerId);
    if (!row.moment) return;
    for (const connId of meta.connIds) this.table.send(connId, { type: 'hand:moment', hand: row });
  }

  private rowOf(kept: Kept, playerId: string): KeptHand {
    const open = this.replayFor(kept, playerId, false);
    const whole = this.replayFor(kept, playerId, true);
    const hidden = kept.hole.has(playerId) && !open.seats.find((s) => s.seat === 0)!.cards?.every(Boolean);
    const lostCall = lostCallOf(whole);
    return {
      handId: kept.handId, at: kept.replay.at, net: netOf(open), sentence: sentenceOf(open), moment: momentOf(whole) !== null,
      ...(hidden ? { withOwnCards: sentenceOf(whole) } : {}),
      ...(lostCall ? { lostCall } : {}),
    };
  }

  /** The hand from this player's chair, with their own cards if they want them in it. */
  private replayFor(kept: Kept, playerId: string, own: boolean): HandReplay {
    const { replay } = kept;
    const mine = this.seatIn(kept, playerId);
    const turn = (seat: number) => turned(seat, mine, replay.maxSeats);
    const hole = own ? kept.hole.get(playerId) : undefined;
    return {
      ...replay,
      dealer: turn(replay.dealer), sbSeat: turn(replay.sbSeat), bbSeat: turn(replay.bbSeat),
      seats: replay.seats.map((s) => ({ ...s, seat: turn(s.seat), ...(hole && s.seat === mine && s.open !== 'showdown' ? { cards: hole } : {}) })).sort((a, b) => a.seat - b.seat),
      actions: replay.actions.map((a) => ({ ...a, seat: turn(a.seat) })),
      ...(replay.back ? { back: { ...replay.back, seat: turn(replay.back.seat) } } : {}),
      ...(replay.twice ? { twice: { ...replay.twice, first: replay.twice.first.map(turn), second: replay.twice.second.map(turn) } } : {}),
      wins: replay.wins.map((w) => ({ ...w, seat: turn(w.seat) })),
    };
  }

  private seatIn(kept: Kept, playerId: string): number {
    return [...kept.who].find(([, w]) => w.playerId === playerId)![0];
  }

  private of(handId: string): Kept | undefined {
    return this.hands.find((k) => k.handId === handId);
  }
}

/** Seat numbers with `mine` as number 0. */
const turned = (seat: number, mine: number, maxSeats: number) => (seat - mine + maxSeats) % maxSeats;
