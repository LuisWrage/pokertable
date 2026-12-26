import { useEffect, useMemo, useState } from 'react';
import type { PlannedEvening } from '../../../shared/evening/types';
import type { WeekHand } from '../../../shared/replay/sharedHand';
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

/** "Heute": a reason to sit down, a line each. How many lines there is room for is up to the stylesheet. */
export default function TodayList({ status, progress, onView, onNumbers, navigate }: TodayProps) {
  const { friends } = useSocial();
  const [table, setTable] = useState<LastTable | null>(null);
  const [evening, setEvening] = useState<PlannedEvening | null>(null);
  const [hand, setHand] = useState<WeekHand | null>(null);
  const signedIn = status === 'signed-in';
  useEffect(() => {
    const stop = new AbortController();
    void askLastTable(stop.signal).then((last) => { if (!stop.signal.aborted) setTable(last); });
    return () => stop.abort();
  }, []);
  useEffect(() => {
    if (!signedIn) return setHand(null);
    const stop = new AbortController();
    void askServer('/api/hands/week', { signal: stop.signal }).then((answer) => {
      if (!stop.signal.aborted && answer.kind === 'ok') setHand((answer.body as { hand: WeekHand | null }).hand);
    });
    return () => stop.abort();
  }, [signedIn]);
  useEffect(() => {
    if (status === 'loading') return;
    const stop = new AbortController();
    void askNextEvening(signedIn, stop.signal).then((next) => { if (!stop.signal.aborted) setEvening(next); });
    return () => stop.abort();
  }, [signedIn, status]);
  const rows = useMemo(
    () => todayRows({ table, friends, progress, guest: status === 'guest', hand, weekSeen: isWeekSeen(Date.now()), evening, now: Date.now() }),
    [table, friends, progress, status, hand, evening],
  );
  const follow = (goal: TodayRow['goal'], from: HTMLElement) => {
    if (goal === 'numbers') onNumbers(from);
    else if ('view' in goal) onView(goal.view);
    // Got up a moment ago: the list says what the friend is up to now.
    else if ('watch' in goal) void watchFriend(goal.watch, navigate).then((problem) => problem && onView('freunde'));
    else navigate(goal.path);
  };
  if (!rows.length) return null;
  return (
    <div className="lc-pane lc-today" data-qa="today">
      <h2 className="lc-pane-title">Heute</h2>
      <ul>
        {rows.map(({ id, text, way, gain, goal }) => (
          <li key={id}>
            <button type="button" data-qa={`today-${id}`} {...(goal === 'numbers' ? { 'data-opens-player': '' } : {})} onClick={(e) => follow(goal, e.currentTarget)}>
              <span className="lc-today-text">{text}</span>
              <span className={gain ? 'lc-today-way is-gain' : 'lc-today-way'}>{way}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
