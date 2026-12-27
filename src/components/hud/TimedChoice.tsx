import { soundEngine } from '../../audio/soundEngine';
import Button from '../ui/Button';
import TimeBar from '../ui/TimeBar';

export type ChoicePlace = 'phone' | 'console' | 'column';

interface Props {
  /** What is asked, for a screen reader; everybody reads it in the status line. */
  label: string;
  qa: string;
  /** The one that happens without an answer comes first: it is the yellow one. */
  answers: ReadonlyArray<{ word: string; qa: string; choose: () => void }>;
  deadlineTs: number | null;
  /** Length of the whole wait, as the server plays it (`party/table/options.ts`). Only the bar is drawn from it. */
  totalMs: number;
  paused: boolean;
  place: ChoicePlace;
}

const FRAME: Record<ChoicePlace, string> = { phone: 'm-dock m-dock--turn', console: 'kyoto-action-dock', column: 'kyoto-col' };

/** The table waits for one of two answers: two buttons in the place where fold, call and raise stand otherwise. */
export default function TimedChoice({ label, qa, answers, deadlineTs, totalMs, paused, place }: Props) {
  // Yellow lies at the right, below the thumb, and on top where the buttons are stacked.
  const shown = place === 'column' ? answers : [...answers].reverse();
  return (
    <div className={FRAME[place]} role="group" aria-label={label} tabIndex={-1} data-own-keys data-qa={qa}>
      <TimeBar className="act-time" deadlineTs={deadlineTs} totalMs={totalMs} />
      <div className="act-keys">
        {shown.map((answer) => (
          <Button
            key={answer.qa}
            kind={answer === answers[0] ? 'main' : 'side'}
            size="l"
            display
            data-qa={answer.qa}
            disabled={paused}
            onClick={() => {
              soundEngine.unlock();
              answer.choose();
            }}
          >
            {answer.word}
          </Button>
        ))}
      </div>
    </div>
  );
}
