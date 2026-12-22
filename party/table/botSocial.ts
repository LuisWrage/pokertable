import emojiConfig from '../../src/config/emojis.json';
import type { CardCode, HandLogEntry } from '../../src/types/protocol';
import type { Reaction } from '../botProfile';
import {
  foldWinShowKind,
  lostAsFavorite,
  planReaction,
  potReaction,
  ReactionBudget,
  reactionDelay,
} from '../botReactions';
import { balancing } from '../config/balancing.config';
import type { PokerTable } from '../pokerTable';
import type { HandState, PlayerMeta } from './model';
import { isShowWindowOpen } from './reveal';

const EMOJI_IDS = new Set<string>((emojiConfig as Array<{ id: string }>).map((e) => e.id));

/** What bots do besides playing: stickers, answers to stickers, earned tomatoes, showing cards after a fold-win. */
export class BotSocial {
  private readonly budget = new ReactionBudget();
  readonly reactions = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly throws = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly shows = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(private readonly table: PokerTable) {}

  cancelAll(): void {
    for (const timer of this.reactions.values()) clearTimeout(timer);
    this.reactions.clear();
    for (const timer of this.throws.values()) clearTimeout(timer);
    this.throws.clear();
    for (const timer of this.shows.values()) clearTimeout(timer);
    this.shows.clear();
  }

  /**
   * A bot that earned a tomato in this hand always throws it (luis, 2026-12-18), at the biggest winner, a moment
   * after the hand ends. Same rule as for people: one per hand, only inside the window, only while someone watches.
   */
  private scheduleThrow(meta: PlayerMeta, hand: HandState, log: HandLogEntry): boolean {
    const charge = meta.tomatoCharge;
    if (!meta.isBot || !charge || charge.handId !== hand.handId || this.throws.has(meta.playerId)) return false;
    const target = [...log.winners].filter(w => w.playerId !== meta.playerId).sort((a, b) => b.amount - a.amount)[0];
    if (!target) return false;
    const id = meta.playerId;
    const timer = setTimeout(() => {
      void this.table.enqueue(() => {
        if (this.throws.get(id) !== timer) return;
        this.throws.delete(id);
        const now = this.table.now();
        const c = meta.tomatoCharge;
        const to = this.table.players.get(target.playerId);
        if (this.table.hand !== hand || this.table.state.isPaused || this.table.players.get(id) !== meta || meta.seatIndex === null
          || !c || c.handId !== hand.handId || c.expiresAt <= now || !this.table.humanPresent()
          || !to || to.seatIndex === null || to.seatIndex === meta.seatIndex) return;
        meta.tomatoCharge = null;
        this.table.emotes.throwTomato(meta.seatIndex, to.seatIndex, now);
        // A person who gets hit by a bot may get a laugh from another bot, never a chain.
      });
    }, reactionDelay('badBeat', this.table.botRng));
    this.throws.set(id, timer);
    return true;
  }

  /**
   * Other bots may answer an emote (or greet a newcomer): shuffled, at most `max` of them. A reply never invites
   * another reply, so there are no chains.
   */
  inviteReplies(fromId: string, event: 'emoteReply' | 'welcome', about: string | undefined, max: number): void {
    if (max <= 0) return;
    const bots = [...this.table.players.values()].filter(m => m.isBot && m.profile && m.seatIndex !== null && m.playerId !== fromId);
    for (let i = bots.length - 1; i > 0; i--) {
      const j = Math.floor(this.table.botRng() * (i + 1));
      [bots[i], bots[j]] = [bots[j]!, bots[i]!];
    }
    let n = 0;
    for (const b of bots) {
      if (n >= max) break;
      if (this.react(b.playerId, event, fromId, undefined, about)) n++;
    }
  }

  react(id: string, event: Reaction, targetId?: string, verify?: () => boolean, about?: string): boolean {
    const meta = this.table.players.get(id);
    const profile = meta?.profile;
    const hand = this.table.hand;
    if (this.table.publicCasual && meta?.seatIndex === this.table.bots.classicSeat) return false;
    if (!hand || !meta || !profile || this.table.state.isPaused || this.reactions.has(id)
      || !this.budget.allow(profile, this.table.handCounter, this.table.now())) return false;
    const plan = planReaction(event, profile, this.table.botRng, about);
    if (!plan || (verify && !verify())) return false;
    const index = meta.seatIndex;
    const timer = setTimeout(() => {
      void this.table.enqueue(() => {
        if (this.reactions.get(id) !== timer) return;
        this.reactions.delete(id);
        if (this.table.hand !== hand || this.table.state.isPaused || index === null || meta.seatIndex !== index ||
            this.table.players.get(id) !== meta || !this.table.seatOf(meta) || meta.leavePending || meta.comp?.isAfk ||
            !this.table.humanPresent() || (event === 'joined' && hand.phase === 'complete')) return;
        const target = targetId ? this.table.players.get(targetId) : undefined;
        if (targetId && (!target || !this.table.seatOf(target) || target.leavePending)) return;
        const now = this.table.now();
        const charge = meta.tomatoCharge;
        if (plan === 'tomato' && charge && charge.handId === hand.handId && charge.expiresAt > now &&
            target && target.seatIndex !== null && target.seatIndex !== index &&
            this.budget.take(profile, this.table.handCounter, now, true)) {
          meta.tomatoCharge = null;
          this.table.emotes.throwTomato(index, target.seatIndex, now);
          return;
        }
        const emojiId = plan === 'tomato' ? 'sweat' : plan;
        if (!EMOJI_IDS.has(emojiId) || !this.budget.take(profile, this.table.handCounter, now, false)) return;
        meta.lastEmojiTs = now;
        this.table.broadcast({ type: 'emoji:broadcast', seatIndex: index, playerId: id, emojiId, ts: now });
        if (event !== 'emoteReply' && event !== 'welcome') {
          this.inviteReplies(id, 'emoteReply', emojiId, balancing.reactions.maxRepliesBot);
        }
      });
    }, reactionDelay(event, this.table.botRng));
    this.reactions.set(id, timer);
    return true;
  }

  reactToResult(hand: HandState, log: HandLogEntry): void {
    const throwing = new Set<string>();
    for (const meta of this.table.players.values()) if (this.scheduleThrow(meta, hand, log)) throwing.add(meta.playerId);
    this.maybeShow(hand, log);
    for (const w of log.winners) this.react(w.playerId, potReaction(w.amount, hand.bigBlind));
    const board = hand.publicBoardAtLock;
    if (!board || log.revealedHands?.length !== 2 || log.winners.length !== 1) return;
    const loser = log.revealedHands.find(h => !h.isWinner);
    const winner = log.revealedHands.find(h => h.isWinner);
    if (!loser || !winner) return;
    const a = loser.cards.filter((c): c is CardCode => c !== null);
    const b = winner.cards.filter((c): c is CardCode => c !== null);
    if (!throwing.has(loser.playerId)) this.react(loser.playerId, 'badBeat', winner.playerId, () => lostAsFavorite(a, b, board));
  }

  /**
   * Fold-win: the winning bot now and then shows its cards, mostly when it bluffed or held a monster (luis,
   * 2026-12-18). Never at a showdown (cards are open there anyway), never every time.
   */
  private maybeShow(hand: HandState, log: HandLogEntry): void {
    if (hand.reachedShowdown || log.winners.length !== 1) return;
    const meta = this.table.players.get(log.winners[0]!.playerId);
    const seat = meta ? this.table.seatOf(meta) : null;
    if (!meta?.isBot || !seat?.serverHoleCards || seat.serverHoleCards.length !== 2) return;
    const kind = foldWinShowKind(seat.serverHoleCards, [...this.table.state.board]);
    const pct = kind === 'bluff' ? balancing.reactions.showBluffPct : kind === 'strong' ? balancing.reactions.showStrongPct : 0;
    if (!pct || this.table.botRng() * 100 >= pct) return;
    const id = meta.playerId;
    const mode = this.table.botRng() < 0.8 ? 'both' : 'one';
    const cardIndex = this.table.botRng() < 0.5 ? 0 : 1;
    const win = this.table.timings.showWindowMs;
    const delay = win >= 2000 ? 600 + Math.floor(this.table.botRng() * Math.min(1400, win - 1200)) : Math.floor(win / 3);
    const timer = setTimeout(() => {
      void this.table.enqueue(() => {
        if (this.shows.get(id) !== timer) return;
        this.shows.delete(id);
        const s = this.table.seatOf(meta);
        if (this.table.hand !== hand || this.table.state.isPaused || !s || !this.table.humanPresent()) return;
        if (!isShowWindowOpen({ handPhase: hand.phase, handId: hand.handId, showWindowHandId: this.table.state.showWindowHandId ?? null,
          requestedHandId: hand.handId })) return;
        this.table.reveal.show(meta, s, hand, mode, cardIndex);
        this.table.broadcastState();
      });
    }, delay);
    this.shows.set(id, timer);
  }
}
