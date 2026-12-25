import type { PublicTableState } from '../../shared/types/protocol';

interface StandingRow {
  playerId: string;
  name: string;
  /** Null: still plays for it. */
  place: number | null;
  stack: number;
}

/** Everybody of a tournament: who still plays, the most chips first, then who is out. Null before the first hand. */
export function standingOf({ tournament, ledger }: Pick<PublicTableState, 'tournament' | 'ledger'>): StandingRow[] | null {
  if (!tournament) return null;
  const stackOf = new Map(ledger.map((l) => [l.playerId, l.currentStack]));
  const placed = new Set(tournament.places.map((p) => p.playerId));
  const playing = ledger.filter((l) => !placed.has(l.playerId) && l.currentStack > 0).sort((a, b) => b.currentStack - a.currentStack);
  return [
    ...playing.map((l) => ({ playerId: l.playerId, name: l.name, place: null, stack: l.currentStack })),
    ...tournament.places.map(({ playerId, name, place }) => ({ playerId, name, place, stack: place === 1 ? stackOf.get(playerId) ?? 0 : 0 })),
  ];
}

export const winnerOf = ({ tournament }: Pick<PublicTableState, 'tournament'>): string | null =>
  (tournament?.over && tournament.places.find((p) => p.place === 1)?.name) || null;
