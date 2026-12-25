/** What there is to do today, for the first view of the lobby. Only things that exist: an empty day is an empty list. */
import type { ChallengeProgress } from '../../shared/challenges/seasonProgress';
import { TASK_RP, taskById, tasksAt } from '../../shared/challenges/tasks';
import { DOORS_MS, type PlannedEvening } from '../../shared/evening/types';
import type { WeekHand } from '../../shared/replay/sharedHand';
import type { Friend } from '../../shared/social/types';
import type { TwoWeeks } from '../../shared/social/weeks';
import { whenText } from '../evening/words';
import { DAILY_PATH, eveningPath } from '../hooks/useRoute';
import { developmentOf } from './development';
import { listNames, sortFriends } from './socialWords';

export interface TodayRow {
  id: 'evening' | 'table' | 'friends' | 'daily' | 'task' | 'hand' | 'week';
  text: string;
  /** What a tap does or brings. */
  way: string;
  /** RP to win, or already won. */
  gain?: true;
  goal: { view: 'challenges' | 'freunde' } | { path: string } | 'numbers';
}

export interface LastTable {
  code: string;
  blinds: string;
  seatsTaken: number;
}

const MAX_NAMES = 2;

export function todayRows({ table, friends, progress, guest, hand, dailyDone, weekSeen, evening, now }: {
  table: LastTable | null;
  friends: readonly Friend[];
  /** Null: nothing to show. A guest sees the challenge that would count with an account. */
  progress: (Pick<ChallengeProgress, 'day'> & { weeks?: TwoWeeks | null }) | null | undefined;
  guest: boolean;
  hand: WeekHand | null;
  /** The hand of the day is answered: then it is no reason to come any more. */
  dailyDone: boolean;
  /** The sentence about the last week was read: it comes again with the next one. */
  weekSeen: boolean;
  /** The next evening this player comes to. */
  evening: PlannedEvening | null;
  now: number;
}): TodayRow[] {
  const rows: TodayRow[] = [];
  if (evening) {
    const open = now >= evening.startMs - DOORS_MS;
    rows.push({ id: 'evening', text: open ? 'Dein Pokerabend beginnt' : `Pokerabend: ${whenText(evening.startMs, now)}`, way: open ? 'Zum Tisch' : 'Ansehen', goal: { path: open ? `/room/${evening.code}` : eveningPath(evening.id) } });
  }
  if (table) {
    const { seatsTaken: n, blinds, code } = table;
    rows.push({ id: 'table', text: n ? `Dein letzter Tisch läuft noch, ${n} ${n === 1 ? 'ist' : 'sind'} da` : `Dein letzter Tisch, ${blinds}`, way: 'Hingehen', goal: { path: `/room/${code}` } });
  }
  const free = sortFriends(friends).filter((f) => f.presence === 'online' && !f.busy).map((f) => f.name);
  if (free.length) {
    const more = free.length - MAX_NAMES;
    const names = more > 1 ? `${free.slice(0, MAX_NAMES).join(', ')} und ${more} weitere` : listNames(free);
    rows.push({ id: 'friends', text: `${names} ${free.length === 1 ? 'ist' : 'sind'} online`, way: 'Einladen', goal: { view: 'freunde' } });
  }
  if (!weekSeen && progress?.weeks && developmentOf(progress.weeks)) rows.push({ id: 'week', text: 'So hat sich dein Spiel verändert', way: 'Ansehen', goal: 'numbers' });
  if (!dailyDone) rows.push({ id: 'daily', text: 'Hand des Tages: Was machst du?', way: 'Entscheiden', goal: { path: DAILY_PATH } });
  const task = progress ? taskById(progress.day.id) : guest ? tasksAt(now).day : null;
  if (task) {
    const done = !!progress && progress.day.count >= task.goal;
    rows.push({ id: 'task', text: done ? 'Challenge von heute geschafft' : task.text, way: `+${TASK_RP[task.kind]} RP`, gain: true, goal: { view: 'challenges' } });
  }
  if (hand) rows.push({ id: 'hand', text: `Hand der Woche: ${hand.sentence}`, way: 'Ansehen', goal: { path: `/hand/${hand.id}` } });
  return rows;
}
