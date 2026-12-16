import { useEffect, useState } from 'react';
import type { ClientMessage, PublicTableState } from '../../types/protocol';
import Drawer from '../common/Drawer';
import { fmtChips } from '../common/format';
import { KyotoSwitchRow } from '../ui/KyotoSwitch';

interface Props {
  open: boolean;
  onClose: () => void;
  state: PublicTableState;
  myPlayerId: string | null;
  send: (msg: ClientMessage) => void;
  /** Phone layout: bottom sheet. */
  sheet?: boolean;
}

export default function AdminDrawer({ open, onClose, state, myPlayerId, send, sheet = false }: Props) {
  const [sb, setSb] = useState(state.config.smallBlind);
  const [bb, setBb] = useState(state.config.bigBlind);
  useEffect(() => {
    setSb(state.config.smallBlind);
    setBb(state.config.bigBlind);
  }, [state.config.smallBlind, state.config.bigBlind]);

  const seated = state.seats.filter((s): s is NonNullable<typeof s> => s !== null);
  const blindsValid = sb > 0 && bb >= sb;

  return (
    <Drawer open={open} title="Host-Steuerung" onClose={onClose} sheet={sheet}>
      <section className="hud-section">
        <h3>Tisch-Einstellungen</h3>
        <KyotoSwitchRow
          id="host-bots"
          label="Leere Plätze mit Bots füllen"
          checked={!!state.config.fillEmptySeatsWithBots}
          onChange={(enabled) => send({ type: 'host:setFillBots', enabled })}
          note={
            state.config.fillEmptySeatsWithBots
              ? 'Bots machen Platz, sobald sich echte Spieler setzen.'
              : 'Freie Plätze werden sofort mit Bots besetzt.'
          }
        />
      </section>

      <section className="hud-section">
        <h3>Spiel</h3>
        <div className="hud-btn-row">
          <button className="hud-btn hud-btn--plain" onClick={() => send({ type: 'admin:pause', paused: !state.isPaused })}>
            {state.isPaused ? 'Pizzapause beenden' : 'Pizzapause'}
          </button>
          <button
            type="button"
            className="hud-btn hud-btn--call"
            disabled={state.street !== 'waiting' && state.street !== 'showdown'}
            onClick={() => send({ type: 'admin:startHand' })}
          >
            Nächste Hand starten
          </button>
        </div>
      </section>

      <section className="hud-section">
        <h3>Blinds anpassen</h3>
        <p className="hud-note">Gilt ab der nächsten Hand (Server entscheidet).</p>
        <div className="hud-blinds-row">
          <label className="hud-label">
            <span>SB</span>
            <input className="hud-field tabular-nums" type="number" min={1} value={sb} onChange={(e) => setSb(Number(e.target.value))} />
          </label>
          <label className="hud-label">
            <span>BB</span>
            <input className="hud-field tabular-nums" type="number" min={1} value={bb} onChange={(e) => setBb(Number(e.target.value))} />
          </label>
          <button className="hud-btn hud-btn--plain" disabled={!blindsValid} onClick={() => send({ type: 'admin:updateBlinds', smallBlind: sb, bigBlind: bb })}>
            Übernehmen
          </button>
        </div>
      </section>

      <section className="hud-section">
        <h3>Rebuy-Anfragen</h3>
        {state.pendingRebuys.length === 0 && <p className="hud-note">Keine offenen Anfragen.</p>}
        <ul className="hud-list">
          {state.pendingRebuys.map((r) => (
            <li key={r.playerId}>
              <span>
                <strong>{r.name}</strong> <span className="tabular-nums">{fmtChips(r.amount)}</span>
              </span>
              <span className="hud-row-actions">
                <button className="hud-btn hud-btn--call" onClick={() => send({ type: 'admin:approveRebuy', playerId: r.playerId, approved: true })}>
                  Genehmigen
                </button>
                <button className="hud-btn hud-btn--quiet" onClick={() => send({ type: 'admin:approveRebuy', playerId: r.playerId, approved: false })}>
                  Ablehnen
                </button>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="hud-section">
        <h3>Spieler</h3>
        <ul className="hud-list">
          {seated.map((s) => (
            <li key={s.playerId}>
              <span>
                <strong>{s.name}</strong>
                {s.isBot && <span className="kyoto-bot-tag">Bot</span>}{' '}
                <span className="hud-dim tabular-nums">{fmtChips(s.stack)}</span>
              </span>
              {s.playerId !== myPlayerId && !s.isBot && (
                <span className="hud-row-actions">
                  <button className="hud-btn hud-btn--quiet" onClick={() => send({ type: 'admin:forceSitOut', playerId: s.playerId })}>
                    Sit-Out
                  </button>
                  <button
                    className="hud-btn hud-btn--danger"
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
