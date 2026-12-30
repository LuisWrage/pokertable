/**
 * What "Tisch erstellen" can set, as pure data: the choices, their defaults and the short summary of the options that
 * stay folded. The form (`TableSetupForm.tsx`) only draws it.
 */
import presets from '../../config/lobby-presets.json';
import { LEVELS, TOURNAMENT_STACK, type LevelMinutes } from '../../../shared/tournament/rules';
import { tableSkinOrDefault, type TableSkinId } from '../../../shared/cosmetics/loadout';

export interface StakePreset {
  id: string;
  smallBlind: number;
  bigBlind: number;
}

export interface TableSetup {
  stake: StakePreset;
  seats: number;
  /** Start stack in big blinds: it follows the blinds. */
  stackBB: number;
  timer: number;
  password: string;
  isPublic: boolean;
  /** Public table: the dealer chooses two or three cards before every hand. */
  threeCards: boolean;
  /** Private table: shorter pauses between the hands. */
  fast: boolean;
  /** Private table: after an all-in everybody in the hand may agree to a second board. */
  runTwice: boolean;
  /** Private table: a tournament whose blinds rise every so many minutes. Null: people come, go and buy in as they like. */
  tournament: LevelMinutes | null;
  /** Private table for another day, as the value of an input for date and time. Empty: now. */
  start: string;
  /** Chosen for this table only. Absent: the one worn in the Atelier. */
  tableSkin?: TableSkinId;
}

export const STAKES: readonly StakePreset[] = presets.stakePresets;
export const SEAT_OPTIONS: readonly number[] = presets.seatOptions;
export const TIMER_OPTIONS: readonly number[] = presets.timerOptionsSec;
/** Steps of the start stack: fine where home games play, coarse at the ends (10 to 1.000 big blinds). */
export const STACK_STEPS_BB: readonly number[] = [10, 20, 30, 50, 75, 100, 150, 200, 300, 500, 1000];
export const MAX_PASSWORD = 64;

export const DEFAULT_SETUP: TableSetup = {
  stake: STAKES[0],
  seats: 6,
  stackBB: 100,
  timer: 25,
  password: '',
  isPublic: false,
  threeCards: false,
  fast: false,
  runTwice: true,
  tournament: null,
  start: '',
};

/** Minutes of a level, null at every table that is no tournament. */
export const tournamentOf = (setup: TableSetup): LevelMinutes | null => (setup.isPublic ? null : setup.tournament);

const TOURNAMENT_STAKE: StakePreset = { id: 'tournament', smallBlind: LEVELS[0][0], bigBlind: LEVELS[0][1] };

/** Blinds and chips the first hand is played with: a tournament has its own. */
export function startOf(setup: TableSetup): { stake: StakePreset; stackBB: number } {
  if (!tournamentOf(setup)) return setup;
  return { stake: TOURNAMENT_STAKE, stackBB: TOURNAMENT_STACK / TOURNAMENT_STAKE.bigBlind };
}

/** When a planned evening begins, null: the table is for now. */
export const plannedStart = (setup: TableSetup): number | null => (!setup.isPublic && setup.start ? new Date(setup.start).getTime() : null);

export const blindsLabel = (stake: StakePreset) => `${stake.smallBlind}/${stake.bigBlind}`;

/** Next start stack up (`1`) or down (`-1`); null at the end of the ladder. */
export function stepStack(stackBB: number, direction: 1 | -1): number | null {
  const steps = direction === 1 ? STACK_STEPS_BB : [...STACK_STEPS_BB].reverse();
  return steps.find((s) => (s - stackBB) * direction > 0) ?? null;
}

/** The password that really goes to the server: a public table has none, whatever was typed before. */
export function activePassword(setup: TableSetup): string {
  return setup.isPublic ? '' : setup.password.trim();
}

/** A rule of public tables only, whatever was switched on before. */
export const hasThreeCards = (setup: TableSetup): boolean => setup.isPublic && setup.threeCards;

/** Strangers are not kept waiting for it, and a tournament pays places, not halves. */
export const asksTwice = (setup: TableSetup): boolean => !setup.isPublic && !setup.tournament && setup.runTwice;

/** Friends agree on the pace; strangers at a public table keep the pause they know. */
export const isFast = (setup: TableSetup): boolean => !setup.isPublic && setup.fast;

/** The table everybody will play on, at a private table as well as a public one. */
export const tableSkinFor = (setup: TableSetup, equipped: TableSkinId | undefined): TableSkinId =>
  tableSkinOrDefault(setup.tableSkin ?? equipped);

/** What the folded options are set to, so nobody has to open them to know. */
export function foldedSummary(setup: TableSetup): string {
  const time = `${setup.timer} s`;
  if (setup.isPublic) return `${time} Bedenkzeit`;
  return `${time}${setup.fast ? ', kurze Pausen' : ' Bedenkzeit'}, ${activePassword(setup) ? 'mit' : 'ohne'} Passwort`;
}
