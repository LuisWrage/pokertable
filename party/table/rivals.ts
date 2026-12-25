import { addRivalry, NO_RIVALRY, type Rivalry } from '../../shared/social/rivalry';
import type { HandLogEntry } from '../../shared/types/protocol';
import { nameKeyOf, type HandState, type PlayerMeta } from './model';
import type { Table } from './table';

/** So many hands go into the account together: every hand on its own would be a write for nothing. */
const HANDS_TOGETHER = 10;

/**
 * Counts for every account how the hands with the others at the table went. The table does not know who is a friend of
 * whom: it reports everybody, and only the row of a friend takes the numbers (worker/friendBook.ts). They bring no
 * points, so private rounds count as well.
 */
export class Rivals {
  constructor(private readonly table: Table) {}

  afterHand(hand: HandState, log: HandLogEntry): void {
    if (!this.table.seasonBook || this.table.intro) return;
    const seated = [...hand.contrib.keys()].flatMap((playerId) => this.table.players.get(playerId) ?? []);
    const potOf = (m: PlayerMeta) => Math.round(hand.awards.reduce((n, a) => n + (a.playerId === m.playerId ? a.chips : 0), 0) / hand.bigBlind);
    const wonBy = (m: PlayerMeta) => (log.winnerNet?.[m.playerId] ?? 0) > 0;
    const isIn = (m: PlayerMeta) => log.actions.some((a) => a.playerId === m.playerId && a.action !== 'fold' && a.action !== 'check');

    for (const me of seated) {
      if (!me.accountId) continue;
      for (const other of seated) {
        const who = other === me ? null : personOf(other);
        if (!who) continue;
        const against = isIn(me) && isIn(other) && wonBy(me) !== wonBy(other);
        const mine = against && wonBy(me);
        const rivalry: Rivalry = {
          ...NO_RIVALRY, hands: 1,
          ...(against ? { won: Number(mine), lost: Number(!mine), potBb: potOf(mine ? me : other), potMine: mine } : {}),
        };
        const before = me.met.get(who.key);
        me.met.set(who.key, { ...who.is, rivalry: before ? addRivalry(before.rivalry, rivalry) : rivalry });
      }
      if ([...me.met.values()].some((m) => m.rivalry.hands >= HANDS_TOGETHER)) this.book(me, hand.handId);
    }
  }

  /** The player gets up: what waited for more hands goes into the account now. */
  leave(meta: PlayerMeta): void {
    if (meta.met.size) this.book(meta, meta.visitId);
  }

  private book(meta: PlayerMeta, id: string): void {
    const met = [...meta.met.values()];
    meta.met.clear();
    this.table.seasonBook!.meet(meta.accountId!, `${this.table.roomCode}:${id}:rivals`, met, this.table.now())
      .catch((err: unknown) => this.table.logger.error('[rivals] not counted', err));
  }
}

/** Null: a guest, nobody one can be friends with. */
function personOf(m: PlayerMeta): { key: string; is: { account: string } | { simulated: string } } | null {
  if (m.accountId) return { key: m.accountId, is: { account: m.accountId } };
  return m.isBot ? { key: `sim:${nameKeyOf(m.name)}`, is: { simulated: m.name } } : null;
}
