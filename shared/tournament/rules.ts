/** A short tournament: everybody starts with the same chips, the blinds rise by the clock, the last one with chips wins. */

/** Small and big blind of every level. The last one stays. */
export const LEVELS: ReadonlyArray<readonly [number, number]> = [
  [10, 20], [15, 30], [25, 50], [50, 100], [75, 150], [100, 200], [150, 300], [200, 400], [300, 600], [400, 800], [600, 1200], [1000, 2000],
];
export const TOURNAMENT_STACK = 1500;
/** Minutes a level lasts, as the creator may choose them. */
export const LEVEL_MINUTES = [3, 5] as const;
export type LevelMinutes = (typeof LEVEL_MINUTES)[number];
/** Six people play for about half an hour. */
export const PRESET_LEVEL_MINUTES: LevelMinutes = 5;

export const isLevelMinutes = (n: unknown): n is LevelMinutes => LEVEL_MINUTES.some((m) => m === n);

/** Part of the table state from the first hand on. */
export interface TournamentState {
  /** Counted from 0. */
  level: number;
  /** When the next level begins. Null: the table pauses, this is the last level, or it is over. */
  nextLevelAt: number | null;
  /** How many began. */
  field: number;
  /** Who is out, the first one to leave last. The winner stands at the top once it is over. */
  places: Array<{ playerId: string; name: string; place: number }>;
  over: boolean;
}
