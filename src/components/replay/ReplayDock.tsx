import { useState } from 'react';
import { stickerById } from '../../../shared/cosmetics/loadout';
import type { ReplayFrame } from '../../../shared/replay/handReplay';
import type { SharedHand } from '../../../shared/replay/sharedHand';
import { useEmoteBar } from '../../cosmetics/loadoutStore';
import { visitor } from '../../replay/ownHands';
import type { ReplayPlayer } from '../../replay/useReplay';
import { askServer } from '../../utils/ownServer';
import HudIcon from '../hud/HudIcon';

interface Props {
  hand: SharedHand;
  player: ReplayPlayer;
  /** Stands in the place of the sentence for as long as it is set. */
  note: string | null;
  onChange: (hand: SharedHand) => void;
  onPlay: () => void;
  asksDelete: boolean;
  onKeep: () => void;
  onDelete: () => void;
}

const MARKS: Record<ReplayFrame['mark'], string> = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River', end: 'Ergebnis' };
/** Stickers shown beside the button; the most frequent come first. */
const SHOWN = 3;

/** What happened, the way through the hand, the stickers of the friends and the way to an own game. */
export default function ReplayDock({ hand, player, note, onChange, onPlay, asksDelete, onKeep, onDelete }: Props) {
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
  const total = hand.stickers.reduce((sum, s) => sum + s.count, 0);
  return (
    <div className="replay-dock" data-qa="replay-dock">
      <p className="replay-sentence" role="status">{note ?? hand.sentence}</p>
      {picks ? (
        <div className="replay-picks" role="group" aria-label="Sticker wählen">
          {bar.map((s) => (
            <button key={s.id} type="button" aria-label={s.label} aria-pressed={s.id === hand.mySticker} data-qa={`replay-sticker-${s.id}`} onClick={() => void stick(s.id)}>
              <img src={s.src} alt="" draggable={false} />
            </button>
          ))}
        </div>
      ) : (
        <div className="replay-marks" role="group" aria-label="Springen">
          {player.marks.map((mark) => (
            <button key={mark} type="button" className={mark === player.mark ? 'is-active' : ''} aria-current={mark === player.mark} data-qa={`replay-${mark}`} onClick={() => player.jump(mark)}>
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
