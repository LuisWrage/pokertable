import { describe, expect, it } from 'vitest';
import type { LessonId } from '../src/croupier/lessons';
import { ASK, lessonWords, topicWords, type Topic, type Words } from '../src/croupier/lessonWords';
import type { PublicTableState } from '../shared/types/protocol';
import { handOver, handState, seatAt } from './support/handState';

const fmt = (n: number) => n.toLocaleString('de-DE');
const says = (id: LessonId, state: PublicTableState, ranked = false) => lessonWords(id, state, state.seats[0]!, fmt, ranked);
const explains = (topic: Topic, state: PublicTableState) => topicWords(topic, state, state.seats[0]!, fmt);
const seats = (...over: Parameters<typeof seatAt>[1][]) => [0, 1, 2, 3].map((i) => seatAt(i, over[i]));

describe('what Floppy says fits the table', () => {
  it('names who raised and what it costs', () => {
    expect(says('call', handState()).text).toBe('Aiko hat auf 25 erhöht. Gehst du mit, zahlst du 25.');
    expect(says('call', handState({ seats: seats({ currentBet: 10 }, {}, {}, { currentBet: 25, lastActionLabel: 'Raise 25' }) })).text).toContain('noch 15');
    expect(says('call', handState({ currentHighBet: 10, seats: seats({}, { currentBet: 5 }, { currentBet: 10 }) })).text).toBe('Der Big Blind liegt bei 10. Gehst du mit, zahlst du 10.');
    expect(says('call', handState({ street: 'flop', board: ['KH', '7C', '4D'], seats: seats({}, {}, {}, { currentBet: 25, lastActionLabel: 'Bet 25' }) })).text).toContain('Aiko hat 25 gesetzt.');
  });

  it('says it when a call takes everything', () => {
    expect(says('call', handState({ seats: seats({ stack: 20 }, {}, {}, { currentBet: 25 }) }))).toMatchObject({ title: 'All-In', text: expect.stringContaining('das sind 20') });
  });

  it('warns about a fold that costs nothing to avoid', () => {
    expect(says('fold', handState()).text).toContain('raus');
    expect(says('fold', handState({ street: 'flop', board: ['KH', '7C', '4D'], currentHighBet: 0, seats: seats() })).text).toContain('kostenlos checken');
  });

  it('knows who pays the big blind, and the own hand', () => {
    expect(says('blind', handState()).text).toContain('Diesmal zahlt ihn Jonas.');
    expect(says('blind', handState({ bbSeatIndex: 0 })).text).toContain('Diesmal zahlst du ihn.');
    expect(says('cards', handState()).text).toContain('Paar Siebenen');
    expect(says('cards', handState({ street: 'flop', board: ['KH', '7C', '4D'] })).text).toContain('Drilling Siebenen');
  });

  it('explains why the pot goes where it goes', () => {
    expect(says('win', handOver(0, 'Three of a Kind'))).toEqual({ title: 'Drilling', text: 'Drei gleiche Karten. Das ist die beste Hand, der Pot gehört dir.' });
    expect(says('win', handOver(3, 'Flush')).text).toContain('der Pot geht an Aiko');
    expect(says('alone', handOver(0)).title).toBe('Der Pot gehört dir');
    expect(says('alone', handOver(3)).title).toBe('Der Pot geht an Aiko');
  });

  it('tells ranked newcomers that these hands do not count', () => {
    expect(says('hello', handState(), true).text).toContain('zählen noch nicht');
    expect(says('hello', handState()).text).not.toContain('Ranking Points');
  });

  it('answers every tap in short sentences without dashes or arrows', () => {
    const states = [handState(), handState({ street: 'flop', board: ['KH', '7C', '4D'], currentHighBet: 0, seats: seats() }), handOver(3, 'Flush'), handOver(0)];
    const topics: Topic[] = [
      ...(['fold', 'check', 'call', 'raise', 'amount', 'checkfold', 'autocheck', 'cards', 'hand', 'board', 'pot', 'dealer', 'blinds'] as const).map((is) => ({ is })),
      ...[0, 2, 3].flatMap((seat) => (['bet', 'seat', 'backs'] as const).map((is) => ({ is, seat }))),
    ];
    const lessons: LessonId[] = ['hello', 'blind', 'cards', 'fold', 'call', 'check', 'raise', 'alone', 'win', 'here', 'farewell', 'late'];
    const all: Words[] = [ASK, ...states.flatMap((s) => [...topics.map((t) => explains(t, s)), ...lessons.map((l) => says(l, s))])];
    for (const { title, text } of all) {
      expect(title).toMatch(/^[A-ZÄÖÜ]/);
      expect(text, title).toMatch(/[.]$/);
      expect(title + text).not.toMatch(/[–—→]|undefined|null|NaN| - /);
      expect(title.length, title).toBeLessThanOrEqual(28);
      expect(text.length, text).toBeLessThanOrEqual(112);
    }
  });

  it('an empty seat brings back the question', () => {
    expect(explains({ is: 'seat', seat: 5 }, handState())).toBe(ASK);
  });
});
