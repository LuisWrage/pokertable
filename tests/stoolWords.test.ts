import { describe, expect, it } from 'vitest';
import { WORDS_SHARE, stoolWords } from '../src/components/mobile/stoolWords';

describe('words on the stools of the upright table', () => {
  it('keep their share of the stool while it is large enough', () => {
    for (const d of [57, 64, 95]) expect(stoolWords(d)).toMatchObject({ lines: null, lift: 1 });
  });

  it('stop at 12px on a smaller stool and leave lines out instead', () => {
    for (const d of [54, 48, 41, 34]) expect(d * WORDS_SHARE * stoolWords(d).lift).toBeCloseTo(12);
    expect([54, 48, 41, 34].map((d) => stoolWords(d).lines)).toEqual([3, 2, 2, 1]);
  });

  it('cut a name before it reaches the rim', () => {
    for (const d of [57, 54, 41]) {
      const { room, roomOfTwo, roomBetween } = stoolWords(d);
      expect(roomOfTwo).toBeLessThanOrEqual(room);
      expect(room).toBeLessThan(roomBetween);
      expect(roomBetween).toBeLessThan(d * 0.835);
    }
  });
});
