import { useEffect, useState } from 'react';
import { stoolSrc } from '../../../shared/cosmetics/loadout';
import type { ClientMessage, PublicTableState } from '../../../shared/types/protocol';
import { fmtInt } from '../../../shared/utils/format';
import { isPublicTable } from '../../../shared/utils/tableCodes';
import Drawer from '../common/Drawer';
import Avatar from '../ui/Avatar';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import Field from '../ui/Field';
import { KyotoSwitchRow } from '../ui/KyotoSwitch';
import Tag from '../ui/Tag';
import OwnTime from './OwnTime';
import { usePanelFocus } from './usePanelFocus';

interface Props {
  open: boolean;
  onClose: () => void;
  state: PublicTableState;
  myPlayerId: string | null;
  send: (msg: ClientMessage) => void;
  /** Phone layout: bottom sheet. */
  sheet?: boolean;
}

const digits = (v: string) => v.replace(/\D/g, '').slice(0, 7);

function Blinds({ state, send }: Pick<Props, 'state' | 'send'>) {
  const { smallBlind, bigBlind } = state.config;
  const [sb, setSb] = useState(String(smallBlind));
  const [bb, setBb] = useState(String(bigBlind));
  useEffect(() => {
    setSb(String(smallBlind));
    setBb(String(bigBlind));
  }, [smallBlind, bigBlind]);
  /** Blinds sent during a hand reach the table with the next one: until then the drawer confirms them itself. */
  const [sent, setSent] = useState<{ small: number; big: number } | null>(null);

  const small = Number(sb);
  const big = Number(bb);
  const valid = Number.isInteger(small) && Number.isInteger(big) && small > 0 && big >= small;
  const changed = small !== smallBlind || big !== bigBlind;
  const isSent = sent?.small === small && sent.big === big;
  const wrong = !!sb && !!bb && !valid;
  const off = !valid || !changed || isSent;
  return (
    <section className="hud-section">
      <h3>Blinds</h3>
      <div className="kd-blinds">
        <Field label="Small Blind" inputMode="numeric" value={sb} onChange={(v) => setSb(digits(v))} />
        <Field label="Big Blind" inputMode="numeric" value={bb} onChange={(v) => setBb(digits(v))} aria-invalid={wrong || undefined} />
      </div>
      <p className={`kd-hint${wrong ? ' is-error' : ''}`} role="status">
        {wrong
          ? 'Der Big Blind muss mindestens so hoch sein wie der Small Blind.'
          : isSent ? `Übernommen: ${fmtInt(small)} / ${fmtInt(big)} ab der nächsten Hand.` : 'Neue Blinds gelten ab der nächsten Hand.'}
      </p>
      <Button
        wide
        // Still a stop for the keyboard: the press that switches it off leaves the focus here.
        aria-disabled={off}
        onClick={() => {
          if (off) return;
          send({ type: 'admin:updateBlinds', smallBlind: small, bigBlind: big });
          setSent({ small, big });
        }}
      >
        Übernehmen
      </Button>
    </section>
  );
}

export default function AdminDrawer({ open, onClose, state, myPlayerId, send, sheet = false }: Props) {
  const seated = state.seats.filter((s): s is NonNullable<typeof s> => s !== null);
  const between = state.street === 'waiting' || state.street === 'showdown';
  const inPanel = usePanelFocus();
  /** The pause of the settlement is not the host's to end. */
  const held = !!state.settlementError;

  // Removing somebody asks once more.
  const [kick, setKick] = useState<{ playerId: string; name: string } | null>(null);
  useEffect(() => {
    if (!open) setKick(null);
  }, [open]);

  return (
    <>
      <Drawer open={open} title="Host-Steuerung" onClose={() => (kick ? setKick(null) : onClose())} sheet={sheet} pinned={<OwnTime state={state} playerId={myPlayerId} />}>
        <section ref={inPanel} className="hud-section">
          <h3>Spiel</h3>
          <Button wide icon="play" aria-disabled={!between} onClick={() => between && send({ type: 'admin:startHand' })}>
            Nächste Hand starten
          </Button>
          {!between && <p className="kd-hint">Geht wieder, sobald die laufende Hand vorbei ist.</p>}
          <Button wide icon="pizza" disabled={held} onClick={() => send({ type: 'admin:pause', paused: !state.isPaused })}>
            {state.isPaused ? 'Pizzapause beenden' : 'Pizzapause'}
          </Button>
          {held && <p className="kd-hint">Der Tisch wartet auf die Abrechnung. Das kann auch der Host nicht abkürzen.</p>}
          {!isPublicTable(state) && (
            <KyotoSwitchRow checked={!!state.config.fastPace} onChange={(fast) => send({ type: 'admin:setPace', fast })} label="Kurze Pausen" note="Nach jeder Hand geht es schneller weiter" />
          )}
        </section>

        {!state.config.tournament && (
          <>
            {state.pendingRebuys.length > 0 && (
              <section className="hud-section">
                <h3>Nachkauf-Anfragen</h3>
                {state.pendingRebuys.map((r) => (
                  <div key={r.playerId} className="kd-request">
                    <div className="ui-row">
                      <Avatar name={r.name} />
                      <span className="ui-row-text">
                        <span className="ui-row-name">{r.name}</span>
                        <span className="ui-row-note num">Fragt nach {fmtInt(r.amount)} Chips</span>
                      </span>
                    </div>
                    <div className="ui-actions">
                      <Button kind="quiet" aria-label={`Ablehnen: ${r.name}`} onClick={() => send({ type: 'admin:approveRebuy', playerId: r.playerId, approved: false })}>
                        Ablehnen
                      </Button>
                      <Button kind="friend" icon="check" aria-label={`Zulassen: ${r.name}`} onClick={() => send({ type: 'admin:approveRebuy', playerId: r.playerId, approved: true })}>
                        Zulassen
                      </Button>
                    </div>
                  </div>
                ))}
              </section>
            )}
            <Blinds key={String(open)} state={state} send={send} />
          </>
        )}

        <section className="hud-section">
          <h3>Spieler</h3>
          <ul className="kd-people" data-qa="host-players">
            {seated.map((s) => (
              <li key={s.playerId} className="ui-row">
                <Avatar name={s.name} rim={s.rim ? stoolSrc(s.rim) : undefined} />
                <span className="ui-row-text">
                  <span className="ui-row-name">{s.name}</span>
                  <span className="ui-row-note num">
                    {fmtInt(s.stack)} Chips{s.status === 'sitting_out' ? ' · setzt aus' : ''}
                  </span>
                </span>
                {s.isHost && <Tag icon="host">Host</Tag>}
                {s.playerId !== myPlayerId && !s.isBot && (
                  <span className="kd-ways">
                    {s.status !== 'sitting_out' && (
                      <Button kind="quiet" size="s" aria-label={`Aussetzen: ${s.name}`} onClick={() => send({ type: 'admin:forceSitOut', playerId: s.playerId })}>
                        Aussetzen
                      </Button>
                    )}
                    <Button kind="text" size="s" data-qa="kick" aria-label={`Entfernen: ${s.name}`} onClick={() => setKick({ playerId: s.playerId, name: s.name })}>
                      Entfernen
                    </Button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      </Drawer>
      <Dialog
        open={open && !!kick}
        onClose={() => setKick(null)}
        onTop
        title={`${kick?.name ?? ''} vom Tisch entfernen?`}
        actions={
          <>
            <Button kind="main" onClick={() => setKick(null)}>
              Am Tisch lassen
            </Button>
            <Button
              kind="danger"
              data-qa="kick-confirm"
              onClick={() => {
                if (kick) send({ type: 'admin:kick', playerId: kick.playerId });
                setKick(null);
              }}
            >
              Entfernen
            </Button>
          </>
        }
      >
        <p>Der Platz wird frei. Setzt sich {kick?.name} wieder, sind die Chips noch da.</p>
      </Dialog>
    </>
  );
}
