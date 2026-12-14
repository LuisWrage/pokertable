import { useEffect, useState } from 'react';
import type { ClientMessage, PublicTableState } from '../../types/protocol';
import Drawer from '../common/Drawer';
import { fmtChips } from '../common/format';

interface Props {
  open: boolean;
  onClose: () => void;
  state: PublicTableState;
  myPlayerId: string | null;
  send: (msg: ClientMessage) => void;
}

export default function AdminDrawer({ open, onClose, state, myPlayerId, send }: Props) {
  const [sb, setSb] = useState(state.config.smallBlind);
  const [bb, setBb] = useState(state.config.bigBlind);
  useEffect(() => {
    setSb(state.config.smallBlind);
    setBb(state.config.bigBlind);
  }, [state.config.smallBlind, state.config.bigBlind]);

  const seated = state.seats.filter((s): s is NonNullable<typeof s> => s !== null);
  const blindsValid = sb > 0 && bb >= sb;

  return (
    <Drawer open={open} title="Host-Steuerung" onClose={onClose}>
      <section className="drawer-section">
        <h3>Spiel</h3>
        <div className="drawer-actions">
          <button className="action-btn btn-brass" onClick={() => send({ type: 'admin:pause', paused: !state.isPaused })}>
            {state.isPaused ? 'Pizzapause beenden' : 'Pizzapause'}
          </button>
          <button
            className="action-btn btn-primary"
            disabled={state.street !== 'waiting' && state.street !== 'showdown'}
            onClick={() => send({ type: 'admin:startHand' })}
          >
            Nächste Hand starten
          </button>
        </div>
      </section>

      <section className="drawer-section">
        <h3>Blinds anpassen</h3>
        <p className="muted small">Gilt ab der nächsten Hand (Server entscheidet).</p>
        <div className="blinds-row">
          <label>
            <span>SB</span>
            <input className="field tabular-nums" type="number" min={1} value={sb} onChange={(e) => setSb(Number(e.target.value))} />
          </label>
          <label>
            <span>BB</span>
            <input className="field tabular-nums" type="number" min={1} value={bb} onChange={(e) => setBb(Number(e.target.value))} />
          </label>
          <button className="action-btn btn-brass" disabled={!blindsValid} onClick={() => send({ type: 'admin:updateBlinds', smallBlind: sb, bigBlind: bb })}>
            Übernehmen
          </button>
        </div>
      </section>

      <section className="drawer-section">
        <h3>Rebuy-Anfragen</h3>
        {state.pendingRebuys.length === 0 && <p className="muted">Keine offenen Anfragen.</p>}
        <ul className="admin-list">
          {state.pendingRebuys.map((r) => (
            <li key={r.playerId}>
              <span>
                <strong>{r.name}</strong> <span className="tabular-nums">{fmtChips(r.amount)}</span>
              </span>
              <span className="row-actions">
                <button className="action-btn btn-primary" onClick={() => send({ type: 'admin:approveRebuy', playerId: r.playerId, approved: true })}>
                  Genehmigen
                </button>
                <button className="action-btn btn-quiet" onClick={() => send({ type: 'admin:approveRebuy', playerId: r.playerId, approved: false })}>
                  Ablehnen
                </button>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="drawer-section">
        <h3>Spieler</h3>
        <ul className="admin-list">
          {seated.map((s) => (
            <li key={s.playerId}>
              <span>
                <strong>{s.name}</strong> <span className="muted tabular-nums">{fmtChips(s.stack)}</span>
              </span>
              {s.playerId !== myPlayerId && (
                <span className="row-actions">
                  <button className="action-btn btn-quiet" onClick={() => send({ type: 'admin:forceSitOut', playerId: s.playerId })}>
                    Sit-Out
                  </button>
                  <button
                    className="action-btn btn-danger"
                    onClick={() => {
                      if (window.confirm(`${s.name} wirklich vom Tisch entfernen?`)) send({ type: 'admin:kick', playerId: s.playerId });
                    }}
                  >
                    Kick
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>
    </Drawer>
  );
}
