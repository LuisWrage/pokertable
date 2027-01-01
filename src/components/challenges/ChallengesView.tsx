import { useRef, type CSSProperties, type ReactNode } from 'react';
import { HANDBOOK, MILESTONES, rpOf, standingOf, type Line, type LineId } from '../../../shared/challenges/handbook';
import { taskById, TASK_RP, type Task } from '../../../shared/challenges/tasks';
import type { ChallengeProgress } from '../../../shared/challenges/seasonProgress';
import { seasonAt } from '../../../shared/competitive/season';
import { checkAccount, useAccount } from '../../account/accountStore';
import { askProgressAgain } from '../../challenges/challengeStore';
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
/** How many challenges a week has: as many rows wait while they are on their way. */
const WEEK_TASKS = 3;

/** The rows come one after the other, eight steps at most (challenges.css). */
const step = (index: number) => ({ '--i': Math.min(index, 7) }) as CSSProperties;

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
        <h3 className="lc-label">{title}</h3>
        <p className="lc-goals-note">{note}</p>
      </header>
      {children}
    </section>
  );
}

/** A row that is still on its way, in the shape of a real one. */
const Wait = ({ cards }: { cards: boolean }) => (
  <div className="lc-goal is-wait" aria-hidden="true">
    {cards && <span className="lc-goal-wait-cards" />}
    <div className="lc-goal-body">
      <span />
      <span />
    </div>
    <div className="lc-goal-end">
      <span />
    </div>
  </div>
);

/** One challenge of the day or the week: cards, sentence and bar. */
function TaskRow({ task, count, index }: { task: Task; count: number; index: number }) {
  const got = count >= task.goal;
  return (
    <div className={`lc-goal${got ? ' is-got' : ''}`} data-qa={`task-${task.id}`} style={step(index)}>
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
function LineRow({ line, wins, index }: { line: Line; wins: number; index: number }) {
  const at = standingOf(line, wins);
  return (
    <div className={`lc-goal is-line${at.done ? ' is-got' : ''}`} data-qa={`line-${line.id}`} style={step(index)}>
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
 * everything under each other, the Handbuch before the milestones). Type, real cards and hairlines on the ground of the page.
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
  // A guest reads the page without numbers of their own; with an account it waits for them or says they are missing.
  const loading = !onSignIn && progress === undefined;
  const failed = !onSignIn && progress === null;
  const title = useRef<HTMLHeadingElement>(null);
  const { status } = useAccount();
  const retry = () => {
    title.current?.focus({ preventScroll: true });
    askProgressAgain();
    if (status === 'unreachable') void checkAccount();
  };
  // The rows of the week follow the one of the day, then the Handbuch and the milestones.
  const first = day ? 1 + (progress?.week.length ?? 0) : 0;
  return (
    <section className="lc-sheet lc-challenges" data-qa="challenges" aria-label="Challenges">
      <header className="lc-sheet-head">
        <div className="lc-sheet-heading">
          <h2 className="lc-sheet-title" ref={title} tabIndex={-1}>
            Challenges
          </h2>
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
      <div className="lc-read">
        {failed && (
          <div className="lc-challenges-error" data-qa="challenges-error">
            <p className="lc-sheet-sub" role="status">
              Dein Fortschritt lässt sich gerade nicht laden. Schau gleich noch einmal vorbei.
            </p>
            <button type="button" className="lc-ghost" data-qa="challenges-retry" onClick={retry}>
              Erneut versuchen
            </button>
          </div>
        )}
        <div className="lc-challenges-body" hidden={failed} aria-busy={loading || undefined}>
          {loading && (
            <>
              <span className="lc-visually-hidden" role="status">
                Wird geladen
              </span>
              <div className="lc-challenges-now">
                <Group title="Heute" note={null}>
                  <Wait cards />
                </Group>
                <Group title="Diese Woche" note={null}>
                  {Array.from({ length: WEEK_TASKS }, (_, i) => (
                    <Wait key={i} cards />
                  ))}
                </Group>
              </div>
            </>
          )}
          {progress && day && (
            <div className="lc-challenges-now">
              <Group title="Heute" note={`Noch ${fmtTimeLeft(progress.dayEndsAt - now)}`}>
                <TaskRow task={day} count={progress.day.count} index={0} />
              </Group>
              <Group title="Diese Woche" note={`Noch ${fmtTimeLeft(progress.weekEndsAt - now)}`}>
                {progress.week.map((w, i) => {
                  const task = taskById(w.id);
                  return task && <TaskRow key={w.id} task={task} count={w.count} index={i + 1} />;
                })}
              </Group>
            </div>
          )}
          <Group className="lc-challenges-book" title="Handbuch" note={loading ? season : <>{season}, {sum(book)}</>}>
            {HANDBOOK.map((l, i) => (loading ? <Wait key={l.id} cards={!!l.cards} /> : <LineRow key={l.id} line={l} wins={wins[l.id] ?? 0} index={first + i} />))}
          </Group>
          <Group className="lc-challenges-miles" title="Meilensteine" note={loading ? null : sum(miles)}>
            {MILESTONES.map((l, i) => (loading ? <Wait key={l.id} cards={false} /> : <LineRow key={l.id} line={l} wins={wins[l.id] ?? 0} index={first + HANDBOOK.length + i} />))}
          </Group>
        </div>
      </div>
    </section>
  );
}
