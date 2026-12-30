import { useEffect, useState } from 'react';
import type { ClientMessage, KeptHand } from '../../../shared/types/protocol';
import { fmtInt } from '../../../shared/utils/format';
import type { ShareHand } from '../../hooks/useRoomConnection';
import CallTip from './CallTip';
import { ShareHandForm } from './ShareHand';

interface Props {
  hands: KeptHand[];
  /** The hand that ended last: with a new one the list is asked for again. */
  lastHandId: string | null;
  send: (msg: ClientMessage) => void;
  share: ShareHand;
}

const FIRST = 5;
const clock = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmtInt(Math.abs(n))}`;

/** The player's own last hands at this table, inside Menü and Abrechnung. A tap opens one and lets it be shared. */
export default function PlayedHands({ hands, lastHandId, send, share }: Props) {
  const [openHand, setOpenHand] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  /** The list as it was when this opened: an empty one that is still this one has not been answered yet. */
  const [before] = useState(hands);
  useEffect(() => send({ type: 'hand:list' }), [send, lastHandId]);
  if (hands.length === 0) {
    return (
      <section className="hud-section">
        <h3>Deine letzten Hände</h3>
        {hands === before ? (
          <ul className="kd-group kd-group--wide played-hands" aria-busy="true" aria-label="Hände werden geladen">
            <li className="played-hand-wait" aria-hidden="true">
              <span />
              <span />
              <span />
            </li>
          </ul>
        ) : (
          <p className="kd-group played-hands-none">Noch keine Hand zu Ende gespielt.</p>
        )}
      </section>
    );
  }
  return (
    <section className="hud-section">
      <h3>Deine letzten Hände</h3>
      <ul className="kd-group kd-group--wide played-hands" data-qa="played-hands">
        {hands.slice(0, all ? undefined : FIRST).map((hand) => {
          const open = hand.handId === openHand;
          return (
            <li key={hand.handId}>
              <button type="button" className="played-hand" aria-expanded={open} onClick={() => setOpenHand(open ? null : hand.handId)}>
                <span className="played-hand-at kd-num">{clock.format(hand.at)}</span>
                <span className="played-hand-what">{hand.sentence}</span>
                <span className={`kd-num ${hand.net > 0 ? 'is-pos' : hand.net < 0 ? 'is-neg' : 'is-zero'}`}>{signed(hand.net)}</span>
              </button>
              {open && (
                <div className="played-hand-more">
                  {hand.lostCall && <CallTip call={hand.lostCall} />}
                  <ShareHandForm hand={hand} share={share} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {!all && hands.length > FIRST && (
        <button type="button" className="kd-btn is-secondary is-wide played-hands-more" onClick={() => setAll(true)}>
          Alle {hands.length} Hände
        </button>
      )}
    </section>
  );
}
