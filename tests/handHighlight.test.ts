import { describe, expect, it } from 'vitest';
import type { CardCode } from '../shared/types/protocol';
import { getHeroHandHighlight } from '../shared/utils/handHighlight';
import { germanHandText } from '../src/components/hud/handReadoutText';

const hl = (hole: CardCode[], board: CardCode[]) => getHeroHandHighlight(hole, board);

describe('getHeroHandHighlight — empty and preflop', () => {
  it('returns null without hole cards', () => {
    expect(hl([], [])).toBeNull();
    expect(hl([], ['AS', 'KS', 'QS'])).toBeNull();
  });

  it('preflop pocket pair is a Pair of both hole cards', () => {
    expect(hl(['KD', 'KS'], [])).toEqual({ label: 'Pair', detail: 'Kings', highlightedCards: ['KS', 'KD'] });
  });

  it('preflop unpaired hand is High Card with both hole cards, top card featured', () => {
    expect(hl(['7C', 'AH'], [])).toEqual({ label: 'High Card', detail: 'Ace-high', highlightedCards: ['AH', '7C'], featuredCard: 'AH' });
  });

  it('single hole card still yields a high card', () => {
    expect(hl(['9D'], [])).toEqual({ label: 'High Card', detail: 'Nine-high', highlightedCards: ['9D'], featuredCard: '9D' });
  });
});

describe('getHeroHandHighlight — every category', () => {
  it('High Card on the flop highlights all five cards, the highest one featured', () => {
    const r = hl(['AH', '9C'], ['2D', '5S', 'JC']);
    expect(r).toEqual({ label: 'High Card', detail: 'Ace-high', highlightedCards: ['AH', 'JC', '9C', '5S', '2D'], featuredCard: 'AH' });
  });

  it('Pair excludes kickers', () => {
    const r = hl(['KH', 'QC'], ['KD', '7S', '2C', '9H', '4D']);
    expect(r).toEqual({ label: 'Pair', detail: 'Kings', highlightedCards: ['KH', 'KD'] });
  });

  it('Two Pair uses four cards', () => {
    const r = hl(['AH', 'TC'], ['AD', 'TS', '3C']);
    expect(r).toEqual({ label: 'Two Pair', detail: 'Aces & Tens', highlightedCards: ['AH', 'AD', 'TS', 'TC'] });
  });

  it('Two Pair with three pairs available takes the top two', () => {
    const r = hl(['9H', '4C'], ['9S', '4D', 'QH', 'QC', '2S']);
    expect(r?.label).toBe('Two Pair');
    expect(r?.detail).toBe('Queens & Nines');
    expect(r?.highlightedCards).toEqual(['QH', 'QC', '9S', '9H']);
  });

  it('Three of a Kind uses three cards', () => {
    const r = hl(['7H', '7C'], ['7D', 'KS', '2C']);
    expect(r).toEqual({ label: 'Three of a Kind', detail: 'Sevens', highlightedCards: ['7H', '7D', '7C'] });
  });

  it('Straight uses five cards, top first', () => {
    const r = hl(['8H', '9C'], ['TD', 'JS', 'QC', '2H', '2D']);
    expect(r).toEqual({ label: 'Straight', detail: 'Queen-high', highlightedCards: ['QC', 'JS', 'TD', '9C', '8H'] });
  });

  it('Straight picks the highest run out of six connected ranks', () => {
    const r = hl(['4H', '5C'], ['6D', '7S', '8C', '9H']);
    expect(r?.detail).toBe('Nine-high');
    expect(r?.highlightedCards).toEqual(['9H', '8C', '7S', '6D', '5C']);
  });

  it('Wheel A-2-3-4-5 is a Five-high straight with the ace last', () => {
    const r = hl(['AS', '2H'], ['3D', '4C', '5S', 'KD', '9C']);
    expect(r).toEqual({ label: 'Straight', detail: 'Five-high', highlightedCards: ['5S', '4C', '3D', '2H', 'AS'] });
  });

  it('Straight with a paired rank highlights exactly one card per rank', () => {
    const r = hl(['9H', '9C'], ['TD', 'JS', 'QC', 'KH']);
    expect(r?.label).toBe('Straight');
    expect(r?.highlightedCards).toEqual(['KH', 'QC', 'JS', 'TD', '9H']);
  });

  it('Flush uses five suited cards', () => {
    const r = hl(['AH', '3H'], ['9H', 'JH', '5H', 'KC', 'KD']);
    expect(r).toEqual({ label: 'Flush', detail: 'Ace-high', highlightedCards: ['AH', 'JH', '9H', '5H', '3H'] });
  });

  it('Flush with six suited cards takes the top five', () => {
    const r = hl(['KS', '2S'], ['9S', '7S', '4S', 'JS', 'AD']);
    expect(r?.label).toBe('Flush');
    expect(r?.detail).toBe('King-high');
    expect(r?.highlightedCards).toEqual(['KS', 'JS', '9S', '7S', '4S']);
    expect(r?.highlightedCards).not.toContain('2S');
  });

  it('Flush beats a straight on the same board', () => {
    const r = hl(['6H', '2H'], ['7H', '8C', '9H', 'TH', 'KD']);
    expect(r?.label).toBe('Flush');
    expect(r?.highlightedCards).toEqual(['TH', '9H', '7H', '6H', '2H']);
  });

  it('Full House lists trips then pair', () => {
    const r = hl(['KH', '4C'], ['KD', 'KS', '4D', '9C']);
    expect(r).toEqual({
      label: 'Full House',
      detail: 'Kings full of Fours',
      highlightedCards: ['KS', 'KH', 'KD', '4D', '4C'],
    });
  });

  it('Full House from two sets of trips uses the higher trips and two of the lower', () => {
    const r = hl(['8H', '3C'], ['8D', '8S', '3D', '3H', 'AC']);
    expect(r?.label).toBe('Full House');
    expect(r?.detail).toBe('Eights full of Threes');
    expect(r?.highlightedCards).toEqual(['8S', '8H', '8D', '3H', '3D']);
  });

  it('Full House prefers the higher pair when trips plus two pairs', () => {
    const r = hl(['5H', '5C'], ['5D', 'QS', 'QH', '2C', '2D']);
    expect(r?.detail).toBe('Fives full of Queens');
    expect(r?.highlightedCards).toEqual(['5H', '5D', '5C', 'QS', 'QH']);
  });

  it('Four of a Kind uses four cards and no kicker', () => {
    const r = hl(['9H', '9C'], ['9D', '9S', 'AH']);
    expect(r).toEqual({ label: 'Four of a Kind', detail: 'Nines', highlightedCards: ['9S', '9H', '9D', '9C'] });
  });

  it('Straight Flush outranks the trips it contains', () => {
    const r = hl(['5D', '6D'], ['7D', '8D', '9D', '9S', '9H']);
    expect(r).toEqual({ label: 'Straight Flush', detail: 'Nine-high', highlightedCards: ['9D', '8D', '7D', '6D', '5D'] });
  });

  it('Steel wheel is a Five-high straight flush', () => {
    const r = hl(['AC', '2C'], ['3C', '4C', '5C', 'KD']);
    expect(r).toEqual({ label: 'Straight Flush', detail: 'Five-high', highlightedCards: ['5C', '4C', '3C', '2C', 'AC'] });
  });

  it('Royal Flush has no detail and all five cards', () => {
    const r = hl(['AS', 'KS'], ['QS', 'JS', 'TS', '2D', '3C']);
    expect(r).toEqual({ label: 'Royal Flush', highlightedCards: ['AS', 'KS', 'QS', 'JS', 'TS'] });
    expect(r).not.toHaveProperty('detail');
  });
});

describe('getHeroHandHighlight — board-only hands and determinism', () => {
  it('board pair the hero does not hold is highlighted from the board only', () => {
    const r = hl(['2C', '7D'], ['JH', 'JS', '9C', '4D', 'KH']);
    expect(r?.label).toBe('Pair');
    expect(r?.highlightedCards).toEqual(['JS', 'JH']);
    expect(r?.highlightedCards).not.toContain('2C');
    expect(r?.highlightedCards).not.toContain('7D');
  });

  it('board straight plays without hero cards', () => {
    const r = hl(['2C', '2D'], ['9H', 'TS', 'JD', 'QC', 'KH']);
    expect(r?.label).toBe('Straight');
    expect(r?.highlightedCards).toEqual(['KH', 'QC', 'JD', 'TS', '9H']);
  });

  it('royal flush on the board plays for everyone', () => {
    const r = hl(['2C', '3D'], ['AH', 'KH', 'QH', 'JH', 'TH']);
    expect(r?.label).toBe('Royal Flush');
    expect(r?.highlightedCards).not.toContain('2C');
  });

  it('is independent of input order and ignores duplicates', () => {
    const a = hl(['TC', 'AH'], ['TS', 'AD', '3C']);
    const b = hl(['AH', 'TC'], ['3C', 'AD', 'TS', 'AD']);
    expect(a).toEqual(b);
  });

  it('highlighted cards always come from hole cards or board', () => {
    const hole: CardCode[] = ['QH', '8S'];
    const board: CardCode[] = ['QD', '8D', 'QC', '2S', '7H'];
    const r = hl(hole, board);
    expect(r?.label).toBe('Full House');
    for (const c of r?.highlightedCards ?? []) expect([...hole, ...board]).toContain(c);
  });
});

describe('germanHandText — HUD display text', () => {
  it('maps labels and plural details to German', () => {
    expect(germanHandText(hl(['KD', 'KS'], [])!)).toEqual({ label: 'Paar', detail: 'Könige' });
    expect(germanHandText(hl(['AH', 'TC'], ['AD', 'TS', '3C'])!)).toEqual({ label: 'Zwei Paare', detail: 'Asse & Zehnen' });
    expect(germanHandText(hl(['7C', 'AH'], [])!)).toEqual({ label: 'Höchste Karte', detail: 'Ass hoch' });
  });

  it('maps straights, full houses and royal flush', () => {
    expect(germanHandText(hl(['AS', '2H'], ['3D', '4C', '5S'])!)).toEqual({ label: 'Straße', detail: 'Fünf hoch' });
    expect(germanHandText(hl(['KH', '4C'], ['KD', 'KS', '4D'])!)).toEqual({ label: 'Full House', detail: 'Könige voll Vieren' });
    expect(germanHandText(hl(['9H', '9C'], ['9D', '9S', 'AH'])!)).toEqual({ label: 'Vierling', detail: 'Neunen' });
    expect(germanHandText(hl(['AS', 'KS'], ['QS', 'JS', 'TS'])!)).toEqual({ label: 'Royal Flush', detail: null });
  });
});

describe('getHeroHandHighlight — High Card focus (five best cards + featured card)', () => {
  it('river High Card keeps exactly the five strongest of seven cards', () => {
    const r = hl(['KD', '3C'], ['QS', '9H', '7D', '5C', '2S']);
    expect(r?.label).toBe('High Card');
    expect(r?.highlightedCards).toEqual(['KD', 'QS', '9H', '7D', '5C']);
    expect(r?.featuredCard).toBe('KD');
    expect(r?.highlightedCards).toHaveLength(5);
  });

  it('turn High Card: featured card can be a board card when it outranks both hole cards', () => {
    const r = hl(['9C', '4D'], ['AS', 'JH', '7C', '2D']);
    expect(r?.highlightedCards).toEqual(['AS', 'JH', '9C', '7C', '4D']);
    expect(r?.featuredCard).toBe('AS');
  });

  it('featured card is always contained in the highlighted five', () => {
    const r = hl(['8S', '6H'], ['TD', '4C', '2H']);
    expect(r?.highlightedCards).toContain(r?.featuredCard);
    expect(r?.featuredCard).toBe('TD');
  });

  it('preflop High Card highlights both hole cards, highest first', () => {
    const r = hl(['5S', 'QD'], []);
    expect(r).toEqual({ label: 'High Card', detail: 'Queen-high', highlightedCards: ['QD', '5S'], featuredCard: 'QD' });
  });

  it('made hands carry no featured card', () => {
    expect(hl(['KH', 'QC'], ['KD', '7S', '2C'])?.featuredCard).toBeUndefined();
    expect(hl(['KD', 'KS'], [])?.featuredCard).toBeUndefined();
  });
});
