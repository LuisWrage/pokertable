import { describe, expect, it } from 'vitest';
import type { LedgerEntry } from '../shared/types/protocol';
import type { TournamentState } from '../shared/tournament/rules';
import { recapOf } from '../src/evening/recap';
import { standingOf } from '../src/tournament/standing';

const row = (name: string, currentStack: number): LedgerEntry =>
  ({ playerId: name, name, currentStack, totalBuyIn: 1500, rebuyCount: 0, netProfit: currentStack - 1500 });
const place = (name: string, at: number) => ({ playerId: name, name, place: at });
const tournament = (over: boolean, places: TournamentState['places']): TournamentState => ({ level: 2, nextLevelAt: null, field: 3, places, over });
const evening = { startedAt: 0, endedAt: 60_000, hands: 1, best: null, bluff: null };

describe('the standing of a tournament', () => {
  it('puts whoever still plays first, by chips, then who is out', () => {
    const state = { tournament: tournament(false, [place('Mara', 3)]), ledger: [row('Mara', 0), row('Aiko', 1000), row('Luis', 3500)] };
    expect(standingOf(state)!.map((r) => [r.name, r.place])).toEqual([['Luis', null], ['Aiko', null], ['Mara', 3]]);
  });

  it('is told by places, even after a single hand', () => {
    const state = { evening, tournament: tournament(true, [place('Aiko', 1), place('Luis', 2), place('Mara', 3)]), ledger: [row('Aiko', 4500), row('Luis', 0), row('Mara', 0)] };
    expect(recapOf(state, true)).toMatchObject({ title: 'Aiko gewinnt das Turnier', rows: [{ place: 1, net: null }, { place: 2 }, { place: 3 }] });
  });

  it('leaves a round without a tournament alone', () => {
    expect(standingOf({ ledger: [row('Luis', 1500)] })).toBeNull();
  });
});
