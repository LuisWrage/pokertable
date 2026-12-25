import { useMemo, useState } from 'react';
import { bigDecision, type Choice } from '../../../shared/replay/decision';
import { replayFrames, watchesFromSeat } from '../../../shared/replay/handReplay';
import type { SharedHand } from '../../../shared/replay/sharedHand';
import { handUrl } from '../../hooks/useRoute';
import { forgetHandKey, keyOfHand } from '../../replay/ownHands';
import { useReplay } from '../../replay/useReplay';
import { askServer } from '../../utils/ownServer';
import { shareLink } from '../../utils/shareLink';
import HudIcon from '../hud/HudIcon';
import ReplayDock from './ReplayDock';
import ReplayTable from './ReplayTable';

interface Props {
  hand: SharedHand;
  onChange: (hand: SharedHand) => void;
  onGone: () => void;
  onPlay: () => void;
}

/** The table of a shared hand. Everything on it is the real table; only the buttons are those of a player. */
export default function ReplayRoom({ hand, onChange, onGone, onPlay }: Props) {
  const mayDelete = hand.mine || !!keyOfHand(hand.id);
  const frames = useMemo(() => replayFrames(hand.replay), [hand.replay]);
  // Whoever shared it knows what they did.
  const decision = useMemo(() => (mayDelete ? null : bigDecision(hand.replay, frames)), [mayDelete, hand.replay, frames]);
  const [choice, setChoice] = useState<Choice | null>(null);
  const player = useReplay(frames, decision && !choice ? decision.frame : null);
  const [asksDelete, setAsksDelete] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const share = async () => {
    const done = await shareLink({ title: hand.sentence, url: handUrl(hand.id) });
    setNote(done === 'copied' ? 'Link kopiert' : null);
  };
  const remove = async () => {
    const answer = await askServer(`/api/hands/${hand.id}`, { method: 'DELETE', body: { key: keyOfHand(hand.id) ?? undefined } });
    if (answer.kind !== 'ok') return setNote('Das Löschen hat nicht geklappt.');
    forgetHandKey(hand.id);
    onGone();
  };
  return (
    <ReplayTable
      state={player.state}
      seat={watchesFromSeat(hand.replay)}
      corner={
        <>
          {mayDelete && (
            <button type="button" className="m-icon" aria-label="Hand löschen" data-qa="replay-delete" onClick={() => setAsksDelete(true)}>
              <HudIcon name="trash" />
            </button>
          )}
          <button type="button" className="m-icon" aria-label="Link teilen" data-qa="replay-share" onClick={() => void share()}>
            <HudIcon name="share" />
          </button>
        </>
      }
      dock={
        <ReplayDock
          hand={hand} player={player} decision={decision} choice={choice} onChoose={setChoice} note={note} onChange={onChange} onPlay={onPlay}
          asksDelete={asksDelete} onKeep={() => setAsksDelete(false)} onDelete={() => void remove()}
        />
      }
    />
  );
}
