import { useEffect, useRef, useState } from 'react';
import { stickerById } from '../../../shared/cosmetics/loadout';
import type { Choice, Decision } from '../../../shared/replay/decision';
import type { ReplayFrame } from '../../../shared/replay/handReplay';
import type { SharedHand } from '../../../shared/replay/sharedHand';
import { fmtInt } from '../../../shared/utils/format';
import { useEmoteBar } from '../../cosmetics/loadoutStore';
import { visitor } from '../../replay/ownHands';
import type { ReplayPlayer } from '../../replay/useReplay';
import { askServer } from '../../utils/ownServer';
import Button from '../ui/Button';
import Icon from '../ui/Icon';
import Nav from '../ui/Nav';

interface Props {
  hand: SharedHand;
  player: ReplayPlayer;
  /** What a friend is asked on the way, null: nothing. `choice`: their answer. */
  decision: Decision | null;
  choice: Choice | null;
  onChoose: (choice: Choice) => void;
  onChange: (hand: SharedHand) => void;
  onPlay: () => void;
}

const MARKS: Record<ReplayFrame['mark'], string> = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River', end: 'Ergebnis' };
const CHOICES: Record<Choice, string> = { fold: 'Fold', check: 'Check', call: 'Call', bet: 'Bet', raise: 'Raise' };
/** Stickers shown beside the button; the most frequent come first. */
const SHOWN = 2;

/** What happened, the way through the hand, the stickers of the friends and the way to an own game. */
export default function ReplayDock({ hand, player, decision, choice, onChoose, onChange, onPlay }: Props) {
  const [picks, setPicks] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  // The keyboard goes into the open row, and after the own answer to the button that stops and goes on.
  useEffect(() => {
    if (picks) (row.current?.querySelector<HTMLElement>('[aria-pressed="true"]') ?? row.current?.querySelector('button'))?.focus({ preventScroll: true });
  }, [picks]);
  useEffect(() => {
    if (choice) toggle.current?.focus({ preventScroll: true });
  }, [choice]);
  const closePicks = () => {
    setPicks(false);
    opener.current?.focus({ preventScroll: true });
  };
  const bar = useEmoteBar();
  const stick = async (sticker: string) => {
    closePicks();
    const answer = await askServer(`/api/hands/${hand.id}/sticker`, { method: 'POST', body: { sticker: sticker === hand.mySticker ? null : sticker, visitor: visitor() } });
    if (answer.kind === 'ok') onChange(answer.body as SharedHand);
  };

  if (player.waits && decision) {
    return (
      <div className="replay-dock" data-qa="replay-question">
        <p className="replay-sentence is-question" role="status">Was hättest du getan?</p>
        <div className="replay-choices">
          {decision.options.map((o) => (
            <Button key={o} kind={o === 'fold' ? 'quiet' : 'side'} size="l" display amount={o === 'call' ? fmtInt(decision.toCall) : undefined} data-qa={`choice-${o}`} onClick={() => onChoose(o)}>
              {CHOICES[o]}
            </Button>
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
      <p className="replay-sentence" role="status">{sentence}</p>
      {picks ? (
        <div ref={row} className="replay-picks" role="group" aria-label="Sticker wählen" onKeyDown={(e) => e.key === 'Escape' && closePicks()}>
          {bar.map((s) => (
            <button key={s.id} type="button" aria-label={s.label} aria-pressed={s.id === hand.mySticker} data-qa={`replay-sticker-${s.id}`} onClick={() => void stick(s.id)}>
              <img src={s.src} alt="" draggable={false} />
            </button>
          ))}
        </div>
      ) : (
        <Nav
          className="replay-marks"
          label="Stelle der Hand"
          value={player.mark}
          onChange={player.jump}
          items={player.marks.map((mark) => ({ value: mark, label: MARKS[mark], qa: `replay-${mark}`, className: mark === player.mark ? 'is-active' : undefined }))}
        />
      )}
      <div className="replay-row">
        <Button ref={toggle} size="l" className="replay-toggle" icon={player.over ? 'again' : player.playing ? 'pause' : 'play'} aria-label={player.over ? 'Noch einmal' : player.playing ? 'Pause' : 'Weiter'} data-qa="replay-toggle" onClick={player.toggle}>
          {null}
        </Button>
        <Button ref={opener} kind="quiet" size="l" className="replay-stickers" aria-expanded={picks} data-qa="replay-stickers" aria-label={total ? `${total} Sticker, eigenen Sticker wählen` : 'Sticker dalassen'} onClick={() => setPicks((v) => !v)}>
          {hand.stickers.length > 0 ? (
            <>
              <span className="replay-faces">{hand.stickers.slice(0, SHOWN).map((s) => <img key={s.id} src={stickerById(s.id)?.src} alt="" draggable={false} />)}</span>
              <span className="num">{total}</span>
            </>
          ) : (
            <Icon name="face" />
          )}
          <Icon name={picks ? 'close' : 'plus'} size={16} />
        </Button>
        {/* The one yellow button of the page comes when the hand has been told. */}
        <Button kind={player.over ? 'main' : 'side'} size="l" display data-qa="replay-play" onClick={onPlay}>
          Selbst spielen
        </Button>
      </div>
    </div>
  );
}
