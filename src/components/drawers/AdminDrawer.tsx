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
        <div className="kd-grid2">
          <button type="button" className="kd-btn is-secondary" disabled={!!state.settlementError}
            title={state.settlementError ? 'Die Pause kommt von der Abrechnung, nicht vom Host.' : undefined}
            onClick={() => send({ type: 'admin:pause', paused: !state.isPaused })}>
            {state.isPaused ? 'Pizzapause beenden' : 'Pizzapause'}
          </button>
          <button
            type="button"
            className="kd-btn is-secondary"
            disabled={state.street !== 'waiting' && state.street !== 'showdown'}
            onClick={() => send({ type: 'admin:startHand' })}
          >
            Nächste Hand starten
          </button>
        </div>
      </section>

      <section className="hud-section">
        <h3>Blinds anpassen</h3>
        <div className="kd-blinds">
          <label className="kd-field">
            <span>SB</span>
            <input type="number" min={1} inputMode="numeric" value={sb} onChange={(e) => setSb(Number(e.target.value))} />
          </label>
          <label className="kd-field">
            <span>BB</span>
            <input type="number" min={1} inputMode="numeric" value={bb} onChange={(e) => setBb(Number(e.target.value))} />
          </label>
          <button
            type="button"
            className="kd-btn is-primary"
            disabled={!blindsValid}
            onClick={() => send({ type: 'admin:updateBlinds', smallBlind: sb, bigBlind: bb })}
          >
            Übernehmen
          </button>
        </div>
        <p className="kd-hint">Gilt ab der nächsten Hand.</p>
      </section>

      <section className="hud-section">
        <h3>Rebuy-Anfragen</h3>
        {state.pendingRebuys.length === 0 ? (
          <div className="kd-card kd-empty">Keine offenen Anfragen</div>
        ) : (
          <ul className="kd-card kd-rows">
            {state.pendingRebuys.map((r) => (
              <li key={r.playerId} className="kd-row">
                <span className="kd-row-name">
                  {r.name}
                  <span className="kd-num kd-row-amount">{fmtChips(r.amount)}</span>
                </span>
                <span className="kd-row-actions">
                  <button
                    type="button"
                    className="kd-btn is-jade is-sm"
                    onClick={() => send({ type: 'admin:approveRebuy', playerId: r.playerId, approved: true })}
                  >
                    Ja
                  </button>
                  <button
                    type="button"
                    className="kd-btn is-secondary is-sm"
                    onClick={() => send({ type: 'admin:approveRebuy', playerId: r.playerId, approved: false })}
                  >
                    Nein
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="hud-section">
        <h3>Spieler</h3>
        <ul className="kd-card kd-rows" data-qa="host-players">
          {seated.map((s) => (
            <li key={s.playerId} className="kd-row">
              <span className="kd-row-name">
                <span className="kd-row-label">{s.name}</span>
                {s.isHost ? <span className="kd-tag">Host</span> : null}
              </span>
              <span className="kd-row-end">
                {s.playerId !== myPlayerId && !s.isBot && (
                  <span className="kd-row-actions">
                    <button type="button" className="kd-btn is-ghost is-sm" onClick={() => send({ type: 'admin:forceSitOut', playerId: s.playerId })}>
                      Sit-Out
                    </button>
                    <button
                      type="button"
                      className="kd-btn is-ghost is-danger is-sm"
                      onClick={() => {
                        if (window.confirm(`${s.name} wirklich vom Tisch entfernen?`)) send({ type: 'admin:kick', playerId: s.playerId });
                      }}
                    >
                      Kick
                    </button>
                  </span>
                )}
                <span className="kd-num kd-row-stack">{fmtChips(s.stack)}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>
    </Drawer>
  );
}
