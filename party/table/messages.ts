import type { ClientMessage } from '../../shared/types/protocol';
import { parseClientMessage } from '../clientMessages';
import { applyLoadout } from './model';
import { LIMITS } from './options';
import type { Table } from './table';

/** Messages of the players: checked, queued one after another and handed to the part of the table they concern. */
export class Messages {
  queued = 0;

  constructor(private readonly table: Table) {}

  /** Raw inbound frame from a WebSocket. Flood control happens here, before anything is queued. */
  receive(connId: string, raw: unknown): Promise<void> {
    if (!this.table.connections.takeToken(connId)) return Promise.resolve();
    if (this.queued >= LIMITS.maxQueuedMessages) {
      this.table.sendError(connId, 'SERVER_BUSY', 'Der Tisch ist gerade überlastet. Bitte versuch es gleich noch einmal.');
      return Promise.resolve();
    }
    const parsed = parseClientMessage(raw);
    if (!parsed.ok) {
      this.table.sendError(connId, parsed.code, parsed.message);
      return Promise.resolve();
    }
    return this.handle(connId, parsed.msg);
  }

  /** Structurally validated client message. */
  handle(connId: string, msg: ClientMessage): Promise<void> {
    this.queued += 1;
    return this.table.enqueue(() => this.dispatch(connId, msg)).finally(() => {
      this.queued -= 1;
    });
  }

  private async dispatch(connId: string, msg: ClientMessage): Promise<void> {
    const conn = this.table.conns.get(connId);
    if (!conn) return; // connection already gone
    if (msg.type === 'seat:join') {
      await this.table.seating.handleJoin(connId, conn, msg);
      return;
    }
    // Password rooms: an unauthorized socket may only authorize itself via seat:join.
    if (!conn.authorized) return;
    // Whoever looks back at the evening has got up already.
    if (msg.type === 'evening:next') {
      this.table.evening.goOn(conn.playerId ?? conn.lastPlayerId, msg.code);
      this.table.view.broadcast();
      return;
    }
    const seated = conn.playerId ? this.table.players.get(conn.playerId) ?? null : null;
    if (!seated) {
      this.table.sendError(connId, 'NOT_SEATED', 'Du sitzt nicht am Tisch.');
      return;
    }
    if (this.table.isCompetitive()) {
      // Fixed competitive rules: no host controls (blinds, pause, bots, kick), no rebuys, no rabbit hunt.
      if (
        msg.type.startsWith('admin:') ||
        msg.type.startsWith('host:') ||
        msg.type === 'game:requestRebuy' ||
        msg.type === 'table:revealRemainingBoard'
      ) {
        this.table.sendError(connId, 'COMPETITIVE_LOCKED', 'Im Competitive-Modus gelten feste Tischregeln.');
        return;
      }
    } else if (msg.type === 'table:voteKickAfk' || msg.type === 'table:confirmPresence') {
      this.table.sendError(connId, 'NOT_COMPETITIVE', 'Nur an Competitive-Tischen möglich.');
      return;
    }
    if ((msg.type.startsWith('admin:') || msg.type.startsWith('host:')) && seated.playerId !== this.table.host.playerId) {
      this.table.sendError(connId, 'NOT_HOST', 'Nur der Host darf das.');
      return;
    }

    switch (msg.type) {
      case 'seat:leave':
        await this.table.seating.handleLeave(seated);
        break;
      case 'seat:sitOut':
        this.table.seating.handleSitOut(connId, seated, msg.sittingOut);
        break;
      case 'game:action':
        this.table.betting.handleAction(connId, seated, msg);
        break;
      case 'game:showCards':
        this.table.reveal.handleShowCards(connId, seated, msg);
        break;
      case 'table:chooseDeal':
        this.table.threeCards.handleChoice(connId, seated, msg.cards);
        break;
      case 'game:discard':
        this.table.threeCards.handleDiscard(connId, seated, msg);
        break;
      case 'game:moreTime':
        this.table.betting.handleMoreTime(seated, msg.handId);
        break;
      case 'table:runTwice':
        this.table.runTwice.handleAnswer(connId, seated, msg);
        break;
      case 'hand:list':
        this.table.keptHands.sendList(connId, seated);
        return; // nothing at the table changes
      case 'hand:share':
        this.table.keptHands.share(connId, seated, msg.handId, msg.own);
        return; // nothing at the table changes
      case 'game:requestRebuy':
        if (this.table.isPublic()) {
          const seat = this.table.seatOf(seated);
          if (!seat || seat.stack > 0 || seated.pendingStackGrant || this.table.isParticipant(seat)) {
            this.table.sendError(connId, 'INVALID_AMOUNT', 'Erst nach der Hand mit leerem Stack nachkaufen.');
            return;
          }
          this.table.host.handleRequestRebuy(connId, seated, this.table.state.config.startingStack);
          await this.table.host.handleApproveRebuy(connId, seated.playerId, true);
          if (seat.stack > 0) this.table.seating.handleSitOut(connId, seated, false);
        } else this.table.host.handleRequestRebuy(connId, seated, msg.amount);
        break;
      case 'emoji:send':
        this.table.emotes.handleSticker(connId, conn, seated, msg.emojiId);
        return; // emoji does not change table state
      case 'table:throwTomato':
        this.table.emotes.handleThrowTomato(connId, seated, msg.targetSeatIndex);
        return; // the throw does not change table state
      case 'cosmetics:equip': {
        const seat = this.table.seatOf(seated);
        if (seat) applyLoadout(seat, msg.loadout, conn);
        break;
      }
      case 'table:revealRemainingBoard':
        this.table.reveal.handleRevealRemainingBoard(connId, seated);
        break;
      case 'admin:pause':
        this.table.host.handlePause(msg.paused);
        break;
      case 'admin:approveRebuy':
        await this.table.host.handleApproveRebuy(connId, msg.playerId, msg.approved);
        break;
      case 'admin:setPace':
        this.table.host.handleSetPace(msg.fast);
        break;
      case 'admin:updateBlinds':
        this.table.host.handleUpdateBlinds(connId, msg.smallBlind, msg.bigBlind);
        break;
      case 'admin:forceSitOut':
        this.table.host.handleForceSitOut(connId, msg.playerId);
        break;
      case 'admin:kick':
        await this.table.host.handleKick(connId, seated, msg.playerId);
        break;
      case 'admin:startHand':
        this.table.host.handleStartHand(connId);
        break;
      case 'host:setFillBots':
        this.table.host.handleSetFillBots(msg.enabled);
        break;
      case 'table:voteKickAfk':
        this.table.competitive.handleVoteKick(connId, seated, msg.targetSeatIndex);
        break;
      case 'table:confirmPresence':
        this.table.competitive.handleConfirmPresence(seated);
        break;
    }
    this.table.view.broadcast(); // no-op when nothing visible changed
  }
}
