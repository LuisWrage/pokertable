import { useEffect, useState } from 'react';
import { fmtInt } from '../../../shared/utils/format';
import { isPublicTable } from '../../../shared/utils/tableCodes';
import type { ClientMessage, PublicSeatState, PublicTableState } from '../../../shared/types/protocol';
import { awaitsRebuy, requestRebuy } from '../../room/rebuy';
import Button from '../ui/Button';
import { KyotoSwitchRow } from '../ui/KyotoSwitch';
import { usePanelFocus } from './usePanelFocus';

interface RowProps {
  state: PublicTableState;
  me: PublicSeatState;
  send: (msg: ClientMessage) => void;
}

/** A wish spoken during a hand counts from the next one: until then the switch keeps it. */
function SitOut({ state, me, send }: RowProps) {
  const [wish, setWish] = useState<{ handId: string; out: boolean } | null>(null);
  useEffect(() => setWish(null), [me.status]);
  const rests = me.status === 'sitting_out';
  const waits = wish?.handId === state.handId && wish.out !== rests ? wish : null;
  const out = waits ? waits.out : rests;
  return (
    <KyotoSwitchRow
      label="Aussetzen"
      note={
        waits
          ? waits.out ? 'Ab der nächsten Hand bekommst du keine Karten' : 'Ab der nächsten Hand bist du wieder dabei'
          : out ? 'Dein Platz bleibt frei für dich' : 'Du behältst deinen Platz, ohne Karten'
      }
      checked={out}
      onChange={(next) => {
        setWish({ handId: state.handId, out: next });
        send({ type: 'seat:sitOut', sittingOut: next });
      }}
    />
  );
}

function Rebuy({ state, me, send }: RowProps) {
  const broke = me.stack === 0 && !me.hasCards;
  const chips = fmtInt(state.config.startingStack);
  const open = isPublicTable(state);
  const asked = awaitsRebuy(state, me);
  const off = asked || (open && !broke);
  return (
    <>
      <Button
        wide
        // Yellow only when it is what the player needs: with chips in front, buying in again is a choice.
        kind={me.stack === 0 ? 'main' : 'quiet'}
        icon="chips"
        // Still a stop for the keyboard: the press that switches it off leaves the focus here.
        aria-disabled={off}
        onClick={() => !off && requestRebuy(state, me, send)}
      >
        {asked ? 'Nachkauf angefragt' : me.isHost || open ? `${chips} Chips nachkaufen` : `Nachkauf über ${chips} Chips anfragen`}
      </Button>
      {asked ? <p className="kd-hint">Der Host entscheidet darüber.</p> : open && !broke && <p className="kd-hint">Nachkaufen geht, sobald dein Stack leer ist.</p>}
    </>
  );
}

interface Props {
  state: PublicTableState;
  me: PublicSeatState | null;
  send: (msg: ClientMessage) => void;
  /** Gives the seat back and stays to watch. Absent at a ranked table, where nobody watches. */
  onStandUp?: () => void;
  /** Away from the table. */
  onExit: () => void;
  exitQa: string;
}

/** The first group of the menu: sitting out, getting up, leaving, and new chips. */
export default function MySeat({ state, me, send, onStandUp, onExit, exitQa }: Props) {
  const inPanel = usePanelFocus();
  const exit = (
    <Button icon="exit" wide data-qa={exitQa} onClick={onExit}>
      Tisch verlassen
    </Button>
  );
  return (
    <section ref={inPanel} className="hud-section">
      <h3>{me ? 'Mein Platz' : 'Du schaust zu'}</h3>
      {me && onStandUp ? (
        <>
          <SitOut state={state} me={me} send={send} />
          <div className="ui-actions">
            <Button icon="seat" data-qa="stand-up" onClick={onStandUp}>
              Aufstehen
            </Button>
            {exit}
          </div>
          <p className="kd-hint">Wer aufsteht, gibt den Platz frei und schaut zu.</p>
          {!state.config.tournament && <Rebuy state={state} me={me} send={send} />}
        </>
      ) : (
        exit
      )}
    </section>
  );
}
