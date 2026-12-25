import { KEEPSAKES } from '../shared/challenges/keepsakes';
import { sanitizeLoadout } from '../shared/cosmetics/loadout';
import type { ClientMessage, CompetitiveJoinInfo, PlayerActionType } from '../shared/types/protocol';

/** Hard cap for inbound frames — every legit ClientMessage is far below this. */
const MAX_MESSAGE_BYTES = 2048;

export type ParseResult =
  | { ok: true; msg: ClientMessage }
  | { ok: false; code: string; message: string };

const ACTIONS: readonly PlayerActionType[] = ['fold', 'check', 'call', 'bet', 'raise', 'allin'];

const isStr = (v: unknown, max = 128): v is string => typeof v === 'string' && v.length <= max;
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const optStr = (v: unknown, max = 128) => v === undefined || isStr(v, max);

function bad(message: string): ParseResult {
  return { ok: false, code: 'BAD_MESSAGE', message };
}

/**
 * Strict structural validation of an untrusted WebSocket frame.
 * Game-rule validation (turn, legality, amounts vs. stack) happens later in PokerTable.
 */
export function parseClientMessage(raw: unknown): ParseResult {
  if (typeof raw !== 'string') return bad('Nur Text-Nachrichten erlaubt.');
  if (raw.length > MAX_MESSAGE_BYTES) return bad('Nachricht zu groß.');
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return bad('Ungültiges JSON.');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return bad('Ungültige Nachricht.');
  const m = data as Record<string, unknown>;

  switch (m.type) {
    case 'seat:join': {
      if (!isInt(m.seatIndex) || !isStr(m.name, 64)) return bad('seat:join braucht seatIndex und name.');
      if (!optStr(m.playerId) || !optStr(m.seatToken) || !optStr(m.password, 256) || !optStr(m.matchReservationId, 64)) {
        return bad('Ungültige seat:join-Felder.');
      }
      let competitive: CompetitiveJoinInfo | undefined;
      if (m.competitive !== undefined) {
        const c = m.competitive as Record<string, unknown> | null;
        if (!c || typeof c !== 'object' || !isInt(c.buyIn) || !isInt(c.strikesInLast24h) || !isInt(c.currentRp)) {
          return bad('Ungültige Competitive-Angaben.');
        }
        if (c.buyIn <= 0 || c.strikesInLast24h < 0 || c.strikesInLast24h > 1000 || c.currentRp < 0 || c.currentRp > 10_000_000) {
          return bad('Ungültige Competitive-Angaben.');
        }
        competitive = { buyIn: c.buyIn, strikesInLast24h: c.strikesInLast24h, currentRp: c.currentRp };
      }
      return {
        ok: true,
        msg: {
          type: 'seat:join',
          seatIndex: m.seatIndex,
          name: m.name,
          playerId: m.playerId,
          seatToken: m.seatToken,
          password: m.password,
          ...(competitive ? { competitive } : {}),
          ...(typeof m.matchReservationId === 'string' ? { matchReservationId: m.matchReservationId } : {}),
          ...(m.anySeat === true ? { anySeat: true } : {}),
          ...(m.loadout !== undefined ? { loadout: sanitizeLoadout(m.loadout, KEEPSAKES) } : {}),
        },
      };
    }
    case 'cosmetics:equip':
      if (!m.loadout || typeof m.loadout !== 'object' || Array.isArray(m.loadout)) return bad('cosmetics:equip braucht loadout.');
      return { ok: true, msg: { type: 'cosmetics:equip', loadout: sanitizeLoadout(m.loadout, KEEPSAKES) } };
    case 'seat:leave':
      return { ok: true, msg: { type: 'seat:leave' } };
    case 'seat:sitOut':
      if (!isBool(m.sittingOut)) return bad('seat:sitOut braucht sittingOut.');
      return { ok: true, msg: { type: 'seat:sitOut', sittingOut: m.sittingOut } };
    case 'game:action':
      if (!isStr(m.handId) || !isInt(m.actionSeq)) return bad('game:action braucht handId und actionSeq.');
      if (!ACTIONS.includes(m.action as PlayerActionType)) return bad('Unbekannte Aktion.');
      if (m.amount !== undefined && !isInt(m.amount)) return bad('amount muss eine ganze Zahl sein.');
      return {
        ok: true,
        msg: {
          type: 'game:action',
          handId: m.handId,
          actionSeq: m.actionSeq,
          action: m.action as PlayerActionType,
          amount: m.amount,
        },
      };
    case 'game:showCards':
      if (!isStr(m.handId)) return bad('game:showCards braucht handId.');
      if (m.mode !== 'none' && m.mode !== 'one' && m.mode !== 'both') return bad('Ungültiger Show-Modus.');
      if (m.cardIndex !== undefined && m.cardIndex !== 0 && m.cardIndex !== 1) return bad('cardIndex muss 0 oder 1 sein.');
      if (m.mode === 'one' && m.cardIndex === undefined) return bad('Show One braucht cardIndex.');
      return {
        ok: true,
        msg: { type: 'game:showCards', handId: m.handId, mode: m.mode, cardIndex: m.cardIndex },
      };
    case 'table:chooseDeal':
      if (m.cards !== 2 && m.cards !== 3) return bad('cards muss 2 oder 3 sein.');
      return { ok: true, msg: { type: 'table:chooseDeal', cards: m.cards } };
    case 'game:moreTime':
      if (!isStr(m.handId)) return bad('game:moreTime braucht handId.');
      return { ok: true, msg: { type: 'game:moreTime', handId: m.handId } };
    case 'table:runTwice':
      if (!isStr(m.handId) || !isBool(m.twice)) return bad('table:runTwice braucht handId und twice.');
      return { ok: true, msg: { type: 'table:runTwice', handId: m.handId, twice: m.twice } };
    case 'game:discard':
      if (!isStr(m.handId)) return bad('game:discard braucht handId.');
      if (m.cardIndex !== 0 && m.cardIndex !== 1 && m.cardIndex !== 2) return bad('cardIndex muss 0, 1 oder 2 sein.');
      return { ok: true, msg: { type: 'game:discard', handId: m.handId, cardIndex: m.cardIndex } };
    case 'hand:list':
      return { ok: true, msg: { type: 'hand:list' } };
    case 'hand:share':
      if (!isStr(m.handId) || !isBool(m.own)) return bad('hand:share braucht handId und own.');
      return { ok: true, msg: { type: 'hand:share', handId: m.handId, own: m.own } };
    case 'evening:next':
      if (!isStr(m.code) || !/^CLUB-[A-Z0-9]{5}$/.test(m.code)) return bad('evening:next braucht den Code eines Tisches.');
      return { ok: true, msg: { type: 'evening:next', code: m.code } };
    case 'game:requestRebuy':
      if (!isInt(m.amount)) return bad('Rebuy braucht amount.');
      return { ok: true, msg: { type: 'game:requestRebuy', amount: m.amount } };
    case 'emoji:send':
      if (!isStr(m.emojiId, 32)) return bad('emoji:send braucht emojiId.');
      return { ok: true, msg: { type: 'emoji:send', emojiId: m.emojiId } };
    case 'table:throwTomato':
      if (!isInt(m.targetSeatIndex)) return bad('table:throwTomato braucht targetSeatIndex.');
      return { ok: true, msg: { type: 'table:throwTomato', targetSeatIndex: m.targetSeatIndex } };
    case 'table:revealRemainingBoard':
      return { ok: true, msg: { type: 'table:revealRemainingBoard' } };
    case 'admin:pause':
      if (!isBool(m.paused)) return bad('admin:pause braucht paused.');
      return { ok: true, msg: { type: 'admin:pause', paused: m.paused } };
    case 'admin:approveRebuy':
      if (!isStr(m.playerId) || !isBool(m.approved)) return bad('admin:approveRebuy braucht playerId und approved.');
      return { ok: true, msg: { type: 'admin:approveRebuy', playerId: m.playerId, approved: m.approved } };
    case 'admin:setPace':
      if (!isBool(m.fast)) return bad('admin:setPace braucht fast.');
      return { ok: true, msg: { type: 'admin:setPace', fast: m.fast } };
    case 'admin:updateBlinds':
      if (!isInt(m.smallBlind) || !isInt(m.bigBlind)) return bad('Blinds müssen ganze Zahlen sein.');
      return { ok: true, msg: { type: 'admin:updateBlinds', smallBlind: m.smallBlind, bigBlind: m.bigBlind } };
    case 'admin:forceSitOut':
      if (!isStr(m.playerId)) return bad('admin:forceSitOut braucht playerId.');
      return { ok: true, msg: { type: 'admin:forceSitOut', playerId: m.playerId } };
    case 'admin:kick':
      if (!isStr(m.playerId)) return bad('admin:kick braucht playerId.');
      return { ok: true, msg: { type: 'admin:kick', playerId: m.playerId } };
    case 'admin:startHand':
      return { ok: true, msg: { type: 'admin:startHand' } };
    case 'host:setFillBots':
      if (!isBool(m.enabled)) return bad('host:setFillBots braucht enabled.');
      return { ok: true, msg: { type: 'host:setFillBots', enabled: m.enabled } };
    case 'table:voteKickAfk':
      if (!isInt(m.targetSeatIndex)) return bad('table:voteKickAfk braucht targetSeatIndex.');
      return { ok: true, msg: { type: 'table:voteKickAfk', targetSeatIndex: m.targetSeatIndex } };
    case 'table:confirmPresence':
      return { ok: true, msg: { type: 'table:confirmPresence' } };
    default:
      return { ok: false, code: 'UNKNOWN_MESSAGE', message: 'Unbekannter Nachrichtentyp.' };
  }
}
