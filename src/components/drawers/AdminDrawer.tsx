import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { FADE } from '../../config/motion';
import type { ClientMessage, PublicTableState } from '../../../shared/types/protocol';
import Drawer from '../common/Drawer';
import { fmtInt } from '../../../shared/utils/format';
import { isPublicTable } from '../../../shared/utils/tableCodes';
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
  const [sb, setSb] = useState(String(state.config.smallBlind));
  const [bb, setBb] = useState(String(state.config.bigBlind));
  useEffect(() => {
    setSb(String(state.config.smallBlind));
    setBb(String(state.config.bigBlind));
  }, [state.config.smallBlind, state.config.bigBlind]);

  const seated = state.seats.filter((s): s is NonNullable<typeof s> => s !== null);
  const small = Number(sb);
  const big = Number(bb);
  const blindsValid = Number.isInteger(small) && Number.isInteger(big) && small > 0 && big >= small;
  const blindsChanged = small !== state.config.smallBlind || big !== state.config.bigBlind;
  /** Blinds sent during a hand reach the table with the next one: until then the drawer confirms them itself. */
  const [sent, setSent] = useState<{ small: number; big: number } | null>(null);
  const blindsSent = sent?.small === small && sent.big === big;
  const digits = (v: string) => v.replace(/\D/g, '').slice(0, 7);

  // Removing a player asks once more, in the row itself.
  const [confirmKick, setConfirmKick] = useState<string | null>(null);
  useEffect(() => {
    if (open) return;
    setConfirmKick(null);
    setSent(null);
  }, [open]);

  return (
    <Drawer open={open} title="Host-Steuerung" onClose={onClose} sheet={sheet}>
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
        {!isPublicTable(state) && (
          <div className="kd-card kd-rows">
            <KyotoSwitchRow checked={!!state.config.fastPace} onChange={(fast) => send({ type: 'admin:setPace', fast })} label="Schneller" note="Kürzere Pause nach jeder Hand" />
          </div>
        )}
      </section>

      {!state.config.tournament && <>
      <section className="hud-section">
        <h3>Blinds anpassen</h3>
        <div className="kd-blinds">
          <label className="kd-field">
            <span>SB</span>
            <input type="text" inputMode="numeric" aria-label="Small Blind" value={sb} onChange={(e) => setSb(digits(e.target.value))} />
          </label>
          <label className="kd-field">
            <span>BB</span>
            <input type="text" inputMode="numeric" aria-label="Big Blind" value={bb} onChange={(e) => setBb(digits(e.target.value))} />
          </label>
          <button
            type="button"
            className="kd-btn is-primary"
            disabled={!blindsValid || !blindsChanged || blindsSent}
            onClick={() => {
              send({ type: 'admin:updateBlinds', smallBlind: small, bigBlind: big });
              setSent({ small, big });
            }}
          >
            Übernehmen
          </button>
        </div>
        <p className={`kd-hint${sb && bb && !blindsValid ? ' is-error' : ''}`} role="status">
          {sb && bb && !blindsValid ? 'Der Big Blind muss mindestens so hoch sein wie der Small Blind.' : blindsSent ? `Übernommen: ${fmtInt(small)} / ${fmtInt(big)} ab der nächsten Hand.` : 'Gilt ab der nächsten Hand.'}
        </p>
      </section>

      {state.pendingRebuys.length > 0 && (
        <section className="hud-section">
          <h3>Nachkauf-Anfragen</h3>
          <ul className="kd-card kd-rows">
            {state.pendingRebuys.map((r) => (
              <li key={r.playerId} className="kd-row">
                <span className="kd-row-name">
                  {r.name}
                  <span className="kd-num kd-row-amount">{fmtInt(r.amount)}</span>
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
        </section>
      )}
      </>}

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
                {confirmKick === s.playerId ? (
                  <motion.span className="kd-row-actions" role="group" aria-label={`${s.name} vom Tisch entfernen?`} {...FADE}>
                    <button type="button" className="kd-btn is-ghost is-sm" autoFocus onClick={() => setConfirmKick(null)}>
                      Abbrechen
                    </button>
                    <button
                      type="button"
                      className="kd-btn is-alarm is-sm"
                      data-qa="kick-confirm"
                      onClick={() => {
                        setConfirmKick(null);
                        send({ type: 'admin:kick', playerId: s.playerId });
                      }}
                    >
                      Entfernen
                    </button>
                  </motion.span>
                ) : s.playerId !== myPlayerId && !s.isBot && (
                  <span className="kd-row-actions">
                    {s.status === 'sitting_out' ? <span className="kd-row-note">setzt aus</span> : (
                      <button type="button" className="kd-btn is-ghost is-sm" onClick={() => send({ type: 'admin:forceSitOut', playerId: s.playerId })}>
                        Aussetzen
                      </button>
                    )}
                    <button
                      type="button"
                      className="kd-btn is-ghost is-sm"
                      data-qa="kick"
                      onClick={() => setConfirmKick(s.playerId)}
                    >
                      Entfernen
                    </button>
                  </span>
                )}
                {confirmKick !== s.playerId && <span className="kd-num kd-row-stack">{fmtInt(s.stack)}</span>}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </Drawer>
  );
}
