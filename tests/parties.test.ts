import { describe, expect, it } from 'vitest';
import { AWAY_MS, INVITE_MS, MAX_PARTY, Parties, type Joiner } from '../party/social/parties';

const person = (name: string): Joiner => ({ key: `acc_${name}`, name, simulated: false });
const sim = (name: string): Joiner => ({ key: `sim:${name.toLowerCase()}`, name, simulated: true });
const [ana, ben, cem] = ['Ana', 'Ben', 'Cem'].map(person) as [Joiner, Joiner, Joiner];
const mina = sim('Mina');
const TABLE = 'CLUB-ABCDE-K7P2QX';
const always = () => true;
const names = (p: Parties, key = ana.key) => p.viewFor(key)?.members.map((m) => `${m.name}${m.leader ? '*' : ''}${m.asked ? '?' : ''}`);

/** Ana leads, Ben and Mina are in. */
function three(): Parties {
  const p = new Parties([], () => 0.5);
  p.invite(ana, ben, 0);
  p.answer(ben.key, p.invitesFor(ben.key)[0]!.id, true, 10);
  p.invite(ana, mina, 10, { answer: { at: 20, yes: true } });
  p.tick(20, always, always);
  p.drain();
  return p;
}

describe('an invitation', () => {
  it('opens a party that the other one joins with a yes', () => {
    const p = new Parties();
    expect(p.invite(ana, ben, 0)).toBe('asked');
    expect(names(p)).toEqual(['Ana*', 'Ben?']);
    expect(p.viewFor(ben.key)).toBeNull();
    const [invite] = p.invitesFor(ben.key);
    expect(invite).toMatchObject({ from: 'Ana', names: ['Ana'], table: null });
    expect(p.answer(ben.key, invite!.id, true, 10)).toBe(true);
    expect(names(p, ben.key)).toEqual(['Ana*', 'Ben']);
    expect(p.viewFor(ben.key)!.leads).toBe(false);
    expect(p.drain().notes).toEqual([{ to: ana.key, note: { kind: 'party-yes', name: 'Ben' } }]);
  });

  it('ends with a no or without an answer, and nobody is left in a party alone', () => {
    for (const end of [(p: Parties) => p.answer(ben.key, p.invitesFor(ben.key)[0]!.id, false, 10), (p: Parties) => p.tick(INVITE_MS, always, always)]) {
      const p = new Parties();
      p.invite(ana, ben, 0);
      end(p);
      expect(p.records()).toEqual([]);
      expect(p.drain().notes).toEqual([{ to: ana.key, note: { kind: 'party-no', name: 'Ben' } }]);
      expect(p.answer(ben.key, 'PARTY-GONE', true, 20)).toBe(false);
    }
  });

  it('goes to nobody twice and to no more than fit at a table', () => {
    const p = new Parties();
    const guests = Array.from({ length: MAX_PARTY }, (_, i) => person(`G${i}`));
    expect(guests.map((g) => p.invite(ana, g, 0))).toEqual(['asked', 'asked', 'asked', 'asked', 'asked', 'full']);
    expect(p.invite(ana, guests[0]!, 0)).toBe('already');
  });

  it('may come from any member and takes somebody out of the party before', () => {
    const p = three();
    p.invite(cem, ben, 30);
    p.answer(ben.key, p.invitesFor(ben.key)[0]!.id, true, 40);
    expect(names(p, ben.key)).toEqual(['Cem*', 'Ben']);
    expect(names(p)).toEqual(['Ana*', 'Mina']);
  });

  it('is answered by simulated players at the moment that was drawn', () => {
    const p = new Parties();
    p.invite(ana, mina, 0, { answer: { at: 9000, yes: true } });
    p.tick(8999, always, always);
    expect(names(p)).toEqual(['Ana*', 'Mina?']);
    expect(p.nextAt()).toBe(9000);
    p.tick(9000, always, always);
    expect(names(p)).toEqual(['Ana*', 'Mina']);
    p.invite(ana, sim('Kenji'), 9000, { answer: { at: 9500, yes: false } });
    p.drain();
    p.tick(9500, always, always);
    expect(p.drain()).toEqual({ notes: [{ to: ana.key, note: { kind: 'party-no', name: 'Kenji' } }], refused: [{ by: 'sim:kenji', to: ana.key }], left: [{ party: expect.any(String), name: 'Kenji', table: null }], goes: [] });
  });
});

describe('a party', () => {
  it('follows its leader to the table, and from there to the next one', () => {
    const p = three();
    expect(p.go(ben.key, TABLE)).toBe(false);
    expect(p.go(ana.key, TABLE)).toBe(true);
    expect(p.drain()).toMatchObject({ notes: [{ to: ben.key, note: { kind: 'party-table', name: 'Ana', table: TABLE } }], goes: [{ name: 'Mina', from: null, to: TABLE }] });
    p.go(ana.key, TABLE);
    expect(p.drain().goes).toEqual([]);
    p.go(ana.key, 'CASUAL-ABCDEFGH');
    expect(p.drain().goes).toMatchObject([{ name: 'Mina', from: TABLE, to: 'CASUAL-ABCDEFGH' }]);
    // Whoever says yes later comes straight to the table.
    p.invite(ana, sim('Kenji'), 50, { answer: { at: 60, yes: true } });
    p.tick(60, always, always);
    expect(p.drain().goes).toMatchObject([{ name: 'Kenji', from: null, to: 'CASUAL-ABCDEFGH' }]);
  });

  it('goes on under the next person when the leader leaves, and ends when only simulated players are left', () => {
    const p = three();
    p.leave(ana.key);
    expect(names(p, ben.key)).toEqual(['Ben*', 'Mina']);
    expect(p.drain().notes).toEqual([{ to: ben.key, note: { kind: 'party-left', name: 'Ana' } }]);
    p.leave(ben.key);
    expect(p.records()).toEqual([]);
    expect(p.drain().left).toMatchObject([{ name: 'Mina', table: null }]);
  });

  it('lets its leader take somebody out, and nobody else', () => {
    const p = three();
    const id = (name: string) => p.viewFor(ana.key)!.members.find((m) => m.name === name)!.id;
    expect(p.drop(ben.key, id('Mina'))).toBe(false);
    expect(p.drop(ana.key, id('Ana'))).toBe(false);
    expect(p.drop(ana.key, id('Mina'))).toBe(true);
    expect(names(p)).toEqual(['Ana*', 'Ben']);
  });

  it('loses people who closed the site and simulated players who got up or waited too long', () => {
    const p = three();
    const here = (key: string) => key !== ben.key;
    p.tick(100, here, always);
    p.tick(99 + AWAY_MS, here, always);
    expect(names(p)).toEqual(['Ana*', 'Ben', 'Mina']);
    p.tick(100 + AWAY_MS, here, always);
    expect(names(p)).toEqual(['Ana*', 'Mina']);
    p.go(ana.key, TABLE);
    p.tick(60 * 60_000, always, always);
    expect(names(p)).toEqual(['Ana*', 'Mina']);
    p.tick(60 * 60_000, always, () => false);
    expect(p.records()).toEqual([]);

    const waiting = three();
    waiting.tick(20 * 60_000, always, always);
    expect(names(waiting)).toEqual(['Ana*', 'Ben']);
  });

  it('survives a restart', () => {
    const p = three();
    expect(new Parties(JSON.parse(JSON.stringify(p.records()))).viewFor(ana.key)).toEqual(p.viewFor(ana.key));
  });
});
