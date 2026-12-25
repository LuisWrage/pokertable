/** A planned poker evening: a private table that is open already, a time, and who comes. */
export const EVENING_ID = /^[2-9A-Z]{12}$/;
/** The table keeps its rules for 30 days without a visit. */
export const PLAN_AHEAD_MS = 28 * 24 * 60 * 60 * 1000;
export const MAX_GUESTS = 40;
/** From here on the way to the table is open, and the reminder goes out. */
export const DOORS_MS = 15 * 60 * 1000;
/** So long after the start an evening is still the one of today. */
export const EVENING_LASTS_MS = 6 * 60 * 60 * 1000;

export interface PlannedEvening {
  id: string;
  /** Code of the table. */
  code: string;
  startMs: number;
  host: string;
  seats: number;
  sb: number;
  bb: number;
  /** Chips everybody starts with. */
  stack: number;
  /** Names, in the order they answered; the host comes first. */
  coming: string[];
  notComing: string[];
  cancelled: boolean;
  /** This visitor planned it. */
  mine: boolean;
  /** Their own answer, null: none yet. */
  answer: boolean | null;
}
