import { describe, expect, it, vi } from 'vitest';
import { INTRO_HANDS, isNewcomer, mergeIntro } from '../shared/croupier/intro';
import { createProgress } from '../src/croupier/introProgress';
import { memoryStorage } from './support/memoryStorage';

const fresh = (storage = memoryStorage(), playedBefore = false) => createProgress(storage, () => playedBefore);

describe('how far a player is with learning the game', () => {
  it('a new player learns for ten hands, over several visits', () => {
    const storage = memoryStorage();
    for (let i = 0; i < INTRO_HANDS; i++) {
      const visit = fresh(storage);
      expect(isNewcomer(visit.get())).toBe(true);
      visit.handPlayed();
    }
    const after = fresh(storage);
    expect(isNewcomer(after.get())).toBe(false);
    after.handPlayed();
    expect(after.get().hands).toBe(INTRO_HANDS);
  });

  it('whoever has played on this device before is no newcomer, and that is decided once', () => {
    const storage = memoryStorage();
    expect(isNewcomer(fresh(storage, true).get())).toBe(false);
    expect(isNewcomer(fresh(storage, false).get())).toBe(false);
    const other = memoryStorage();
    expect(isNewcomer(fresh(other, false).get())).toBe(true);
    expect(isNewcomer(fresh(other, true).get())).toBe(true); // they have a name by now, but are still learning
  });

  it('"Hab ich verstanden" ends it at once', () => {
    const p = fresh();
    p.understood();
    expect(isNewcomer(p.get())).toBe(false);
  });

  it('remembers what was explained, and explains it again after the clock ran out', () => {
    const storage = memoryStorage();
    const p = fresh(storage);
    p.explained('fold');
    p.explained('fold');
    p.explained('call');
    p.forget(['call']);
    p.switchOn(false);
    expect(fresh(storage).get()).toMatchObject({ seen: ['fold'], on: false });
  });

  it('takes over what another device knows, and only tells its listeners about a change', () => {
    const p = fresh();
    const heard = vi.fn();
    p.subscribe(heard);
    p.handPlayed();
    p.learn({ hands: 0, understood: false });
    expect(heard).toHaveBeenCalledTimes(1);
    p.learn({ hands: 5, understood: true });
    expect(p.get()).toMatchObject({ hands: 5, understood: true });
    expect(heard).toHaveBeenCalledTimes(2);
    expect(mergeIntro({ hands: 3, understood: true }, { hands: 99, understood: false })).toEqual({ hands: INTRO_HANDS, understood: true });
  });

  it('learns from another tab instead of overwriting it', () => {
    const storage = memoryStorage();
    const [one, two] = [fresh(storage), fresh(storage)];
    one.get();
    two.get();
    const heard = vi.fn();
    two.subscribe(heard);
    one.handPlayed();
    one.explained('hello');
    two.refresh(); // what the browser's storage event does
    expect(heard).toHaveBeenCalledOnce();
    two.handPlayed();
    expect(fresh(storage).get()).toMatchObject({ hands: 2, seen: ['hello'] });
  });

  it('starts over instead of breaking when the stored record is damaged', () => {
    expect(fresh(memoryStorage({ 'pokerclub:croupier': '{"hands":"x"}' })).get()).toMatchObject({ hands: 0, seen: [] });
    expect(fresh(memoryStorage({ 'pokerclub:croupier': '{"hands":-4,"seen":[]}' })).get().hands).toBe(0);
  });
});
