import type { ReactNode } from 'react';
import { HANDBOOK, MILESTONES, rpOf, standingOf, type Line, type LineId } from '../../../shared/challenges/handbook';
import { taskById, TASK_RP, type Task } from '../../../shared/challenges/tasks';
import type { ChallengeProgress } from '../../../shared/challenges/seasonProgress';
import { seasonAt } from '../../../shared/competitive/season';
import { useNow } from '../../hooks/useNow';
import { fmtInt, fmtTimeLeft } from '../../../shared/utils/format';
import Qty from '../lobby/Qty';
import Button from '../ui/Button';
import EmptyState from '../ui/EmptyState';
import Icon, { type IconName } from '../ui/Icon';
import Progress from '../ui/Progress';
import Skeleton from '../ui/Skeleton';
import Tag from '../ui/Tag';
import HandCards from './HandCards';
import LeagueStanding from './LeagueStanding';

interface Props {
  /** Undefined while it is on its way, null when there is none to show. */
  progress: ChallengeProgress | null | undefined;
  rp: number;
  position: number | null;
  /** Without an account nothing is counted: the page says so and leads to the sign-in. */
  onSignIn: (() => void) | null;
}

const NO_WINS: Partial<Record<LineId, number>> = {};

/** Milestones have no hand to show: a chip with a sign stands in its place. */
const SIGN: Partial<Record<LineId, IconName>> = { bluff: 'face', knockout: 'chips', streak: 'again', stamina: 'clock' };

function Group({ title, note, className = '', children }: { title: string; note?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={`lc-goals${className}`} aria-label={title}>
      <header className="lc-goals-head">
        <h3 className="ui-heading">{title}</h3>
        {note && <p className="lc-goals-note">{note}</p>}
      </header>
      {children}
    </section>
  );
}

interface GoalProps {
  qa: string;
  /** The hand, or the sign of a milestone. */
  picture: ReactNode;
  name: string;
  /** Which stage is running, how rare the hand is, what has to happen. */
  note?: ReactNode;
  count: number;
  goal: number;
  rp: number;
  done: boolean;
}

/** One thing to reach. Always in this order: the picture, its name and what it pays, the stage, how far it is. */
function Goal({ qa, picture, name, note, count, goal, rp, done }: GoalProps) {
  return (
    <div className={`lc-goal${done ? ' is-got' : ''}`} data-qa={qa}>
      <div className="lc-goal-picture">{picture}</div>
      <p className="lc-goal-name">{name}</p>
      <Qty className="lc-goal-rp" tone={done ? 'good' : undefined} value={`+${fmtInt(rp)}`} unit="RP" />
      {(note || done) && (
        <p className="lc-goal-note">
          {done && (
            <Tag className="lc-done-mark" tone="good" icon="check">
              Geschafft
            </Tag>
          )}
          {note}
        </p>
      )}
      <Progress className="lc-goal-bar" value={count} max={goal} label={name}>
        <span className="lc-goal-count">
          {fmtInt(count)}/{fmtInt(goal)}
        </span>
      </Progress>
    </div>
  );
}

const TaskRow = ({ task, count }: { task: Task; count: number }) => (
  <Goal qa={`task-${task.id}`} picture={<HandCards codes={task.cards ?? null} />} name={task.text} count={Math.min(count, task.goal)} goal={task.goal} rp={TASK_RP[task.kind]} done={count >= task.goal} />
);

/** One line of the Handbuch or a milestone. The bar and the count belong to the running stage. */
function LineRow({ line, wins }: { line: Line; wins: number }) {
  const at = standingOf(line, wins);
  const many = line.stages.length > 1;
  return (
    <Goal
      qa={`line-${line.id}`}
      picture={
        line.cards ? (
          <HandCards codes={line.cards} made={line.made} dark={wins === 0} />
        ) : (
          <span className={`lc-goal-sign${wins === 0 ? ' is-dark' : ''}`}>
            <Icon name={SIGN[line.id] ?? 'spade'} size={24} />
          </span>
        )
      }
      name={line.name}
      note={
        <>
          {!at.done && many && (
            <span className="lc-goal-stage">
              Stufe {at.full + 1} von {line.stages.length}
            </span>
          )}
          <span>{line.task ?? `Etwa alle ${fmtInt(line.oneIn ?? 0)} Hände`}</span>
        </>
      }
      count={at.count}
      goal={at.goal}
      rp={at.done ? at.earnedRp : at.nextRp}
      done={at.done}
    />
  );
}

/** Holds the place of the challenges while the account is asked. */
const Waiting = ({ rows }: { rows: number }) => (
  <>
    {Array.from({ length: rows }, (_, i) => (
      <div className="lc-goal" key={i} aria-hidden="true">
        <div className="lc-goal-picture">
          <Skeleton shape="block" w="100%" h="100%" />
        </div>
        <span className="lc-goal-name">
          <Skeleton w={['72%', '54%', '64%'][i % 3]} />
        </span>
        <span className="lc-goal-bar">
          <Skeleton w="100%" />
        </span>
      </div>
    ))}
  </>
);

/**
 * Challenges: the own league on top, then today, this week and the milestones, and the Handbuch of the season beside
 * them (phone: under each other, the Handbuch before the milestones).
 */
export default function ChallengesView({ progress, rp, position, onSignIn }: Props) {
  const now = useNow(!!progress, 30_000);
  const season = seasonAt(now).label;
  const wins = progress?.season ?? NO_WINS;
  const day = progress ? taskById(progress.day.id) : null;
  const loading = !onSignIn && progress === undefined;
  const failed = !onSignIn && progress === null;
  const sum = (lines: readonly Line[]) => {
    const { earned, total } = rpOf(lines, wins);
    return (
      <>
        {season} · {fmtInt(earned)} von <Qty value={fmtInt(total)} unit="RP" />
      </>
    );
  };
  return (
    <section className="lc-sheet lc-challenges" data-qa="challenges" aria-label="Challenges" aria-busy={loading}>
      <header className="lc-sheet-head">
        <h2 className="lc-sheet-title">Challenges</h2>
        <p className="lc-sheet-sub">Siege zählen an allen öffentlichen Tischen.</p>
      </header>
      {onSignIn ? (
        <EmptyState
          className="lc-challenges-guest"
          mark="cards"
          title="Ohne Konto zählt hier noch nichts"
          action={
            <Button kind="main" data-qa="challenges-signin" onClick={onSignIn}>
              Anmelden
            </Button>
          }
        >
          Melde dich an, dann zählen deine Siege und bringen dir RP für deine Liga.
        </EmptyState>
      ) : (
        <LeagueStanding rp={rp} position={position}>
          <Qty size="xl" value={fmtInt(rp)} unit="RP" />
        </LeagueStanding>
      )}
      {failed && (
        <EmptyState mark="offline" title="Deine Challenges lassen sich gerade nicht laden" action={<Button onClick={() => window.location.reload()}>Noch einmal</Button>}>
          Meist klappt es beim zweiten Versuch.
        </EmptyState>
      )}
      {!failed && (
        <div className="lc-challenges-body">
          {loading && (
            <div className="lc-challenges-now" role="status" aria-label="Challenges werden geladen">
              <Group title="Heute">
                <Waiting rows={1} />
              </Group>
              <Group title="Diese Woche">
                <Waiting rows={3} />
              </Group>
            </div>
          )}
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
          <Group className=" lc-challenges-book" title="Handbuch" note={loading ? season : sum(HANDBOOK)}>
            {loading ? <Waiting rows={HANDBOOK.length} /> : HANDBOOK.map((l) => <LineRow key={l.id} line={l} wins={wins[l.id] ?? 0} />)}
          </Group>
          <Group className=" lc-challenges-miles" title="Meilensteine" note={loading ? season : sum(MILESTONES)}>
            {loading ? <Waiting rows={MILESTONES.length} /> : MILESTONES.map((l) => <LineRow key={l.id} line={l} wins={wins[l.id] ?? 0} />)}
          </Group>
        </div>
      )}
    </section>
  );
}
