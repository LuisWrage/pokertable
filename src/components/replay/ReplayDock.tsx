import { useState } from 'react';
import { stickerById } from '../../../shared/cosmetics/loadout';
import type { Choice, Decision } from '../../../shared/replay/decision';
import type { ReplayFrame } from '../../../shared/replay/handReplay';
import type { SharedHand } from '../../../shared/replay/sharedHand';
import { fmtInt } from '../../../shared/utils/format';
import { useEmoteBar } from '../../cosmetics/loadoutStore';
import { visitor } from '../../replay/ownHands';
import type { ReplayPlayer } from '../../replay/useReplay';
import { askServer } from '../../utils/ownServer';
import HudIcon from '../hud/HudIcon';
import GlideMark from '../ui/GlideMark';

interface Props {
  hand: SharedHand;
  player: ReplayPlayer;
  /** What a friend is asked on the way, null: nothing. `choice`: their answer. */
  decision: Decision | null;
  choice: Choice | null;
  onChoose: (choice: Choice) => void;
  /** Stands in the place of the sentence for as long as it is set. */
  note: string | null;
  onChange: (hand: SharedHand) => void;
  onPlay: () => void;
  asksDelete: boolean;
  onKeep: () => void;
  onDelete: () => void;
}

const MARKS: Record<ReplayFrame['mark'], string> = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River', end: 'Ergebnis' };
const CHOICES: Record<Choice, string> = { fold: 'Fold', check: 'Check', call: 'Call', bet: 'Bet', raise: 'Raise' };
/** Stickers shown beside the button; the most frequent come first. */
const SHOWN = 3;

/** What happened, the way through the hand, the stickers of the friends and the way to an own game. */
export default function ReplayDock({ hand, player, decision, choice, onChoose, note, onChange, onPlay, asksDelete, onKeep, onDelete }: Props) {
  const [picks, setPicks] = useState(false);
  const bar = useEmoteBar();
  const stick = async (sticker: string) => {
    setPicks(false);
    const answer = await askServer(`/api/hands/${hand.id}/sticker`, { method: 'POST', body: { sticker: sticker === hand.mySticker ? null : sticker, visitor: visitor() } });
    if (answer.kind === 'ok') onChange(answer.body as SharedHand);
  };

  if (asksDelete) {
    return (
      <div className="replay-dock">
        <p className="replay-sentence">Hand löschen? Der Link zeigt sie dann niemandem mehr.</p>
        <div className="kd-grid2">
          <button type="button" className="kd-btn is-secondary" onClick={onKeep}>Behalten</button>
          <button type="button" className="kd-btn is-alarm" data-qa="replay-delete-confirm" onClick={onDelete}>Löschen</button>
        </div>
      </div>
    );
  }
  if (player.waits && decision) {
    return (
      <div className="replay-dock" data-qa="replay-question">
        <p className="replay-sentence" role="status">Was hättest du getan?</p>
        <div className="replay-choices">
          {decision.options.map((o) => (
            <button key={o} type="button" className="kd-btn is-secondary" data-qa={`choice-${o}`} onClick={() => onChoose(o)}>
              {CHOICES[o]}
              {o === 'call' && <span className="kd-num">{fmtInt(decision.toCall)}</span>}
            </button>
          ))}
        </div>
      </div>
    );
  }
  const sharer = hand.replay.seats.find((s) => s.seat === 0)!.name;
  // The sentence tells how the hand ends: a friend reads it when they have seen it.
  const sentence = !decision || player.over ? hand.sentence
    : !choice ? `${sharer} spielt diese Hand.${player.index < decision.frame ? ' Gleich entscheidest du.' : ''}`
      : choice === decision.did ? `${CHOICES[choice]}. Das hat ${sharer} auch gemacht.`
        : `Du: ${CHOICES[choice]}. ${sharer}: ${CHOICES[decision.did]}${decision.did === 'bet' ? ` ${fmtInt(decision.to)}` : decision.did === 'raise' ? ` auf ${fmtInt(decision.to)}` : ''}.`;
  const total = hand.stickers.reduce((sum, s) => sum + s.count, 0);
  return (
    <div className="replay-dock" data-qa="replay-dock">
      <p className="replay-sentence" role="status">{note ?? sentence}</p>
      {picks ? (
        <div className="replay-picks" role="group" aria-label="Sticker wählen">
          {bar.map((s) => (
            <button key={s.id} type="button" aria-label={s.label} aria-pressed={s.id === hand.mySticker} data-qa={`replay-sticker-${s.id}`} onClick={() => void stick(s.id)}>
              <img src={s.src} alt="" draggable={false} />
            </button>
          ))}
        </div>
      ) : (
        <div className="replay-marks rail" role="group" aria-label="Springen">
          <GlideMark at={player.mark} />
          {player.marks.map((mark) => (
            <button key={mark} type="button" className={mark === player.mark ? 'is-active' : ''} aria-current={mark === player.mark} aria-pressed={mark === player.mark} data-qa={`replay-${mark}`} onClick={() => player.jump(mark)}>
              {MARKS[mark]}
            </button>
          ))}
        </div>
      )}
      <div className="replay-row">
        <button type="button" className="m-icon" data-qa="replay-toggle" aria-label={player.over ? 'Noch einmal' : player.playing ? 'Pause' : 'Weiter'} onClick={player.toggle}>
          <HudIcon name={player.over ? 'again' : player.playing ? 'pause' : 'play'} size={24} />
        </button>
        <button type="button" className={`replay-stickers${picks ? ' is-on' : ''}`} aria-expanded={picks} data-qa="replay-stickers" aria-label={total ? `${total} Sticker, eigenen Sticker wählen` : 'Sticker dalassen'} onClick={() => setPicks((v) => !v)}>
          {total === 0 ? <HudIcon name="face" size={24} stroke={1.5} /> : hand.stickers.slice(0, SHOWN).map((s) => <img key={s.id} src={stickerById(s.id)?.src} alt="" draggable={false} />)}
          {total > 1 && <span className="tabular-nums">{total}</span>}
        </button>
        <button type="button" className="kd-btn is-primary" data-qa="replay-play" onClick={onPlay}>Selbst spielen</button>
      </div>
    </div>
  );
}
