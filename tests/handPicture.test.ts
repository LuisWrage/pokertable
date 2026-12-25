import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { expect, it } from 'vitest';
import type { HandReplay } from '../shared/replay/handReplay';
import { handPicture } from '../worker/handPicture';

const load = async (name: string) => new Response(readFileSync(`public/assets/preview/${name}.bin`)).body!;
const replay = (board: string, own?: string): HandReplay => ({
  v: 1, at: 1, maxSeats: 6, sb: 5, bb: 10, dealer: 0, sbSeat: 0, bbSeat: 1, actions: [], wins: [], board: board.split(' ').filter(Boolean) as HandReplay['board'],
  seats: [{ seat: 0, name: 'Pia', stack: 100, ...(own ? { cards: own.split(' ') as HandReplay['board'] } : {}) }, { seat: 1, name: 'Spieler 2', stack: 100 }],
});

it.each([
  ['board and own cards', replay('QS 5S 8D 9H 3S', 'AS KS'), 7],
  ['nothing anybody saw', replay(''), 2],
])('the picture of a hand with %s can be opened and is small enough for a chat', async (_, hand, cards) => {
  const bytes = await handPicture(hand, load);
  if (process.env.PICTURE_DIR) await sharp(bytes).toFile(`${process.env.PICTURE_DIR}/hand-${cards}.png`);
  const { data, info } = await sharp(bytes).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  expect([info.width, info.height]).toEqual([1200, 630]);
  expect(bytes.length).toBeLessThan(400_000);
  // The middle of the picture is bright paper only where a card lies.
  const bright = data.reduce((n, v, i) => n + Number(i % 3 === 0 && v > 200), 0);
  if (cards === 7) expect(bright).toBeGreaterThan(100_000);
  else expect(bright).toBeLessThan(100_000);
});
