import { describe, expect, it } from 'vitest';
import { fits, isPlaying, nextLesson, type LessonId, type Scene } from '../src/croupier/lessons';
import type { PublicTableState } from '../shared/types/protocol';
import { handOver, handState, seatAt } from './support/handState';

const scene = (state: PublicTableState, seen: LessonId[] = [], finished = false): Scene => ({ state, me: state.seats[0]!, seen: new Set(seen), finished });
/** What he says at this moment, one thing after the other. */
const said = (state: PublicTableState, before: LessonId[] = [], finished = false) => {
  const seen = [...before];
  for (let id = nextLesson(scene(state, seen, finished)); id; id = nextLesson(scene(state, seen, finished))) seen.push(id);
  return seen.slice(before.length);
};
const waiting = (over = {}) => handState({ activeSeatIndex: 3, currentHighBet: 10, ...over });

describe('what Floppy explains, and when', () => {
  it('greets, then explains blind and own cards while others play, and the buttons on the own turn', () => {
    expect(said(waiting())).toEqual(['hello', 'blind', 'cards']);
    expect(said(handState(), ['hello', 'blind', 'cards'])).toEqual(['fold', 'call', 'raise']);
  });

  it('explains Check instead of Call when nothing has to be paid', () => {
    const free = handState({ street: 'flop', board: ['KH', '7C', '4D'], currentHighBet: 0, seats: [0, 1, 2, 3].map((i) => seatAt(i)) });
    expect(said(free, ['hello', 'blind', 'cards', 'fold', 'raise'])).toEqual(['check']);
  });

  it('puts the own turn first when a clock runs, and leaves out nothing without one', () => {
    expect(said(handState({ turnDeadlineTs: 99 }))[1]).toBe('fold');
    expect(said(handState())).toEqual(['hello', 'blind', 'cards', 'fold', 'call', 'raise']);
  });

  it('waits with everything until he has greeted, and greets only somebody who holds cards', () => {
    expect(nextLesson(scene(handOver(3, 'Pair')))).toBeNull();
    const folded = waiting({ seats: [seatAt(0, { status: 'folded', holeCards: null, hasCards: false }), seatAt(1), seatAt(2), seatAt(3)] });
    expect(nextLesson(scene(folded))).toBeNull();
    expect(nextLesson({ ...scene(waiting()), me: null })).toBeNull();
  });

  it('explains the winning hand and then says that he stays', () => {
    expect(said(handOver(0, 'Three of a Kind'), ['hello'])).toEqual(['win', 'here']);
  });

  it('explains a pot without a showdown on its own; the winning hand is still to come', () => {
    expect(said(handOver(3), ['hello'])).toEqual(['alone']);
    expect(said(handOver(3, 'Pair'), ['hello', 'alone'])).toEqual(['win', 'here']);
  });

  it('"Ich bin immer hier" never interrupts a turn, but may be said at any time when it is asked for', () => {
    const all: LessonId[] = ['hello', 'blind', 'cards', 'fold', 'call', 'raise', 'win'];
    expect(nextLesson(scene(handState(), all))).toBeNull();
    expect(fits('here', scene(handState()))).toBe(true);
  });

  it('says goodbye when the intro round has done its work, and nothing else', () => {
    expect(said(handOver(0, 'Pair'), [], true)).toEqual(['farewell']);
  });

  it('a hand is over once the log knows it, also when the street stays where it was', () => {
    expect(isPlaying(handState())).toBe(true);
    expect(isPlaying(handOver(3))).toBe(false);
    expect(isPlaying(handOver(3, 'Pair'))).toBe(false);
    expect(isPlaying(handOver(3, undefined, { handId: 'h2' }))).toBe(true);
  });
});
