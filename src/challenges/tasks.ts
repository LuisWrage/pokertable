import type { CardCode } from '../types/protocol';

/** Challenges of the day and of the week. The same ones for everybody; the server picks them and counts. */
export type TaskKind = 'day' | 'effort' | 'skill' | 'dare';

export interface Task {
  id: string;
  kind: TaskKind;
  text: string;
  goal: number;
  /** Cards that picture it. None: two cards face down. */
  cards?: readonly CardCode[];
}

export const TASK_RP: Readonly<Record<TaskKind, number>> = { day: 2, effort: 3, skill: 4, dare: 5 };

export const TASKS: readonly Task[] = [
  { id: 'win-three', kind: 'day', text: 'Gewinne drei Hände', goal: 3 },
  { id: 'pot-20', kind: 'day', text: 'Gewinne einen Pot ab 20 Big Blinds', goal: 1 },
  { id: 'showdown', kind: 'day', text: 'Gewinne einen Showdown', goal: 1 },
  { id: 'small-cards', kind: 'day', text: 'Gewinne mit zwei Karten unter 10', goal: 1, cards: ['8H', '5S'] },
  { id: 'suited', kind: 'day', text: 'Gewinne mit zwei Karten derselben Farbe', goal: 1, cards: ['KH', '9H'] },
  { id: 'ace', kind: 'day', text: 'Gewinne mit einem Ass auf der Hand', goal: 1, cards: ['9C', 'AH'] },
  { id: 'two-in-a-row', kind: 'day', text: 'Gewinne zwei Hände in Folge', goal: 1 },
  { id: 'pocket-pair', kind: 'day', text: 'Gewinne mit einem Pocket Pair', goal: 1, cards: ['8D', '8S'] },
  { id: 'hands-100', kind: 'effort', text: 'Spiele 100 Hände', goal: 100 },
  { id: 'days-4', kind: 'effort', text: 'Spiele an vier Tagen', goal: 4 },
  { id: 'straight-or-flush', kind: 'skill', text: 'Gewinne mit Straße oder Flush', goal: 1, cards: ['JD', 'TD'] },
  { id: 'trips-three', kind: 'skill', text: 'Gewinne dreimal mit Drilling oder besser', goal: 3, cards: ['QS', 'QD'] },
  { id: 'pot-100', kind: 'skill', text: 'Gewinne einen Pot ab 100 Big Blinds', goal: 1 },
  { id: 'seven-two', kind: 'dare', text: 'Gewinne mit 7-2', goal: 1, cards: ['7S', '2D'] },
  { id: 'shown-bluff', kind: 'dare', text: 'Zeig einen gelungenen Bluff', goal: 1 },
];

export const taskById = (id: string): Task | null => TASKS.find((t) => t.id === id) ?? null;
