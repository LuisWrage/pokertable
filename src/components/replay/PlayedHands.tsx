import { useEffect, useState } from 'react';
import type { ClientMessage, KeptHand } from '../../../shared/types/protocol';
import type { ShareHand } from '../../hooks/useRoomConnection';
import { signed, toneOf } from '../drawers/amounts';
import Button from '../ui/Button';
import Icon from '../ui/Icon';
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

/** The player's own last hands at this table, inside the menu. A tap opens one and lets it be shared. */
export default function PlayedHands({ hands, lastHandId, send, share }: Props) {
  const [openHand, setOpenHand] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => send({ type: 'hand:list' }), [send, lastHandId]);
  if (hands.length === 0) return null;
  return (
    <section className="hud-section">
      <h3>Deine letzten Hände</h3>
      <ul className="played-hands" data-qa="played-hands">
        {hands.slice(0, all ? undefined : FIRST).map((hand) => {
          const open = hand.handId === openHand;
          return (
            <li key={hand.handId}>
              <button type="button" className="played-hand" aria-expanded={open} onClick={() => setOpenHand(open ? null : hand.handId)}>
                <span className="played-hand-text">
                  <span className="played-hand-what">{hand.sentence}</span>
                  <span className="played-hand-at num">{clock.format(hand.at)}</span>
                </span>
                <span className={`played-hand-net num ${toneOf(hand.net)}`}>{signed(hand.net)}</span>
                <Icon name="chevron-down" size={20} />
              </button>
              {open && (
                <div className="played-hand-more">
                  {hand.lostCall && <CallTip call={hand.lostCall} />}
                  <ShareHandForm hand={hand} share={share} inList />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {!all && hands.length > FIRST && (
        <Button kind="quiet" wide onClick={() => setAll(true)}>
          Alle {hands.length} Hände
        </Button>
      )}
    </section>
  );
}
