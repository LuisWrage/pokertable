import { describe, expect, it } from 'vitest';
import { calloutDelay, pickCallout } from '../src/components/table/SeatActionCallout';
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

  it('WIN beats an action of the same hand', () => {
    const w = ev('win', 0.4);
    const late = ev('check');
    expect(pickCallout([w, late])?.kind).toBe('win');
    expect(pickCallout([ev('fold'), w])?.id).toBe(w.id);
  });

  it('covers every action family', () => {
    for (const k of ['check', 'call', 'bet', 'raise', 'allin', 'fold'] as const) expect(pickCallout([ev(k)])?.kind).toBe(k);
  });

  it('WIN pops with the stool glow, actions with their chip motion', () => {
    expect(calloutDelay(ev('raise', 0.2))).toBe(0.2);
    expect(calloutDelay(ev('win', 0.5))).toBeGreaterThan(0.5);
  });
});
