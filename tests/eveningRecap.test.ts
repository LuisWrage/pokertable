import { describe, expect, it } from 'vitest';
import { recapOf } from '../src/evening/recap';
import type { Evening, LedgerEntry } from '../shared/types/protocol';

const row = (name: string, netProfit: number): LedgerEntry => ({ playerId: name, name, totalBuyIn: 1000, rebuyCount: 0, currentStack: 1000 + netProfit, netProfit });
const FRIDAY = Date.UTC(2026, 11, 18, 19);
const evening = (more: Partial<Evening> = {}): Evening => ({ hands: 84, startedAt: FRIDAY, endedAt: FRIDAY + 130 * 60_000, best: null, bluff: null, ...more });

describe('the look back at an evening', () => {
  it('says when, how long, how many hands and who took it', () => {
    const recap = recapOf({ evening: evening(), ledger: [row('Aiko', -1130), row('Mara', 1240), row('Luis', -110)] }, true)!;
    expect(recap.when).toBe('Freitag, 2 Stunden 10 Minuten, 84 Hände');
    expect(recap.title).toBe('Mara nimmt den Abend mit');
    expect(recap.rows.map((r) => [r.place, r.name])).toEqual([[1, 'Mara'], [2, 'Luis'], [3, 'Aiko']]);
  });

  it('shares a place between equal results and never calls a running round finished', () => {
    const ledger = [row('Mara', 50), row('Luis', 50), row('Aiko', -100)];
    expect(recapOf({ evening: evening(), ledger }, true)).toMatchObject({ title: 'Mara und Luis teilen sich den Abend', rows: [{ place: 1 }, { place: 1 }, { place: 3 }] });
    expect(recapOf({ evening: evening(), ledger }, false)!.title).toBe('Mara und Luis liegen vorn');
    expect(recapOf({ evening: evening(), ledger: [row('Mara', 0), row('Luis', 0)] }, true)!.title).toBe('Ein ausgeglichener Abend');
  });

  it('tells the best hand and the boldest bluff in a sentence', () => {
    const recap = recapOf({ evening: evening({ best: { name: 'Luis', chips: 1200, hand: 'Flush', cards: [] }, bluff: { name: 'Jonas', chips: 340, cards: ['7C', '2D'] } }), ledger: [] }, true)!;
    expect(recap.best!.sentence).toBe('Luis gewinnt 1.200 mit einem Flush');
    expect(recap.bluff!.sentence).toBe('Mutigster Bluff: Jonas holt damit 340');
  });

  it('is not there after a hand or two, nor at a table without an evening', () => {
    expect(recapOf({ evening: evening({ hands: 2 }), ledger: [] }, true)).toBeNull();
    expect(recapOf({ ledger: [] }, true)).toBeNull();
  });
});
