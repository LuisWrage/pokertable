import { useState, type CSSProperties } from 'react';
import { soundEngine } from '../../audio/soundEngine';
import { feel } from '../../utils/feel';

/** Time that runs out, as a line that gets shorter. It stands still while the table is paused (`deadlineTs` null). */
export function TimeLine({ deadlineTs, totalMs }: { deadlineTs: number | null; totalMs: number }) {
  const [left] = useState(() => (deadlineTs === null ? totalMs : Math.max(0, deadlineTs - Date.now())));
  return (
    <span className="deal-time" aria-hidden>
      <span style={{ '--from': Math.min(1, left / totalMs), animationDuration: `${left}ms`, animationPlayState: deadlineTs === null ? 'paused' : 'running' } as CSSProperties} />
    </span>
  );
}

export type ChoicePlace = 'phone' | 'console' | 'column';

interface Props {
  /** What is asked, for a screen reader; everybody reads it in the status line. */
  label: string;
  qa: string;
  /** The one that happens without an answer comes first. */
  answers: ReadonlyArray<{ word: string; qa: string; choose: () => void }>;
  deadlineTs: number | null;
  /** Length of the whole wait, as the server plays it (`party/table/options.ts`). Only the line is drawn from it. */
  totalMs: number;
  paused: boolean;
  place: ChoicePlace;
}

/** The table waits for one of two answers: two buttons in the place where fold, call and raise stand otherwise. */
export default function TimedChoice({ label, qa, answers, deadlineTs, totalMs, paused, place }: Props) {
  const phone = place === 'phone';
  const frame = phone ? 'm-dock' : place === 'column' ? 'kyoto-col' : 'kyoto-action-dock is-plain';
  return (
    <div className={`${frame} deal-choice`} role="group" aria-label={label} data-qa={qa}>
      <TimeLine key={deadlineTs} deadlineTs={deadlineTs} totalMs={totalMs} />
      <div className={phone ? 'm-actions' : place === 'column' ? 'deal-choice-column' : 'kyoto-action-row'}>
        {answers.map((answer, i) => {
          const look = i ? 'raise' : 'call';
          return (
            <button
              key={answer.qa}
              type="button"
              className={phone ? `m-btn m-btn--${look}` : `kyoto-btn kyoto-btn-${look}`}
              data-qa={answer.qa}
              disabled={paused}
              onClick={() => {
                soundEngine.unlock();
                feel('done');
                answer.choose();
              }}
            >
              {answer.word}
            </button>
          );
        })}
      </div>
    </div>
  );
}
