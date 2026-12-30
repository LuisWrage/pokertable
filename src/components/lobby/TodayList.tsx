import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { PlannedEvening } from '../../../shared/evening/types';
import type { WeekHand } from '../../../shared/replay/sharedHand';
import { checkAccount } from '../../account/accountStore';
import type { AccountStatus } from '../../account/accountSync';
import type { AccountProgress } from '../../challenges/challengeStore';
import { askNextEvening } from '../../evening/planned';
import { DUR } from '../../config/motion';
import { prefersReducedMotion } from '../../hooks/useReducedMotion';
import type { Navigate } from '../../hooks/useRoute';
import { watchFriend } from '../../hooks/useSocialLink';
import { askLastTable } from '../../room/ownTable';
import { isWeekSeen } from '../../social/development';
import { useSocial } from '../../social/socialStore';
import { todayRows, type LastTable, type TodayRow } from '../../social/todayRows';
import { deviceStore } from '../../utils/browserStorage';
import { askServer } from '../../utils/ownServer';
import LobbyIcon, { type LobbyIconName } from './LobbyIcons';
import type { LobbyView } from './lobbyState';
import { EASING, glidePane, slide } from './trayGlide';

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

/** The picture in front of a line on a phone held upright: a task that is done wears the check instead, a line about
    people who are around has a light. */
const ICONS: Partial<Record<TodayRow['id'], LobbyIconName>> = { evening: 'play', table: 'play', task: 'goal', week: 'ranking', hand: 'play' };

function TodayMark({ icon, done }: { icon?: LobbyIconName; done?: boolean }) {
  if (!icon) return <span className="lc-today-mark is-live" aria-hidden="true" />;
  return <LobbyIcon name={icon} size={18} className={done ? 'lc-today-mark is-done' : 'lc-today-mark'} />;
}

/** As many lines as the block shows, at most. */
const LINES = 2;
/** How many lines there were last time: that much room is kept while they are asked for. */
const LINES_KEY = 'pokerclub:today-lines';

/** The last answers: coming back to the start shows them at once while they are asked again. */
let remembered: { status: AccountStatus; table: LastTable | null | undefined; evening: PlannedEvening | null | undefined; week: Week | undefined } | null = null;

/**
 * The block got taller or lower; what can be pressed below or beside it never moves, it lies under the finger. Taller:
 * the pane around it glides up to its new edge, its height is not animated. Lower: the edge is there at once and the
 * block fades in.
 */
function useTrayGlide(block: RefObject<HTMLDivElement | null>) {
  const stood = useRef({ width: 0, height: 0, pane: 0 });
  useLayoutEffect(() => {
    const box = block.current;
    const column = box?.parentElement;
    const pane = box?.closest<HTMLElement>('.lc-dock-wrap');
    if (!box || !column || !pane) return;
    const was = stood.current;
    // The width of the column, not of the block: beside its title the block is narrower than under it.
    stood.current = { width: column.offsetWidth, height: box.offsetHeight, pane: pane.offsetHeight };
    const grown = stood.current.height - was.height;
    if (!grown || was.width !== stood.current.width || prefersReducedMotion()) return;
    if (grown < 0) return void column.animate([{ opacity: 0 }, { opacity: 1 }], { duration: DUR.sheet * 1000, easing: EASING });
    // It stands on its foot, so its upper edge was where its old height ends, whatever the window did since.
    const by = glidePane(pane, pane.offsetTop + pane.offsetHeight - was.pane);
    if (!by) return;
    for (let next = column.nextElementSibling as HTMLElement | null; next; next = next.nextElementSibling as HTMLElement | null) {
      // Below the block the whole of it stands still. Beside it only what stands at its foot: title and note go with the edge.
      const still = next.offsetTop >= column.offsetTop + column.offsetHeight ? next : next.querySelector(':scope > :is(.lc-cta, .lc-paths-pair)');
      if (still) slide(still, -by);
    }
  });
}

/**
 * "Heute": a reason to sit down, a line each. On the pane the block is as tall as what it says. While it loads it keeps
 * the room it took last time, so as a rule nothing moves; where it does, the pane glides (`useTrayGlide`). On a phone
 * held upright it is the one status line of the sheet: the most urgent line with its picture, its heading only read out
 * (casualStart.css).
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
  const [expected] = useState(() => Number(deviceStore.getItem(LINES_KEY) ?? 0));
  useEffect(() => {
    if (!loading && !failed) deviceStore.setItem(LINES_KEY, String(Math.min(LINES, rows.length)));
  }, [loading, failed, rows.length]);
  const body = useRef<HTMLDivElement>(null);
  useTrayGlide(body);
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
      <div className="lc-today-body" ref={body} aria-busy={loading}>
        {rows.length > 0 || (loading && expected > 0) ? (
          <ul className={arriving ? 'is-arriving' : undefined}>
            {rows.map(({ id, text, who, way, gain, done, goal }) => (
              <li key={id}>
                <button type="button" data-qa={`today-${id}`} {...(goal === 'numbers' ? { 'data-opens-player': '' } : {})} onClick={(e) => follow(goal, e.currentTarget)}>
                  <TodayMark icon={done ? 'check' : ICONS[id]} done={done} />
                  <span className="lc-today-text">
                    {who && <span className="lc-today-who">{who}</span>}
                    {who ? text.slice(who.length) : text}
                  </span>
                  <span className={gain ? 'lc-today-way is-gain' : 'lc-today-way'}>
                    {way}
                    {!gain && <LobbyIcon name="onward" size={14} />}
                  </span>
                </button>
              </li>
            ))}
            {loading &&
              Array.from({ length: Math.max(0, expected - rows.length) }, (_, i) => (
                <li className="lc-today-wait" key={`wait-${i}`} aria-hidden="true">
                  <span />
                  <span />
                </li>
              ))}
          </ul>
        ) : loading ? (
          <div className="lc-today-note lc-today-wait" aria-hidden="true">
            <span />
          </div>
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
