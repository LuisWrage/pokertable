import type { ClientMessage, PublicSeatState, PublicTableState } from '../../types/protocol';
import Drawer from '../common/Drawer';
import { fmtChips } from '../common/format';
import { cardSrc } from '../common/game';

interface Props {
  open: boolean;
  onClose: () => void;
  state: PublicTableState;
  me: PublicSeatState | null;
  send: (msg: ClientMessage) => void;
  onLeave: () => void;
}

export default function LedgerDrawer({ open, onClose, state, me, send, onLeave }: Props) {
  const log = state.lastHandLog;
  const pendingMine = me ? state.pendingRebuys.some((r) => r.playerId === me.playerId) : false;
  return (
    <Drawer open={open} title="Session-Ledger" onClose={onClose}>
      <section className="drawer-section">
        <table className="ledger-table">
          <thead>
            <tr>
              <th>Spieler</th>
              <th>Buy-In</th>
              <th>Rebuys</th>
              <th>Stack</th>
              <th>Netto</th>
            </tr>
          </thead>
          <tbody>
            {state.ledger.length === 0 && (
              <tr>
                <td colSpan={5} className="muted">Noch keine Spieler.</td>
              </tr>
            )}
            {state.ledger.map((l) => (
              <tr key={l.playerId} className={me?.playerId === l.playerId ? 'is-me' : ''}>
                <td>{l.name}</td>
                <td className="tabular-nums">{fmtChips(l.totalBuyIn)}</td>
                <td className="tabular-nums">{l.rebuyCount}</td>
                <td className="tabular-nums">{fmtChips(l.currentStack)}</td>
                <td className={`tabular-nums ${l.netProfit > 0 ? 'pos' : l.netProfit < 0 ? 'neg' : ''}`}>
                  {l.netProfit > 0 ? '+' : ''}
                  {fmtChips(l.netProfit)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="drawer-section">
        <h3>Letzte Hand</h3>
        {log ? (
          <div className="last-hand">
            <p>{log.summary}</p>
            {log.board.length > 0 && (
              <div className="mini-board">
                {log.board.map((c) => (
                  <img key={c} src={cardSrc(c)} alt={c} />
                ))}
              </div>
            )}
            <ul className="winner-list">
              {log.winners.map((w) => (
                <li key={w.playerId}>
                  <strong>{w.name}</strong> <span className="tabular-nums">+{fmtChips(w.amount)}</span>
                  {w.handName && <em> — {w.handName}</em>}
                </li>
              ))}
            </ul>
            <p className="muted small">{log.actions.length} Aktionen · {log.sawFlop ? 'mit Flop' : 'ohne Flop'}</p>
          </div>
        ) : (
          <p className="muted">Noch keine Hand gespielt.</p>
        )}
      </section>

      {me && (
        <section className="drawer-section">
          <h3>Mein Platz</h3>
          <div className="drawer-actions">
            <button
              className="action-btn btn-brass"
              disabled={pendingMine}
              onClick={() => send({ type: 'game:requestRebuy', amount: state.config.startingStack })}
            >
              {pendingMine ? 'Rebuy angefragt' : `Rebuy ${fmtChips(state.config.startingStack)} anfragen`}
            </button>
            <button className="action-btn btn-quiet" onClick={() => send({ type: 'seat:sitOut', sittingOut: me.status !== 'sitting_out' })}>
              {me.status === 'sitting_out' ? 'Wieder einsteigen' : 'Aussetzen'}
            </button>
            <button
              className="action-btn btn-quiet"
              onClick={() => {
                onLeave();
                onClose();
              }}
            >
              Platz verlassen
            </button>
          </div>
        </section>
      )}
    </Drawer>
  );
}
