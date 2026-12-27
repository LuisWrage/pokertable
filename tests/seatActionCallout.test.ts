import { describe, expect, it } from 'vitest';
import { calloutDelay, calloutText, pickCallout } from '../src/components/table/SeatActionCallout';
import type { SeatActionEvent, SeatActionKind } from '../src/hooks/useSeatActionEvents';

let id = 1;
const ev = (kind: SeatActionKind, delay = 0): SeatActionEvent => ({ id: id++, kind, seatIndex: 2, playerId: 'p', amount: 0, stackBefore: 100, delay });

describe('seat callouts', () => {
  it('shows nothing for blinds, chip sweeps or an empty seat', () => {
    expect(pickCallout([])).toBeNull();
    expect(pickCallout([ev('blind'), ev('collect')])).toBeNull();
  });

  it('shows the newest finished action (one callout per seat)', () => {
    const a = ev('call');
    const b = ev('raise');
    expect(pickCallout([a, b])?.id).toBe(b.id);
    expect(pickCallout([b, ev('blind')])?.kind).toBe('raise');
  });

  it('a win beats an action of the same hand', () => {
    const w = ev('win', 0.4);
    const late = ev('check');
    expect(pickCallout([w, late])?.kind).toBe('win');
    expect(pickCallout([ev('fold'), w])?.id).toBe(w.id);
  });

  it('covers every action family', () => {
    for (const k of ['check', 'call', 'bet', 'raise', 'allin', 'fold'] as const) expect(pickCallout([ev(k)])?.kind).toBe(k);
  });

  it('a win comes with the pot, actions with their chip motion', () => {
    expect(calloutDelay(ev('raise', 0.2))).toBe(0.2);
    expect(calloutDelay(ev('win', 0.5))).toBeGreaterThan(0.5);
  });

  it('says the word and the price: what a call adds, what a raise makes the bet', () => {
    const fmt = (n: number) => `${n}`;
    const paid = (kind: SeatActionKind, amount: number) => ({ ...ev(kind), amount });
    expect(calloutText(ev('check'), 0, fmt)).toBe('Check');
    // The stool says it.
    expect(calloutText(ev('fold'), 20, fmt)).toBeNull();
    expect(calloutText(paid('call', 50), 70, fmt)).toBe('Call 50');
    expect(calloutText(paid('raise', 100), 120, fmt)).toBe('Raise 120');
    // The bets are already swept into the pot: what was added is all there is to say.
    expect(calloutText(paid('bet', 40), 0, fmt)).toBe('Bet 40');
    expect(calloutText(paid('allin', 900), 900, fmt)).toBe('All-In');
  });

  it('leaves the place of a win to its amount and speaks only where there is none', () => {
    const fmt = (n: number) => `${n}`;
    expect(calloutText({ ...ev('win'), amount: 400, net: 340 }, 0, fmt)).toBeNull();
    expect(calloutText({ ...ev('win'), amount: 400, net: 0 }, 0, fmt)).toBe('Gewinnt');
    expect(calloutText({ ...ev('win'), amount: 400 }, 0, fmt)).toBe('Gewinnt');
  });
});
