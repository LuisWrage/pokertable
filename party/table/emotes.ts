import { canUseSticker } from '../../src/cosmetics/loadout';
import type { ServerSeatState } from '../../src/engine/pokerEngine';
import { isGoodHandForTomato, type TomatoTriggerInput } from '../../src/utils/tomatoTrigger';
import { balancing } from '../config/balancing.config';
import type { PokerTable } from '../pokerTable';
import { randomHex } from '../roomConfig';
import type { ConnInfo, PlayerMeta } from './model';

/** Stickers and tomatoes: neither changes the state of the table, both are broadcast on their own. */
export class Emotes {
  private tomatoSeq = 0;

  constructor(private readonly table: PokerTable) {}

  handleSticker(connId: string, conn: ConnInfo, meta: PlayerMeta, emojiId: string): void {
    if (!canUseSticker(emojiId)) {
      this.table.sendError(connId, 'UNKNOWN_EMOJI', 'Unbekannter Sticker.');
      return;
    }
    const ts = this.table.now();
    // Keyed per player AND per connection: leaving / rejoining (even as a new identity)
    // or a second tab cannot reset the cooldown.
    if (ts - Math.max(meta.lastEmojiTs, conn.lastEmojiTs) < this.table.timings.emojiCooldownMs) {
      this.table.sendError(connId, 'RATE_LIMITED', 'Nicht so schnell mit den Stickern.');
      return;
    }
    meta.lastEmojiTs = ts;
    conn.lastEmojiTs = ts;
    this.table.broadcast({ type: 'emoji:broadcast', seatIndex: meta.seatIndex!, playerId: meta.playerId, emojiId, ts });
    this.table.botSocial.inviteReplies(meta.playerId, 'emoteReply', emojiId, balancing.reactions.maxRepliesHuman);
  }

  private sendTomatoCharge(meta: PlayerMeta): void {
    const c = meta.tomatoCharge;
    const charge = c ? { handId: c.handId, expiresAt: c.expiresAt, remainingMs: Math.max(0, c.expiresAt - this.table.now()) } : null;
    for (const cid of meta.connIds) this.table.send(cid, { type: 'table:tomatoCharge', charge });
  }

  /** Grants one tomato for the current hand when the (private) hole cards qualify. Never broadcasts cards. */
  maybeGrantTomato(seat: ServerSeatState, input: TomatoTriggerInput): void {
    const hand = this.table.hand;
    const meta = this.table.players.get(seat.playerId);
    if (!hand || !meta || meta.seatIndex !== seat.seatIndex) return;
    if (meta.tomatoCharge?.handId === hand.handId) return; // exactly one per hand
    if (!isGoodHandForTomato(input)) return;
    meta.tomatoCharge = { handId: hand.handId, expiresAt: this.table.now() + this.table.timings.tomatoWindowMs };
    this.sendTomatoCharge(meta);
  }

  /** A hand ended: tomatoes earned in an earlier hand are gone (window = until the next hand ends). */
  expireStaleTomatoes(currentHandId: string): void {
    for (const meta of this.table.players.values()) {
      if (meta.tomatoCharge && meta.tomatoCharge.handId !== currentHandId) {
        meta.tomatoCharge = null;
        this.sendTomatoCharge(meta);
      }
    }
  }

  handleThrowTomato(connId: string, meta: PlayerMeta, targetSeatIndex: number): void {
    const charge = meta.tomatoCharge;
    const ts = this.table.now();
    if (!charge || charge.expiresAt <= ts) {
      if (charge) {
        meta.tomatoCharge = null;
        this.sendTomatoCharge(meta);
      }
      this.table.sendError(connId, 'NO_TOMATO', 'Keine Tomate verfügbar.');
      return;
    }
    const fromSeatIndex = meta.seatIndex;
    if (fromSeatIndex === null) {
      this.table.sendError(connId, 'NOT_SEATED', 'Du sitzt nicht am Tisch.');
      return;
    }
    const target =
      targetSeatIndex >= 0 && targetSeatIndex < this.table.state.seats.length ? this.table.state.seats[targetSeatIndex] : null;
    if (!target || targetSeatIndex === fromSeatIndex) {
      this.table.sendError(connId, 'BAD_TOMATO_TARGET', 'Wähle einen anderen besetzten Platz.');
      return;
    }
    // Consume first: one throw per charge, no matter how many frames arrive.
    meta.tomatoCharge = null;
    this.sendTomatoCharge(meta);
    this.throwTomato(fromSeatIndex, targetSeatIndex, ts);
    // Only a human throw triggers a response, never a reply chain.
    if (target.isBot) this.table.botSocial.react(target.playerId, 'hit', meta.playerId);
  }

  throwTomato(fromSeatIndex: number, targetSeatIndex: number, ts: number): void {
    this.table.broadcast({
      type: 'table:tomatoThrown',
      id: `t${++this.tomatoSeq}-${randomHex(4)}`,
      fromSeatIndex,
      targetSeatIndex,
      thrownAt: ts,
      ...(this.table.state.seats[fromSeatIndex]?.throw ? { motif: this.table.state.seats[fromSeatIndex]!.throw } : {}),
    });
  }
}
