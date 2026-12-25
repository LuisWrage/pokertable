import { describe, expect, it } from 'vitest';
import { developmentOf } from '../src/social/development';

const week = (over: object = {}) => ({ hands: 200, won: 40, played: 60, showdowns: 25, showdownsWon: 11, folds: 20, goodFolds: 12, ...over });

describe('how the own game changed', () => {
  it('names the two biggest changes in one sentence', () => {
    expect(developmentOf({ before: week(), last: week({ played: 38, showdownsWon: 17 }) })).toBe('Du steigst seltener ein und gewinnst mehr Showdowns.');
    expect(developmentOf({ before: week(), last: week({ played: 85 }) })).toBe('Du steigst öfter ein.');
  });

  it('takes nothing for a change that may as well be luck', () => {
    expect(developmentOf({ before: week(), last: week({ played: 63, showdownsWon: 12, won: 42 }) })).toBe('Du spielst genauso wie in der Woche davor.');
  });

  it('leaves out what happened too rarely, and says nothing about a week with few hands', () => {
    expect(developmentOf({ before: week({ showdowns: 4, showdownsWon: 0 }), last: week({ showdowns: 5, showdownsWon: 5 }) })).toBe('Du spielst genauso wie in der Woche davor.');
    expect(developmentOf({ before: week({ hands: 12, played: 2 }), last: week() })).toBeNull();
  });
});
