/** What there is to do today, for the first view of the lobby. Only things that exist: an empty day is an empty list. */
import type { ChallengeProgress } from '../../shared/challenges/seasonProgress';
import { TASK_RP, taskById, tasksAt } from '../../shared/challenges/tasks';
import { DOORS_MS, type PlannedEvening } from '../../shared/evening/types';
import type { WeekHand } from '../../shared/replay/sharedHand';
import type { Friend } from '../../shared/social/types';
import type { TwoWeeks } from '../../shared/social/weeks';
import { whenText } from '../evening/words';
import { eveningPath } from '../hooks/useRoute';
import { developmentOf } from './development';
import { listNames, sortFriends } from './socialWords';

export interface TodayRow {
  id: 'evening' | 'table' | 'watch' | 'friends' | 'task' | 'hand' | 'week';
  text: string;
  /** Who it is about: the first words of `text`. */
  who?: string;
  /** What a tap does or brings. */
  way: string;
  /** RP to win, or already won. */
  gain?: true;
  /** Already reached today. */
  done?: true;
  goal: { view: 'challenges' | 'freunde' } | { path: string } | { watch: string } | 'numbers';
}

export interface LastTable {
  code: string;
  blinds: string;
  seatsTaken: number;
}

const MAX_NAMES = 2;

function lastRow({ seatsTaken: n, blinds, code }: LastTable): TodayRow {
  return { id: 'table', text: n ? `Dein letzter Tisch läuft noch, ${n} ${n === 1 ? 'ist' : 'sind'} da` : `Dein letzter Tisch, ${blinds}`, way: 'Hingehen', goal: { path: `/room/${code}` } };
}

/** "Ada, Ben und 2 weitere". */
function someNames(friends: readonly Friend[]): string {
  const names = friends.map((f) => f.name);
  const more = names.length - MAX_NAMES;
  return more > 1 ? `${names.slice(0, MAX_NAMES).join(', ')} und ${more} weitere` : listNames(names);
}

export function todayRows({ table, friends, progress, guest, hand, weekSeen, evening, now }: {
  table: LastTable | null;
  friends: readonly Friend[];
  /** Null: nothing to show. A guest sees the challenge that would count with an account. */
  progress: (Pick<ChallengeProgress, 'day'> & { weeks?: TwoWeeks | null }) | null | undefined;
  guest: boolean;
  hand: WeekHand | null;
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
  const last = table && lastRow(table);
  // A round that goes on without you comes first, an empty table can wait.
  if (last && table.seatsTaken) rows.push(last);
  const playing = sortFriends(friends).filter((f) => f.plays);
  if (playing.length) {
    const goal: TodayRow['goal'] = playing.length === 1 ? { watch: playing[0].id } : { view: 'freunde' };
    const who = someNames(playing);
    rows.push({ id: 'watch', who, text: `${who} ${playing.length === 1 ? 'spielt' : 'spielen'} gerade`, way: 'Zuschauen', goal });
  }
  if (last && !table.seatsTaken) rows.push(last);
  const free = sortFriends(friends).filter((f) => f.presence === 'online' && !f.busy);
  if (free.length) {
    const who = someNames(free);
    rows.push({ id: 'friends', who, text: `${who} ${free.length === 1 ? 'ist' : 'sind'} online`, way: 'Einladen', goal: { view: 'freunde' } });
  }
  if (!weekSeen && progress?.weeks && developmentOf(progress.weeks)) rows.push({ id: 'week', text: 'So hat sich dein Spiel verändert', way: 'Ansehen', goal: 'numbers' });
  const task = progress ? taskById(progress.day.id) : guest ? tasksAt(now).day : null;
  if (task) {
    const done = !!progress && progress.day.count >= task.goal;
    rows.push({ id: 'task', text: done ? 'Tages-Challenge geschafft' : task.text, way: `+${TASK_RP[task.kind]} RP`, gain: true, done: done || undefined, goal: { view: 'challenges' } });
  }
  if (hand) rows.push({ id: 'hand', text: `Hand der Woche: ${hand.sentence}`, way: 'Ansehen', goal: { path: `/hand/${hand.id}` } });
  return rows;
}
