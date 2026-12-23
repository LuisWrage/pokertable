import { describe, expect, it } from 'vitest';
import { BRAKE_EASE, BRAKE_MS, SET_OFF_MS, STEP_MS, stepsBeforeBrake } from '../src/room/tableRide';

describe('ride to the next table', () => {
  it('brakes at once when the table answers while the camera sets off', () => {
    expect(stepsBeforeBrake(0)).toBe(0);
    expect(stepsBeforeBrake(SET_OFF_MS - 100)).toBe(0);
  });

  it('brakes only between two tables and never in the past', () => {
    for (let answer = 0; answer < 4000; answer += 37) {
      const brake = SET_OFF_MS + stepsBeforeBrake(answer) * STEP_MS;
      expect(brake).toBeGreaterThan(answer);
      expect(brake - answer).toBeLessThanOrEqual(Math.max(SET_OFF_MS, STEP_MS + 40));
    }
  });

  it('takes over full speed without a jolt', () => {
    const [x1, y1] = BRAKE_EASE.match(/[\d.]+/g)!.map(Number) as [number, number];
    expect(y1 / x1 / BRAKE_MS).toBeCloseTo(1 / STEP_MS, 4);
  });
});
