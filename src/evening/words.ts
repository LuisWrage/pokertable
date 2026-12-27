/** When a planned evening is and who comes, in German and in the time of this device. */
import type { PlannedEvening } from '../../shared/evening/types';
import { listNames } from '../social/socialWords';

const DAY_MS = 24 * 60 * 60 * 1000;
const clock = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });
const long = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
const midnight = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);

/** "Heute, 20:00 Uhr", "Morgen, 20:00 Uhr", "Freitag, 1. Januar, 20:00 Uhr". */
export function whenText(startMs: number, now: number): string {
  // Rounded: the night the clocks change is an hour longer or shorter.
  const days = Math.round((midnight(startMs) - midnight(now)) / DAY_MS);
  return `${days === 0 ? 'Heute' : days === 1 ? 'Morgen' : long.format(startMs)}, ${clock.format(startMs)} Uhr`;
}

/** Everybody stands at their stool as well: the sentence stays one line. */
const MAX_NAMES = 2;

export function comingText({ coming, seats }: Pick<PlannedEvening, 'coming' | 'seats'>, you: string | null): string {
  const others = coming.filter((n) => n !== you);
  const names = [...(you ? ['Du'] : []), ...others];
  if (names.length === 0) return 'Noch hat niemand zugesagt.';
  if (you && names.length === 1) return 'Bisher bist nur du dabei.';
  const more = names.length - MAX_NAMES;
  const list = more > 1 ? `${names.slice(0, MAX_NAMES).join(', ')} und ${more}\u00a0weitere` : listNames(names);
  const line = `${list} ${names.length === 1 ? 'ist' : 'sind'} dabei.`;
  return names.length > seats ? `${line} Der Tisch hat ${seats} Plätze.` : line;
}

/** Value of an input for date and time, on the clock of this device. */
export function toLocalInput(ms: number): string {
  const d = new Date(ms);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** Tomorrow at eight in the evening. */
export function usualStart(now: number): number {
  const d = new Date(now + DAY_MS);
  return d.setHours(20, 0, 0, 0);
}
