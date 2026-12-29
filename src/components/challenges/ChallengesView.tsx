import type { ReactNode } from 'react';
import { HANDBOOK, MILESTONES, rpOf, standingOf, type Line, type LineId } from '../../../shared/challenges/handbook';
import { taskById, TASK_RP, type Task } from '../../../shared/challenges/tasks';
import type { ChallengeProgress } from '../../../shared/challenges/seasonProgress';
import { seasonAt } from '../../../shared/competitive/season';
import { useNow } from '../../hooks/useNow';
import { fmtInt, fmtTimeLeft } from '../../../shared/utils/format';
import SeasonStanding from '../competitive/SeasonStanding';
import Qty from '../lobby/Qty';
import DoneMark from './DoneMark';
import HandCards from './HandCards';

interface Props {
  /** Undefined while it is on its way, null when there is none to show. */
  progress: ChallengeProgress | null | undefined;
  rp: number;
  position: number | null;
  /** Without an account nothing is counted: the page says so and leads to the sign-in. */
  onSignIn: (() => void) | null;
}

const NO_WINS: Partial<Record<LineId, number>> = {};

/** "3/5". Something to do once has no count and no bar: the sentence says it all. */
function Count({ of, goal }: { of: number; goal: number }) {
  if (goal === 1) return null;
  return (
    <span className="lc-num lc-goal-count">
      {fmtInt(of)}
      <span className="lc-goal-of">/{fmtInt(goal)}</span>
    </span>
  );
}

/** A thin line that fills up. It shows the same count and goal as the numbers beside it. */
const Bar = ({ of, goal }: { of: number; goal: number }) =>
  of < goal && goal > 1 ? (
    <div className="lc-goal-bar" aria-hidden>
      <i style={{ width: `${(of / goal) * 100}%` }} />
    </div>
  ) : null;

const Reward = ({ rp, got }: { rp: number; got: boolean }) => <Qty className={`lc-goal-rp${got ? ' is-got' : ''}`} value={`+${fmtInt(rp)}`} unit="RP" />;

function Group({ title, note, className = '', children }: { title: string; note: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={`lc-goals ${className}`} aria-label={title}>
      <header className="lc-goals-head">
        <h3 className="lc-goals-title">{title}</h3>
        <p className="lc-goals-note">{note}</p>
      </header>
      {children}
    </section>
  );
}

/** One challenge of the day or the week: cards, sentence and bar. */
function TaskRow({ task, count }: { task: Task; count: number }) {
  const got = count >= task.goal;
  return (
    <div className={`lc-goal${got ? ' is-got' : ''}`} data-qa={`task-${task.id}`}>
      <HandCards codes={task.cards ?? null} done={got} />
      <div className="lc-goal-body">
        <p className="lc-goal-name">{task.text}</p>
        <Bar of={count} goal={task.goal} />
      </div>
      <div className="lc-goal-end">
        <Reward rp={TASK_RP[task.kind]} got={got} />
        {got ? <span className="lc-goal-done">Geschafft</span> : <Count of={count} goal={task.goal} />}
      </div>
    </div>
  );
}

/** One line of the Handbuch or a milestone. The bar and the count belong to the running stage; which one that is stands beside the name. */
function LineRow({ line, wins }: { line: Line; wins: number }) {
  const at = standingOf(line, wins);
  return (
    <div className={`lc-goal is-line${at.done ? ' is-got' : ''}`} data-qa={`line-${line.id}`}>
      {line.cards && <HandCards codes={line.cards} made={line.made} dark={wins === 0} done={at.done} />}
      <div className="lc-goal-body">
        <p className="lc-goal-name">
          {line.name}
          {!at.done && line.stages.length > 1 && (
            <span className="lc-goal-stage">
              {' '}
              Stufe {at.full + 1} von {line.stages.length}
            </span>
          )}
          {at.done && !line.cards && <DoneMark />}
        </p>
        <p className="lc-goal-meta">
          {line.task ?? (
            <>
              Etwa alle <span className="lc-num">{fmtInt(line.oneIn ?? 0)}</span> Hände
            </>
          )}
        </p>
      </div>
      <Bar of={at.count} goal={at.goal} />
      <div className="lc-goal-end">
        <Reward rp={at.done ? at.earnedRp : at.nextRp} got={at.done} />
        {at.done ? <span className="lc-goal-done">Geschafft</span> : <Count of={at.count} goal={at.goal} />}
      </div>
    </div>
  );
}

/**
 * Challenges reading view: today, this week and the milestones on the left, the season's Handbuch on the right (phone:
 * everything under each other, the Handbuch before the milestones). Type, real cards and hairlines in front of the dimmed room, no card and no box.
 */
export default function ChallengesView({ progress, rp, position, onSignIn }: Props) {
  const now = useNow(!!progress, 30_000);
  const season = seasonAt(now).label;
  const wins = progress?.season ?? NO_WINS;
  const day = progress ? taskById(progress.day.id) : null;
  const book = rpOf(HANDBOOK, wins);
  const miles = rpOf(MILESTONES, wins);
  const sum = (s: { earned: number; total: number }) => (
    <>
      <span className="lc-num">{fmtInt(s.earned)}</span> von <span className="lc-num">{fmtInt(s.total)}</span> RP
    </>
  );
  return (
    <section className="lc-sheet lc-challenges" data-qa="challenges" aria-label="Challenges">
      <header className="lc-sheet-head">
        <div className="lc-sheet-heading">
          <h2 className="lc-sheet-title">Challenges</h2>
          <p className="lc-sheet-sub">Hier zählt jeder Sieg an einem öffentlichen Tisch.</p>
        </div>
        {onSignIn ? (
          <div className="lc-challenges-guest">
            <p className="lc-sheet-sub">Mit einem Konto bekommst du dafür RP.</p>
            <button type="button" className="lc-ghost" data-qa="challenges-signin" onClick={onSignIn}>
              Anmelden
            </button>
          </div>
        ) : (
          <SeasonStanding rp={rp} position={position} />
        )}
      </header>
      {!onSignIn && progress === null && (
        <p className="lc-sheet-sub" role="status">
          Dein Fortschritt lässt sich gerade nicht laden. Schau gleich noch einmal vorbei.
        </p>
      )}
      <div className="lc-challenges-body" hidden={!onSignIn && !progress}>
        {progress && day && (
          <div className="lc-challenges-now">
            <Group title="Heute" note={`Noch ${fmtTimeLeft(progress.dayEndsAt - now)}`}>
              <TaskRow task={day} count={progress.day.count} />
            </Group>
            <Group title="Diese Woche" note={`Noch ${fmtTimeLeft(progress.weekEndsAt - now)}`}>
              {progress.week.map((w) => {
                const task = taskById(w.id);
                return task && <TaskRow key={w.id} task={task} count={w.count} />;
              })}
            </Group>
          </div>
        )}
        <Group className="lc-challenges-book" title="Handbuch" note={<>{season}, {sum(book)}</>}>
          {HANDBOOK.map((l) => (
            <LineRow key={l.id} line={l} wins={wins[l.id] ?? 0} />
          ))}
        </Group>
        <Group className="lc-challenges-miles" title="Meilensteine" note={sum(miles)}>
          {MILESTONES.map((l) => (
            <LineRow key={l.id} line={l} wins={wins[l.id] ?? 0} />
          ))}
        </Group>
      </div>
    </section>
  );
}
