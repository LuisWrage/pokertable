import type { ClientMessage } from '../../shared/types/protocol';
import { choose } from '../botProfile';
import { newPlayerId, type PlayerMeta, type SeatReservation } from './model';
import type { Table } from './table';

/** Who gets which chair: free chairs, chairs of bots, chairs promised for after the hand, guests who make room. */
export class Chairs {
  readonly claimed = new Set<number>();
  /** Bot seats claimed by spectators during a running hand (seatIndex -> reservation). */
  readonly promised = new Map<number, SeatReservation>();

  constructor(private readonly table: Table) {}

  /** A closed casual socket cannot permanently block a public chair. Dealt seats finish first. */
  releaseAbsent(): void {
    for (const meta of [...this.table.players.values()]) {
      if (meta.isBot || meta.invited || meta.connIds.size || meta.seatIndex === null) continue;
      const seat = this.table.seatOf(meta);
      if (!seat || this.table.isParticipant(seat)) continue;
      const remaining = this.table.seating.vacate(meta);
      void this.table.seating.cashOut(meta.playerId, remaining);
    }
  }

  /**
   * Public casual: an empty chair first, otherwise a server seat makes room (between hands at once, else right after
   * the hand via the takeover reservation). So up to six people can sit; bots never keep a person out.
   * Table created by a player: a free chair the person picked is theirs, and an invited guest who finds only people
   * takes the chair of a random one who came in through the public list.
   */
  forPublicGuest(connId: string, invited = false, wanted = -1, promised = false): number {
    const seats = this.table.state.seats;
    if (this.table.isOpenTable() && wanted >= 0 && wanted < seats.length && !seats[wanted] && !this.claimed.has(wanted)
      && !this.promised.has(wanted)) return wanted;
    const free = seats.findIndex((s, i) => !s && !this.claimed.has(i) && !this.promised.has(i));
    if (free >= 0) return free;
    const own = [...this.promised].find(([, r]) => r.connId === connId)?.[0];
    if (own !== undefined) return own;
    const bots = seats.flatMap((s, i) => (s && this.table.isBotSeat(i) && !this.promised.has(i) && !this.claimed.has(i) ? [s] : []));
    // Friends somebody brought along are the last to get up for a person, whatever the others are holding.
    const others = bots.filter((s) => !this.table.players.get(s.playerId)?.companion);
    const asked = others.length ? others : bots;
    // After the hand: the chair that was announced, unless another one is free by now.
    const holder = promised ? this.table.players.get(seats[wanted]?.playerId ?? '') : undefined;
    if (holder && (holder.isBot || (invited && this.mustYield(holder)))) return wanted;
    const bot = asked.find((s) => !this.table.isParticipant(s)) ?? asked.find((s) => !this.table.isLive(s)) ?? asked[0];
    if (bot || !invited) return bot?.seatIndex ?? -1;
    const strangers = seats.flatMap((s, i) => {
      const m = s && this.table.players.get(s.playerId);
      return m && this.mustYield(m) && !this.promised.has(i) && !this.claimed.has(i) ? [i] : [];
    });
    return strangers.length ? choose(strangers, this.table.botRng) : -1;
  }

  /** Bots make room for a person. At a private table a friend somebody brought along keeps the chair. */
  givesWay(meta: PlayerMeta): boolean {
    return meta.isBot && (!meta.companion || this.table.isPublic());
  }

  /** People from the public list make room for invited guests; the host and invited guests who are here never do. */
  mustYield(meta: PlayerMeta): boolean {
    return this.table.isOpenTable() && !meta.isBot && (!meta.invited || !meta.connIds.size) && meta.playerId !== this.table.host.playerId;
  }

  /** The person keeps watching with their stack remembered, like after getting up. */
  async yield(meta: PlayerMeta): Promise<void> {
    for (const cid of meta.connIds) {
      this.table.sendError(cid, 'SEAT_YIELDED', 'Der Tisch war voll und ein eingeladener Gast hat deinen Platz bekommen. Du schaust jetzt zu.');
    }
    const remaining = this.table.seating.vacate(meta);
    await this.table.seating.cashOut(meta.playerId, remaining);
  }

  /** The wanted chair, or the next free one when somebody was faster. */
  freeOr(wanted: number): number {
    const free = (i: number) => !this.table.state.seats[i] && !this.claimed.has(i) && !this.promised.has(i);
    return this.table.clockwiseFrom(wanted).find(free) ?? wanted;
  }

  promise(connId: string, seatIndex: number, msg: Extract<ClientMessage, { type: 'seat:join' }>): void {
    this.dropPromisesTo(connId);
    const reservationId = newPlayerId();
    this.promised.set(seatIndex, { connId, reservationId, msg });
    const seat = this.table.state.seats[seatIndex];
    if (seat) seat.reservedForPlayerId = reservationId;
    const sitting = seat && this.table.players.get(seat.playerId);
    if (sitting && !sitting.isBot) {
      for (const cid of sitting.connIds) {
        this.table.sendError(cid, 'SEAT_YIELDING', 'Nach dieser Hand bekommt ein eingeladener Gast deinen Platz.');
      }
    }
    this.table.sendError(connId, 'SEAT_RESERVED', this.table.isPublic()
      ? 'Ein Platz wird frei. Du sitzt ab der nächsten Hand am Tisch.'
      : 'Platz reserviert. Du übernimmst ihn direkt nach dieser Hand.');
    this.table.view.broadcast();
  }

  dropPromisesTo(connId: string): void {
    for (const [seatIndex, r] of [...this.promised]) {
      if (r.connId !== connId) continue;
      this.promised.delete(seatIndex);
      const seat = this.table.state.seats[seatIndex];
      if (seat) seat.reservedForPlayerId = null;
    }
  }

  /** Right after a hand: every reserving spectator takes over the bot chair (the bot leaves first). */
  async keepPromises(): Promise<void> {
    for (const [seatIndex, r] of [...this.promised]) {
      this.promised.delete(seatIndex);
      const seat = this.table.state.seats[seatIndex];
      if (seat) seat.reservedForPlayerId = null;
      const conn = this.table.conns.get(r.connId);
      if (!conn) continue;
      await this.table.seating.handleJoin(r.connId, conn, { ...r.msg, seatIndex }, r.reservationId);
    }
  }

  /**
   * Seat for a joining competitive player: the requested chair if free, else any free chair, else a simulated
   * opponent's chair (taken over at once between hands, reserved while it holds cards). -1 = table full of humans.
   */
  forCompetitivePlayer(requested: number): number {
    const n = this.table.state.config.maxSeats;
    const inRange = (i: number) => Number.isInteger(i) && i >= 0 && i < n;
    const free = (i: number) => !this.table.state.seats[i] && !this.claimed.has(i) && !this.table.matchmaking.isHeld(i);
    const simSeat = (i: number) => this.table.isBotSeat(i) && !this.promised.has(i) && !this.claimed.has(i);
    const idleSim = (i: number) => simSeat(i) && !this.table.isParticipant(this.table.state.seats[i]!);
    const all = Array.from({ length: n }, (_, i) => i);
    for (const test of [free, idleSim, simSeat]) {
      if (inRange(requested) && test(requested)) return requested;
      const hit = all.find(test);
      if (hit !== undefined) return hit;
    }
    return -1;
  }
}
