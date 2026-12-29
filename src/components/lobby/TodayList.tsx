import { useEffect, useMemo, useRef, useState } from 'react';
import type { PlannedEvening } from '../../../shared/evening/types';
import type { WeekHand } from '../../../shared/replay/sharedHand';
import { checkAccount } from '../../account/accountStore';
import type { AccountStatus } from '../../account/accountSync';
import type { AccountProgress } from '../../challenges/challengeStore';
import { askNextEvening } from '../../evening/planned';
import type { Navigate } from '../../hooks/useRoute';
import { watchFriend } from '../../hooks/useSocialLink';
import { askLastTable } from '../../room/ownTable';
import { isWeekSeen } from '../../social/development';
import { useSocial } from '../../social/socialStore';
import { todayRows, type LastTable, type TodayRow } from '../../social/todayRows';
import { askServer } from '../../utils/ownServer';
import type { LobbyView } from './lobbyState';

export interface TodayProps {
  status: AccountStatus;
  progress: AccountProgress | null | undefined;
  onView: (view: LobbyView) => void;
  /** The own numbers, in a window beside the row. */
  onNumbers: (from: HTMLElement) => void;
  navigate: Navigate;
}

/** The hand of the week, and whether the question for it failed. */
interface Week {
  hand: WeekHand | null;
  failed: boolean;
}

/** As many lines as the block is tall, at most. */
const LINES = 2;

/** The last answers: coming back to the start shows them at once while they are asked again. */
let remembered: { status: AccountStatus; table: LastTable | null | undefined; evening: PlannedEvening | null | undefined; week: Week | undefined } | null = null;

/**
 * "Heute": a reason to sit down, a line each. The block keeps its height while it loads, with and without lines, so
 * nothing moves; how many lines there is room for is up to the stylesheet.
 */
export default function TodayList({ status, progress, onView, onNumbers, navigate }: TodayProps) {
  const { friends } = useSocial();
  const [memory] = useState(() => (remembered?.status === status ? remembered : null));
  // Undefined while the answer is on its way.
  const [table, setTable] = useState(memory?.table);
  const [evening, setEvening] = useState(memory?.evening);
  const [week, setWeek] = useState(memory?.week);
  const [attempt, setAttempt] = useState(0);
  const title = useRef<HTMLHeadingElement>(null);
  const signedIn = status === 'signed-in';

  useEffect(() => {
    const stop = new AbortController();
    void askLastTable(stop.signal).then((last) => { if (!stop.signal.aborted) setTable(last); });
    return () => stop.abort();
  }, [attempt]);
  useEffect(() => {
    if (!signedIn) return setWeek(undefined);
    const stop = new AbortController();
    void askServer('/api/hands/week', { signal: stop.signal }).then((answer) => {
      if (stop.signal.aborted) return;
      if (answer.kind === 'ok') setWeek({ hand: (answer.body as { hand: WeekHand | null }).hand, failed: false });
      // "off": this server has no such thing, which is nothing to show and nothing that went wrong.
      else setWeek((known) => ({ hand: known?.hand ?? null, failed: answer.kind !== 'off' }));
    });
    return () => stop.abort();
  }, [signedIn, attempt]);
  useEffect(() => {
    if (status === 'loading') return;
    const stop = new AbortController();
    void askNextEvening(signedIn, stop.signal).then((next) => { if (!stop.signal.aborted) setEvening(next); });
    return () => stop.abort();
  }, [signedIn, status, attempt]);
  useEffect(() => {
    remembered = { status, table, evening, week };
  }, [status, table, evening, week]);

  const rows = useMemo(
    () => todayRows({ table: table ?? null, friends, progress, guest: status === 'guest', hand: week?.hand ?? null, weekSeen: isWeekSeen(Date.now()), evening: evening ?? null, now: Date.now() }),
    [table, friends, progress, status, week, evening],
  );
  const loading = status === 'loading' || progress === undefined || table === undefined || evening === undefined || (signedIn && !week);
  const failed = status === 'unreachable' || !!week?.failed;
  // The first lines of this list arrive one after the other; remembered ones simply stand there.
  const [arriving] = useState(() => !memory);

  const follow = (goal: TodayRow['goal'], from: HTMLElement) => {
    if (goal === 'numbers') onNumbers(from);
    else if ('view' in goal) onView(goal.view);
    // Got up a moment ago: the list says what the friend is up to now.
    else if ('watch' in goal) void watchFriend(goal.watch, navigate).then((problem) => problem && onView('freunde'));
    else navigate(goal.path);
  };
  const retry = () => {
    title.current?.focus({ preventScroll: true });
    setTable(undefined);
    setEvening(undefined);
    setWeek(undefined);
    setAttempt((n) => n + 1);
    if (status === 'unreachable') void checkAccount();
  };

  return (
    <div className="lc-pane lc-today" data-qa="today">
      <h2 className="lc-pane-title" ref={title} tabIndex={-1}>Heute</h2>
      <div className="lc-today-body" aria-busy={loading}>
        {rows.length > 0 || loading ? (
          <ul className={arriving ? 'is-arriving' : undefined}>
            {rows.map(({ id, text, way, gain, goal }) => (
              <li key={id}>
                <button type="button" data-qa={`today-${id}`} {...(goal === 'numbers' ? { 'data-opens-player': '' } : {})} onClick={(e) => follow(goal, e.currentTarget)}>
                  <span className="lc-today-text">{text}</span>
                  <span className={gain ? 'lc-today-way is-gain' : 'lc-today-way'}>{way}</span>
                </button>
              </li>
            ))}
            {loading &&
              Array.from({ length: Math.max(0, LINES - rows.length) }, (_, i) => (
                <li className="lc-today-wait" key={`wait-${i}`} aria-hidden="true">
                  <span />
                  <span />
                </li>
              ))}
          </ul>
        ) : failed ? (
          <div className="lc-today-note" data-qa="today-error">
            <p role="alert">Das hat gerade nicht geladen.</p>
            <button type="button" className="lc-today-retry" data-qa="today-retry" onClick={retry}>
              Erneut versuchen
            </button>
          </div>
        ) : (
          <div className="lc-today-note" data-qa="today-empty">
            <p role="status">Heute ist noch nichts los. Setz dich an einen Tisch.</p>
          </div>
        )}
        {loading && rows.length === 0 && <span className="lc-visually-hidden" role="status">Wird geladen</span>}
      </div>
    </div>
  );
}
