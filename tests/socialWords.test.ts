import { NO_RIVALRY } from '../shared/social/rivalry';
import { describe, expect, it } from 'vitest';
import { EMPTY_CAREER } from '../shared/social/career';
import type { Friend, PartyInvite, SocialNote } from '../shared/social/types';
import { companionsOf, figuresOf, rivalryOf, handName, inviteText, listNames, noteText, problemText, shareText, sortFriends, stateWord } from '../src/social/socialWords';

const friend = (name: string, presence: Friend['presence'], busy = false, plays: Friend['plays'] = null): Friend => ({ id: name, name, rp: 0, league: null, presence, plays, busy, inParty: false });
const invite = (more: Partial<PartyInvite>): PartyInvite => ({ id: 'p', from: 'Mina', names: ['Mina'], table: null, duel: false, ...more });

describe('numbers of a player', () => {
  it('gives a share in percent, however little there is to count', () => {
    expect(shareText(0, 0)).toBe('Noch keine');
    expect(shareText(3, 7)).toBe('43 %');
    expect(shareText(7, 7)).toBe('100 %');
    expect(shareText(5, 10)).toBe('50 %');
    expect(shareText(197, 1284)).toBe('15 %');
  });

  it('shows every line for a player and none that pretends for a new one', () => {
    const lines = figuresOf({ ...EMPTY_CAREER, hands: 1284, won: 197, played: 342, showdowns: 118, showdownsWon: 63, folds: 171, goodFolds: 119, potBb: 214 });
    expect(lines.map((l) => [l.label, l.value])).toEqual([
      ['Hände gespielt', '1.284'], ['Hände gewonnen', '15 %'], ['Eingestiegen', '27 %'],
      ['Showdown gewonnen', '53 %'], ['Gute Folds', '70 %'], ['Größter Pot', '214 BB'],
    ]);
    expect(figuresOf({ ...EMPTY_CAREER, hands: 4 }).map((l) => l.value)).toEqual(['4', '0 %', '0 %', 'Noch keine', 'Noch keine', 'Noch keiner']);
  });

  it('names the best hand as the table does', () => {
    expect(handName(['KH', 'KD', 'KS', '9C', '9D'])).toBe('Full House');
    expect(handName(['5H', '6D', '7S', '8C', '9D'])).toBe('Straße');
  });
});

describe('how it stands between two friends', () => {
  it('is told from your side, and only once there is something to tell', () => {
    expect(rivalryOf(NO_RIVALRY)).toEqual([]);
    expect(rivalryOf({ hands: 1214, won: 3, lost: 1, potBb: 84, potMine: false }).map((f) => f.value)).toEqual(['1.214', '75 %', '84 BB gegen dich']);
    expect(rivalryOf({ ...NO_RIVALRY, hands: 3 }).at(-1)!.value).toBe('Noch keiner');
  });
});

describe('friends', () => {
  it('have one word for what they are up to', () => {
    const words = [friend('A', 'online'), friend('A', 'online', true), friend('A', 'table', true), friend('A', 'table', false, 'open'), friend('A', 'table', false, 'ranked'), friend('A', 'offline')];
    expect(words.map(stateWord)).toEqual(['Online', 'Hat gerade keine Zeit', 'Spielt gerade', 'Spielt gerade', 'Spielt Competitive', 'Offline']);
  });

  it('stand in the order in which one can play with them', () => {
    const order = sortFriends([friend('Zoe', 'offline'), friend('Ana', 'table'), friend('Ben', 'online', true), friend('Mia', 'online'), friend('Ali', 'online')]);
    expect(order.map((f) => f.name)).toEqual(['Ali', 'Mia', 'Ben', 'Ana', 'Zoe']);
  });

  it('are listed like in a sentence', () => {
    expect(listNames([])).toBe('');
    expect(listNames(['Mina'])).toBe('Mina');
    expect(listNames(['Mina', 'Jo'])).toBe('Mina und Jo');
    expect(listNames(['Mina', 'Jo', 'Li'])).toBe('Mina, Jo und Li');
  });

  it('come along once they said yes', () => {
    const member = (name: string, more = {}) => ({ id: name, name, you: false, leader: false, asked: false, ...more });
    expect(companionsOf(null)).toEqual([]);
    expect(companionsOf({ leads: true, table: null, duel: false, members: [member('Ich', { you: true }), member('Mina'), member('Jo', { asked: true })] })).toEqual(['Mina']);
  });
});

describe('invitations', () => {
  it('say who asks and what for', () => {
    expect(inviteText(invite({}))).toBe('Mina lädt dich ein.');
    expect(inviteText(invite({ names: ['Mina', 'Kenji'] }))).toBe('Mina lädt dich ein, Kenji ist auch dabei.');
    expect(inviteText(invite({ names: ['Mina', 'Kenji', 'Jo'], table: 'CLUB-ABCDE' }))).toBe('Mina lädt dich ein, Kenji und Jo sind auch dabei.');
    expect(inviteText(invite({ table: 'CLUB-ABCDE' }))).toBe('Mina lädt dich an den Tisch ein.');
    expect(inviteText(invite({ duel: true }))).toBe('Mina fordert dich heraus, eins gegen eins.');
  });

  it('and everything around them never use a dash as punctuation', () => {
    const kinds: SocialNote['kind'][] = ['friend-yes', 'friend-no', 'party-yes', 'party-no', 'party-left', 'party-table'];
    const codes = ['AWAY', 'BUSY', 'FULL', 'REFUSED', 'NOBODY', 'GONE', 'RATE_LIMITED', 'UNREACHABLE'];
    for (const text of [...kinds.map((kind) => noteText({ kind, name: 'Mina' })), ...codes.map((c) => problemText(c, 'Mina'))]) {
      expect(text).toMatch(/\S/);
      expect(text).not.toMatch(/ [-–—] /);
    }
  });
});
