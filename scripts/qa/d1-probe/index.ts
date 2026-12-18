/**
 * QA ONLY, never deployed: runs the real ingest code against a real (remote) D1 through `wrangler dev` with a
 * remote binding. GET /run executes the D1-specific checks and returns JSON.
 *   npx wrangler dev --config scripts/qa/d1-probe/wrangler.jsonc --port 8790
 */
import { encodeEvent, type SettledHandEvent } from '../../../party/persistence/event';
import { CONTEXT_VERSION, type LedgerContext } from '../../../party/persistence/context';
import { ingestHand, type D1Like } from '../../../party/persistence/ingest';

export type ProbeDb = D1Like & { prepare(sql: string): any };
interface Env { LEDGER_DB: ProbeDb }
const T = Date.UTC(2026, 11, 18, 12);

function hand(inst: string, n: number, ids: string[], pool: SettledHandEvent['pool'] = 'practice', chips = 100000): SettledHandEvent {
  const results = ids.map((playerId, i) => {
    const startChips = chips + (i ? 1 : -1) * (n - 1);
    return { playerId, visitId: `${inst}-v${playerId}`, startChips, committed: 1, returned: 0, endChips: startChips + (i ? 1 : -1), showdown: true };
  });
  return { v: 1, eventId: `${inst}:h${n}`, instanceId: inst, handId: `h${n}`, pool, seq: n, bigBlind: 10, startedMs: T + n * 100,
    settledMs: T + n * 100 + 10, results, awards: [{ potNo: 0, playerId: ids[1]!, chips: 2 }], exits: [] };
}
function ctx(e: SettledHandEvent, kind: 'human' | 'ai' = 'human'): string {
  const c: LedgerContext = { v: CONTEXT_VERSION, instance: { roomCode: e.instanceId, tier: 'basalt', capacity: 6, openedMs: T },
    players: e.results.map(r => ({ id: r.playerId, kind, name: r.playerId })),
    visits: e.results.map((r, i) => ({ id: r.visitId, playerId: r.playerId, seat: i, joinedMs: T, startChips: r.startChips })) };
  return JSON.stringify(c);
}
const deliver = (e: SettledHandEvent, context: string | null = ctx(e)) => ({ ...encodeEvent(e), context });

/** All D1-specific checks; used by the worker below and by d1-http.ts (D1 HTTP API, atomic batch). */
export async function runProbe(db: ProbeDb) {
    const run = Date.now().toString(36);
    const q = async (sql: string, ...b: unknown[]) => (await db.prepare(sql).bind(...b).all()).results;
    const out: Record<string, unknown> = {};
    const ok: Record<string, boolean> = {};

    // 1. Normal chain of 3 hands, then a duplicate delivery.
    const A = `probeA-${run}`;
    out.chain = [];
    for (let n = 1; n <= 3; n++) (out.chain as unknown[]).push((await ingestHand(db, deliver(hand(A, n, ['a1', 'a2'])))).status);
    out.duplicate = (await ingestHand(db, deliver(hand(A, 2, ['a1', 'a2'])))).status;
    ok.chain = JSON.stringify(out.chain) === '["applied","applied","applied"]' && out.duplicate === 'duplicate';

    // 2. Same event id with a different digest -> review, stored row unchanged.
    const changed = hand(A, 3, ['a1', 'a2']); changed.bigBlind = 20;
    out.digestConflict = await ingestHand(db, deliver(changed));
    ok.digestConflict = (out.digestConflict as { status: string }).status === 'review'
      && (await q('SELECT bb FROM hands WHERE event_id = ?', `${A}:h3`))[0]?.bb === 10;

    // 3. Seq gap -> gap, nothing written.
    out.gap = await ingestHand(db, deliver(hand(A, 5, ['a1', 'a2'])));
    ok.gap = (out.gap as { status: string }).status === 'gap' && (await q('SELECT count(*) n FROM hands WHERE instance_id = ?', A))[0]?.n === 3;

    // 4. Concurrent conflicting first hands for one instance: exactly one wins, loser leaves no player/visit rows.
    const B = `probeB-${run}`;
    const one = hand(B, 1, ['b1', 'b2']);
    const two = hand(B, 1, ['c1', 'c2']); two.eventId = `${B}:h1x`; two.handId = 'h1x';
    out.race = (await Promise.all([ingestHand(db, deliver(one)), ingestHand(db, deliver(two))])).map(o => o.status).sort();
    const players = await q("SELECT id FROM players WHERE id IN ('b1','b2','c1','c2') ORDER BY id");
    const visits = await q('SELECT id FROM visits WHERE instance_id = ? ORDER BY id', B);
    out.racePlayers = players; out.raceVisits = visits;
    ok.race = JSON.stringify(out.race) === '["applied","review"]' && (await q('SELECT count(*) n FROM hands WHERE instance_id = ?', B))[0]?.n === 1
      && visits.length === 2;

    // 5. Guard rollback: ranked hand with an AI player is refused and the whole batch (registration too) rolls back.
    const C = `probeC-${run}`;
    const ranked = hand(C, 1, ['d1', 'd2'], 'ranked');
    out.rankedAi = await ingestHand(db, deliver(ranked, ctx(ranked, 'ai')));
    ok.rollback = (out.rankedAi as { status: string }).status === 'review'
      && (await q('SELECT count(*) n FROM table_instances WHERE id = ?', C))[0]?.n === 0
      && (await q("SELECT count(*) n FROM players WHERE id IN ('d1','d2')"))[0]?.n === 0;

    // 6. Legacy row (context NULL): deferred FK marker in the same batch, excluded from counted players.
    const D = `probeD-${run}`;
    const legacy = hand(D, 1, [`L1${run}`, `L2${run}`]);
    out.legacy = (await ingestHand(db, deliver(legacy, null))).status;
    const marked = await q('SELECT count(*) n FROM legacy_players WHERE player_id IN (?, ?)', `L1${run}`, `L2${run}`);
    const counted = await q('SELECT count(*) n FROM counted_players WHERE id IN (?, ?)', `L1${run}`, `L2${run}`).catch(e => [{ err: String(e) }]);
    out.legacyMarked = marked; out.legacyCounted = counted;
    ok.legacy = out.legacy === 'applied' && marked[0]?.n === 2 && counted[0]?.n === 0;

    // 7. Chips conserved for everything the probe wrote.
    out.conservation = await q("SELECT event_id FROM hand_conservation WHERE instance_id LIKE 'probe%' AND (in_pot <> paid + rake OR net <> -rake)").catch(e => [{ err: String(e) }]);

    // 8. Timing: 50 sequential hands on a fresh instance.
    const E = `probeE-${run}`;
    const t0 = Date.now();
    let applied = 0;
    for (let n = 1; n <= 50; n++) if ((await ingestHand(db, deliver(hand(E, n, ['e1', 'e2'])))).status === 'applied') applied++;
    out.fiftyHandsMs = Date.now() - t0; out.fiftyApplied = applied;
    ok.fifty = applied === 50;

    return { ok, allOk: Object.values(ok).every(Boolean), out };
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (new URL(req.url).pathname !== '/run') return new Response('probe', { status: 404 });
    return Response.json(await runProbe(env.LEDGER_DB));
  },
};
