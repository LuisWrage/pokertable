import { useMemo, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { bigDecision, type Choice } from '../../../shared/replay/decision';
import { replayFrames, watchesFromSeat } from '../../../shared/replay/handReplay';
import type { SharedHand } from '../../../shared/replay/sharedHand';
import { handUrl } from '../../hooks/useRoute';
import { forgetHandKey, keyOfHand } from '../../replay/ownHands';
import { useReplay } from '../../replay/useReplay';
import { askServer } from '../../utils/ownServer';
import { shareLink } from '../../utils/shareLink';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import IconButton from '../ui/IconButton';
import type { Tone } from '../ui/Note';
import Toast from '../ui/Toast';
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
  const [note, setNote] = useState<{ text: string; tone: Tone } | null>(null);

  const share = async () => {
    const done = await shareLink({ title: hand.sentence, url: handUrl(hand.id) });
    setNote(done === 'copied' ? { text: 'Link kopiert', tone: 'good' } : done === 'refused' ? { text: 'Dein Browser lässt das Kopieren nicht zu. Nimm den Link aus der Adresszeile.', tone: 'warn' } : null);
  };
  const remove = async () => {
    setAsksDelete(false);
    const answer = await askServer(`/api/hands/${hand.id}`, { method: 'DELETE', body: { key: keyOfHand(hand.id) ?? undefined } });
    if (answer.kind !== 'ok') return setNote({ text: 'Die Hand ließ sich nicht löschen. Prüfe deine Verbindung und versuch es noch einmal.', tone: 'bad' });
    forgetHandKey(hand.id);
    onGone();
  };
  return (
    <ReplayTable
      title={`Geteilte Hand von ${hand.replay.seats.find((s) => s.seat === 0)!.name}`}
      state={player.state}
      seat={watchesFromSeat(hand.replay)}
      onHome={onPlay}
      corner={
        <>
          {mayDelete && <IconButton icon="trash" label="Hand löschen" data-qa="replay-delete" onClick={() => setAsksDelete(true)} />}
          <IconButton icon="share" label="Link teilen" hint="left" data-qa="replay-share" onClick={() => void share()} />
        </>
      }
      dock={<ReplayDock hand={hand} player={player} decision={decision} choice={choice} onChoose={setChoice} onChange={onChange} onPlay={onPlay} />}
    >
      <div className="hud-top-center ui-toasts" aria-live="polite">
        <AnimatePresence>
          {note && <Toast key={note.text} tone={note.tone} onGone={() => setNote(null)}>{note.text}</Toast>}
        </AnimatePresence>
      </div>
      <Dialog
        open={asksDelete}
        onClose={() => setAsksDelete(false)}
        title="Diese Hand löschen?"
        actions={
          <>
            <Button kind="main" onClick={() => setAsksDelete(false)}>
              Behalten
            </Button>
            <Button kind="danger" data-qa="replay-delete-confirm" onClick={() => void remove()}>
              Löschen
            </Button>
          </>
        }
      >
        <p>Der Link zeigt sie dann niemandem mehr.</p>
      </Dialog>
    </ReplayTable>
  );
}
