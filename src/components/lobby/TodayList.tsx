import { useEffect, useMemo, useState, type CSSProperties } from 'react';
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
import Button from '../ui/Button';
import Skeleton from '../ui/Skeleton';
import type { LobbyView } from './lobbyState';

export interface TodayProps {
  status: AccountStatus;
  progress: AccountProgress | null | undefined;
  onView: (view: LobbyView) => void;
  /** The own numbers, in a window beside the row. */
  onNumbers: (from: HTMLElement) => void;
  navigate: Navigate;
}

/** So long (ms) the list waits for the friends, whose line may be blocked while everything else answers. */
const FRIENDS_PATIENCE_MS = 1500;
/** The sentence of an empty list is as high as so many of its lines. */
const EMPTY_LINES = 1.2;
/** So many lines the list had when it was last seen: whoever comes back waits in front of as many. */
let linesLastTime = 2;

/**
 * "Heute": a reason to sit down, a line and a button each. How many lines there is room for is up to the stylesheet.
 * The list keeps that room from the start and shows its lines when all of them are known, so nothing moves.
 */
export default function TodayList({ status, progress, onView, onNumbers, navigate }: TodayProps) {
  const { friends, ready } = useSocial();
  /** What has been asked and answered so far. */
  const [known, setKnown] = useState({ table: false, evening: false, hand: false });
  const [patient, setPatient] = useState(true);
  const [table, setTable] = useState<LastTable | null>(null);
  const [evening, setEvening] = useState<PlannedEvening | null>(null);
  const [hand, setHand] = useState<WeekHand | null>(null);
  const signedIn = status === 'signed-in';
  useEffect(() => {
    const stop = new AbortController();
    void askLastTable(stop.signal).then((last) => {
      if (stop.signal.aborted) return;
      setTable(last);
      setKnown((k) => ({ ...k, table: true }));
    });
    return () => stop.abort();
  }, []);
  useEffect(() => {
    if (!signedIn) return setHand(null);
    const stop = new AbortController();
    void askServer('/api/hands/week', { signal: stop.signal }).then((answer) => {
      if (stop.signal.aborted) return;
      if (answer.kind === 'ok') setHand((answer.body as { hand: WeekHand | null }).hand);
      setKnown((k) => ({ ...k, hand: true }));
    });
    return () => stop.abort();
  }, [signedIn]);
  useEffect(() => {
    if (status === 'loading') return;
    const stop = new AbortController();
    void askNextEvening(signedIn, stop.signal).then((next) => {
      if (stop.signal.aborted) return;
      setEvening(next);
      setKnown((k) => ({ ...k, evening: true }));
    });
    return () => stop.abort();
  }, [signedIn, status]);
  useEffect(() => {
    if (!signedIn) return;
    const timer = setTimeout(() => setPatient(false), FRIENDS_PATIENCE_MS);
    return () => clearTimeout(timer);
  }, [signedIn]);
  const waiting = status === 'loading' || progress === undefined || !known.table || !known.evening || (signedIn && (!known.hand || (!ready && patient)));
  const rows = useMemo(
    () => todayRows({ table, friends, progress, guest: status === 'guest', hand, weekSeen: isWeekSeen(Date.now()), evening, now: Date.now() }),
    [table, friends, progress, status, hand, evening],
  );
  const [expected] = useState(linesLastTime);
  const lines = waiting ? expected : rows.length || EMPTY_LINES;
  useEffect(() => {
    if (!waiting) linesLastTime = lines;
  }, [waiting, lines]);
  const follow = (goal: TodayRow['goal'], from: HTMLElement) => {
    if (goal === 'numbers') onNumbers(from);
    else if ('view' in goal) onView(goal.view);
    // Got up a moment ago: the list says what the friend is up to now.
    else if ('watch' in goal) void watchFriend(goal.watch, navigate).then((problem) => problem && onView('freunde'));
    else navigate(goal.path);
  };
  return (
    <div className="lc-today" data-qa="today" aria-busy={waiting} style={{ '--rows': lines } as CSSProperties}>
      <h2 className="ui-heading">Heute</h2>
      <div className="lc-today-page" key={waiting ? 'waiting' : 'known'}>
        {waiting ? (
          <ul>
            {['68%', '52%', '60%'].slice(0, Math.floor(expected)).map((w) => (
              <li className="lc-today-row" key={w}>
                <span className="lc-today-text"><Skeleton w={w} /></span>
                <Skeleton shape="key" w="96px" h="var(--key-s)" />
              </li>
            ))}
          </ul>
        ) : rows.length ? (
          <ul>
            {rows.map(({ id, text, way, gain, goal }) => {
              const act = gain ? 'Ansehen' : way;
              return (
                <li className="lc-today-row" key={id}>
                  <span className="lc-today-text">
                    {text}
                    {gain && <span className="lc-today-gain num">{way}</span>}
                  </span>
                  <Button
                    size="s"
                    kind={id === 'watch' || id === 'friends' ? 'friend' : 'side'}
                    data-qa={`today-${id}`}
                    aria-label={`${act}: ${text}`}
                    {...(goal === 'numbers' ? { 'data-opens-player': '' } : {})}
                    onClick={(e) => follow(goal, e.currentTarget)}
                  >
                    {act}
                  </Button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="ui-text is-soft">Noch nichts los. Hier stehen dein letzter Tisch, Freunde, die gerade spielen, und dein nächster Pokerabend.</p>
        )}
      </div>
    </div>
  );
}
