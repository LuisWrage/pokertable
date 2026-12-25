/**
 * Makes the hands of the day (shared/daily/daily-spots.json): a year of situations whose right answer follows from the
 * odds. Every chance is worked out, not estimated; close calls and gifts are left out. The same seed gives the same file.
 *
 *   npx esbuild scripts/build-daily-hands.ts --bundle --platform=node --format=esm --outfile=/tmp/daily.mjs && node /tmp/daily.mjs
 */
import { writeFileSync } from 'node:fs';
import { priceOf, type DailyKind, type StoredSpot } from '../shared/daily/dailySpot';
import { chanceAgainst, chancePreflop } from '../shared/daily/chance';
import type { RangeId } from '../shared/daily/ranges';
import { detectDraws } from '../shared/engine/botBrain';
import { createShuffledDeck, evaluateHand } from '../shared/engine/pokerEngine';
import type { CardCode } from '../shared/types/protocol';
import { randomFrom } from '../shared/utils/seededRandom';

const DAYS = 364;
const KINDS: DailyKind[] = ['draw', 'shove', 'catch', 'value'];
const random = randomFrom(20261225);
const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)];
const deck = createShuffledDeck().sort();
const deal = (n: number): CardCode[] => {
  const cards: CardCode[] = [];
  while (cards.length < n) {
    const c = pick(deck);
    if (!cards.includes(c)) cards.push(c);
  }
  return cards;
};
const plain = (board: readonly CardCode[]) => new Set(board.map((c) => c[0])).size === board.length && !'SHDC'.split('').some((s) => board.filter((c) => c[1] === s).length > 2)
  && (board.length < 5 || evaluateHand([...board]).category === 0);
const between = (gap: number, low: number, high: number) => Math.abs(gap) >= low && Math.abs(gap) <= high;

const make: Record<DailyKind, () => StoredSpot | null> = {
  draw() {
    const [a, b, ...board] = deal(2 + pick([3, 4]));
    if (!plain(board)) return null;
    const d = detectDraws([a, b], board);
    if (evaluateHand([a, b, ...board]).category > 1 || !(d.flushDraw || d.openEnded || d.gutshot)) return null;
    const spot = { kind: 'draw' as const, hole: [a, b], board, size: pick([0.5, 0.75, 1, 1.5]), range: pick<RangeId>(['topPair', 'twoPair']) };
    const { need } = priceOf(spot);
    if (board.length === 3 && !between(chanceAgainst(spot.hole, board, spot.range, 41) - need, 4, 19)) return null;
    const have = chanceAgainst(spot.hole, board, spot.range);
    return between(have - need, 5, 18) ? { ...spot, have } : null;
  },
  shove() {
    const hole = deal(2);
    const spot = { kind: 'shove' as const, hole, board: [], size: pick([8, 10, 12, 15]), range: pick<RangeId>(['pairOrAce', 'broadway', 'strong', 'premium']) };
    const rough = chancePreflop(hole, spot.range, 1500, random);
    if (!between(rough - priceOf(spot).need, 4, 17)) return null;
    const have = chancePreflop(hole, spot.range, 60_000, random);
    return between(have - priceOf(spot).need, 5, 16) ? { ...spot, have } : null;
  },
  catch() {
    const [a, b, ...board] = deal(7);
    if (!plain(board) || a[0] === b[0] || evaluateHand([a, b, ...board]).category !== 1) return null;
    const paired = board.find((c) => c[0] === a[0] || c[0] === b[0])!;
    if (board.filter((c) => '23456789TJQKA'.indexOf(c[0]) > '23456789TJQKA'.indexOf(paired[0])).length > 1) return null;
    const spot = { kind: 'catch' as const, hole: [a, b], board, size: pick([0.33, 0.5, 0.75, 1, 1.5]) };
    const have = pick([10, 20, 30, 40, 50]);
    return between(have - priceOf(spot).need, 5, 18) ? { ...spot, have } : null;
  },
  value() {
    const [a, b, ...board] = deal(7);
    if (!plain(board) || ![1, 2].includes(evaluateHand([a, b, ...board]).category)) return null;
    const spot = { kind: 'value' as const, hole: [a, b], board, size: 0.6, range: 'anyPair' as const };
    const have = chanceAgainst(spot.hole, board, spot.range);
    return between(have - 50, 9, 32) ? { ...spot, have } : null;
  },
};

const right = (s: StoredSpot) => s.have > priceOf(s).need;
const spots: StoredSpot[] = [];
const yes: Record<string, number> = {};
for (let day = 0; day < DAYS; day++) {
  const kind = KINDS[day % KINDS.length];
  // Both answers come up equally often, so nobody can guess by habit.
  const wanted = (yes[kind] ?? 0) * 2 <= day / KINDS.length;
  let spot = make[kind]();
  while (!spot || right(spot) !== wanted) spot = make[kind]();
  if (wanted) yes[kind] = (yes[kind] ?? 0) + 1;
  spots.push({ ...spot, have: Math.round(spot.have) });
}
writeFileSync('shared/daily/daily-spots.json', `[\n${spots.map((s) => `  ${JSON.stringify(s)}`).join(',\n')}\n]\n`);
console.log(`${spots.length} hands, the second answer is right in`, yes);
