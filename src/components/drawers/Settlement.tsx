import { useId, type ReactNode } from 'react';
import { fmtInt } from '../../../shared/utils/format';
import type { LedgerEntry, PublicTableState } from '../../../shared/types/protocol';
import { standingOf } from '../../tournament/standing';
import { isHandLive } from '../common/game';
import { signed, toneOf } from './amounts';

/** One row per playerId (first wins), so a stale or repeated entry can never render twice. */
function uniqueRows(ledger: LedgerEntry[]): LedgerEntry[] {
  const seen = new Set<string>();
  return ledger.filter((l) => (seen.has(l.playerId) ? false : (seen.add(l.playerId), true)));
}

const boughtIn = ({ totalBuyIn, rebuyCount: n }: LedgerEntry) => `Buy-In ${fmtInt(totalBuyIn)}${n ? ` · ${n} ${n === 1 ? 'Nachkauf' : 'Nachkäufe'}` : ''}`;

interface Row {
  playerId: string;
  name: string;
  note?: string;
  stack: number;
  /** The last column: won or lost, or the place in a tournament. */
  result: ReactNode;
  tone?: string;
}

/** Everybody's chips: what they brought, what lies in front of them, what they won or lost. The own row is a stone. */
export default function Settlement({ state, myPlayerId }: { state: PublicTableState; myPlayerId?: string }) {
  const titleId = useId();
  const standing = standingOf(state);
  const rows: Row[] = standing
    ? standing.map((r) => ({ playerId: r.playerId, name: r.name, stack: r.stack, result: r.place ?? 'spielt', tone: r.place ? undefined : 'is-open' }))
    : uniqueRows(state.ledger).map((l) => ({ playerId: l.playerId, name: l.name, note: boughtIn(l), stack: l.currentStack, result: signed(l.netProfit), tone: toneOf(l.netProfit) }));
  return (
    // A stop for Tab although nothing can be pressed: it brings what lies further down into view.
    <section className="hud-section" data-qa="settlement" tabIndex={0} aria-labelledby={titleId}>
      <h3 id={titleId}>{standing ? 'Stand am Tisch' : 'Abrechnung'}</h3>
      {rows.length === 0 ? (
        <p className="kd-hint">Sobald jemand Platz nimmt, steht hier, wer gewinnt und wer verliert.</p>
      ) : (
        <table className="kd-ledger" data-qa={standing ? 'tournament-standing' : undefined}>
          <thead>
            <tr>
              <th>Spieler</th>
              <th>Stack</th>
              <th>{standing ? 'Platz' : 'Ergebnis'}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.playerId} className={r.playerId === myPlayerId ? 'is-me on-ivory' : undefined}>
                <td>
                  <span className="kd-ledger-name">{r.name}</span>
                  {r.note && <span className="kd-ledger-note num">{r.note}</span>}
                </td>
                <td className="num">{fmtInt(r.stack)}</td>
                <td className={`num ${r.tone ?? ''}`}>{r.result}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {/* The settlement is made hand by hand: chips in the pot belong to nobody yet. */}
      {isHandLive(state) && rows.length > 0 && <p className="kd-hint">Stand vor der laufenden Hand.</p>}
    </section>
  );
}
