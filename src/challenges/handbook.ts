import type { CardCode } from '../types/protocol';

/**
 * Handbuch and milestones: what a player can collect over a season and what it is worth.
 * Pure data and arithmetic, shared by the server that counts and the lobby that shows it.
 *
 * RP follow the rarity with a square root: a hand that comes 100 times less often is worth 10 times as much
 * (`stageRp`). In proportion, one royal flush would lift anybody past the highest league.
 */
export type LineId =
  | 'pair' | 'twoPair' | 'trips' | 'straight' | 'flush' | 'fullHouse' | 'quads' | 'straightFlush' | 'royalFlush'
  | 'bluff' | 'knockout' | 'streak' | 'stamina';

export interface Line {
  id: LineId;
  name: string;
  /** Milestones: what has to happen. */
  task?: string;
  /** Hands: one win with it comes about once in so many dealt hands (measured with the bots at a Basalt table). */
  oneIn?: number;
  /** Wins each stage needs. Every stage counts from 0 again. */
  stages: readonly number[];
  rp: readonly number[];
  /** The hand laid out: the cards that make it come first, `made` of them. */
  cards?: readonly CardCode[];
  made?: number;
}

export const HANDBOOK: readonly Line[] = [
  { id: 'pair', name: 'Paar', oneIn: 17, stages: [1, 5, 10, 30, 50], rp: [1, 2, 3, 5, 7], cards: ['AS', 'AD', '9C', '6H', '3S'], made: 2 },
  { id: 'twoPair', name: 'Zwei Paare', oneIn: 26, stages: [1, 5, 10, 30, 50], rp: [1, 3, 4, 7, 9], cards: ['KH', 'KC', '8S', '8D', '4H'], made: 4 },
  { id: 'trips', name: 'Drilling', oneIn: 77, stages: [1, 3, 5, 10], rp: [2, 4, 5, 7], cards: ['QS', 'QD', 'QC', '7H', '2S'], made: 3 },
  { id: 'straight', name: 'Straße', oneIn: 97, stages: [1, 3, 5, 10], rp: [2, 4, 5, 8], cards: ['9H', '8C', '7S', '6D', '5H'], made: 5 },
  { id: 'flush', name: 'Flush', oneIn: 137, stages: [1, 3, 5, 10], rp: [3, 5, 6, 9], cards: ['AD', 'JD', '9D', '6D', '3D'], made: 5 },
  { id: 'fullHouse', name: 'Full House', oneIn: 159, stages: [1, 3, 5, 10], rp: [3, 5, 7, 10], cards: ['JS', 'JH', 'JC', '4D', '4S'], made: 5 },
  { id: 'quads', name: 'Vierling', oneIn: 2100, stages: [1, 2], rp: [11, 16], cards: ['TS', 'TH', 'TD', 'TC', 'KS'], made: 4 },
  { id: 'straightFlush', name: 'Straight Flush', oneIn: 12_500, stages: [1], rp: [27], cards: ['8C', '7C', '6C', '5C', '4C'], made: 5 },
  { id: 'royalFlush', name: 'Royal Flush', oneIn: 60_000, stages: [1], rp: [60], cards: ['AS', 'KS', 'QS', 'JS', 'TS'], made: 5 },
];

export const MILESTONES: readonly Line[] = [
  { id: 'bluff', name: 'Bluff', task: 'Gewinne am River ohne ein Paar und zeig deine Karten', stages: [1, 3], rp: [6, 11] },
  { id: 'knockout', name: 'Rauswurf', task: 'Nimm einem Gegner die letzten Chips ab', stages: [1, 3, 5, 10], rp: [2, 4, 5, 8] },
  { id: 'streak', name: 'Drei in Folge', task: 'Gewinne drei Hände hintereinander', stages: [1, 3, 5, 10], rp: [3, 5, 6, 8] },
  { id: 'stamina', name: 'Ausdauer', task: 'Spiele 18 Hände an einem Tisch', stages: [1, 5, 10, 30, 50], rp: [1, 2, 3, 6, 7] },
];

export interface LineStanding {
  /** Stages already full. */
  full: number;
  /** Count and goal of the stage that is running. A finished line stands at its last goal. */
  count: number;
  goal: number;
  /** RP the running stage pays, 0 when the line is finished. */
  nextRp: number;
  /** RP of the full stages. */
  earnedRp: number;
  done: boolean;
}

/** Where a line stands after `wins` wins in this season. */
export function standingOf(line: Line, wins: number): LineStanding {
  let rest = Math.max(0, Math.floor(wins));
  let full = 0;
  while (full < line.stages.length && rest >= line.stages[full]!) rest -= line.stages[full++]!;
  const done = full === line.stages.length;
  const goal = line.stages[done ? full - 1 : full]!;
  return {
    full,
    count: done ? goal : rest,
    goal,
    nextRp: done ? 0 : line.rp[full]!,
    earnedRp: line.rp.slice(0, full).reduce((a, b) => a + b, 0),
    done,
  };
}

/** What a stage of `wins` wins is worth when one win comes once in `oneIn` dealt hands. One pair is the measure. */
export function stageRp(oneIn: number, wins: number): number {
  return Math.round(Math.sqrt((oneIn * wins) / HANDBOOK[0]!.oneIn!));
}

/** RP of all full stages and RP there are, over several lines. */
export function rpOf(lines: readonly Line[], wins: Partial<Record<LineId, number>>): { earned: number; total: number } {
  return {
    earned: lines.reduce((sum, l) => sum + standingOf(l, wins[l.id] ?? 0).earnedRp, 0),
    total: lines.reduce((sum, l) => sum + l.rp.reduce((a, b) => a + b, 0), 0),
  };
}
