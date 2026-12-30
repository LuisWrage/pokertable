import { describe, expect, it, vi } from 'vitest';
import { createNotices, noticesOf } from '../src/social/notices';
import { profilePath, relationTo } from '../src/social/profiles';
import { createSocial } from '../src/social/socialStore';
import { NOBODY, type SocialPush, type SocialState } from '../shared/social/types';
import type { ServerAnswer } from '../src/utils/ownServer';

const request = (id: string) => ({ id, name: `Name ${id}`, rp: 0, league: null });
const invited = (id: string) => ({ id, from: 'Mina', names: ['Mina'], table: null, duel: false });

function setup(answer: ServerAnswer | Promise<ServerAnswer> = { kind: 'ok', body: { state: NOBODY } }) {
  const ask = vi.fn(async () => answer);
  const said: unknown[] = [];
  const line = { push: (_: SocialPush) => {}, open: () => {}, lost: () => {}, woken: 0, closed: 0 };
  const social = createSocial({
    ask,
    connect: (onMessage, onOpen, onLost) => {
      line.push = onMessage;
      line.open = onOpen;
      line.lost = onLost;
      return { say: (hello) => said.push(hello), again: () => { line.woken += 1; }, close: () => { line.closed += 1; } };
    },
  });
  const brings = (state: Partial<SocialState>) => line.push({ type: 'state', state: { ...NOBODY, ...state } });
  return { ask, said, line, social, brings };
}

/** A question whose answer the test gives when it wants to. */
function later() {
  let answer: (a: ServerAnswer) => void = () => {};
  const promise = new Promise<ServerAnswer>((resolve) => { answer = resolve; });
  return { promise, answer: (a: ServerAnswer) => answer(a) };
}

const no: ServerAnswer = { kind: 'refused', status: 409, code: 'GONE' };
const friend = (id: string) => ({ ...request(id), presence: 'online' as const, plays: null, busy: false, inParty: false });

describe('the live connection', () => {
  it('is opened once, says where somebody is after every reconnection, and forgets everything at the end', () => {
    const { social, line, said, brings } = setup();
    social.start();
    social.start();
    social.at('table');
    line.open();
    expect(said).toEqual([{ type: 'place', place: 'table' }, { type: 'place', place: 'table' }]);
    brings({ requests: [request('a')] });
    expect(social.get()).toMatchObject({ ready: true, requests: [{ id: 'a' }] });
    social.stop();
    expect(line.closed).toBe(1);
    expect(social.get()).toMatchObject({ ready: false, requests: [] });
  });
});

describe('what somebody does', () => {
  it('goes to its route, and the answer is the new state', async () => {
    const { social, ask } = setup({ kind: 'ok', body: { state: { ...NOBODY, asked: [request('b')] } } });
    expect(await social.askFriend({ season: 'Kenji' })).toBeNull();
    expect(ask).toHaveBeenCalledWith('/api/social/friends/request', { method: 'POST', body: { ref: { season: 'Kenji' } } });
    expect(social.get().asked).toHaveLength(1);
    await social.invite('f1', { duel: true });
    expect(ask).toHaveBeenLastCalledWith('/api/social/party/invite', { method: 'POST', body: { id: 'f1', duel: true } });
  });

  it('comes back with the reason when it did not work, and changes nothing', async () => {
    const cases: Array<[ServerAnswer, string]> = [
      [{ kind: 'refused', status: 409, code: 'BUSY' }, 'BUSY'],
      [{ kind: 'refused', status: 500 }, 'REFUSED'],
      [{ kind: 'limited' } as ServerAnswer, 'RATE_LIMITED'],
      [{ kind: 'unreachable' }, 'UNREACHABLE'],
    ];
    for (const [answer, problem] of cases) {
      const { social } = setup(answer);
      expect(await social.leaveParty()).toBe(problem);
      expect(social.get().ready).toBe(false);
    }
  });
});

describe('a friendship step', () => {
  it('is seen before the server has answered', async () => {
    const reply = later();
    const { social, brings } = setup(reply.promise);
    social.start();
    brings({ requests: [request('a')], friends: [friend('f')] });
    const accepted = social.answerFriend('a', true);
    const removed = social.removeFriend('f');
    const asked = social.askFriend({ season: 'Kenji' }, 'Kenji');
    expect(social.get().requests).toEqual([]);
    expect(social.get().friends).toMatchObject([{ id: 'a', fresh: true }]);
    expect(social.get().asked).toMatchObject([{ id: '', name: 'Kenji' }]);
    reply.answer({ kind: 'ok', body: { state: { ...NOBODY, friends: [friend('a')] } } });
    await Promise.all([accepted, removed, asked]);
    expect(social.get().friends).toEqual([friend('a')]);
    expect(social.get()).toMatchObject({ asked: [], refused: null });
  });

  it('is taken back when the server says no, and says about whom', async () => {
    const reply = later();
    const { social, brings } = setup(reply.promise);
    social.start();
    brings({ friends: [friend('f')] });
    const removed = social.removeFriend('f');
    expect(social.get().friends).toEqual([]);
    reply.answer(no);
    expect(await removed).toBe('GONE');
    expect(social.get().friends).toEqual([friend('f')]);
    expect(social.get().refused).toEqual({ name: 'Name f', problem: 'GONE' });
  });

  it('keeps what came in meanwhile when it is taken back', async () => {
    const reply = later();
    const { social, brings } = setup(reply.promise);
    social.start();
    brings({ requests: [request('a')] });
    const declined = social.answerFriend('a', false);
    brings({ requests: [request('a'), request('b')] });
    expect(social.get().requests.map((r) => r.id)).toEqual(['b']);
    reply.answer(no);
    await declined;
    expect(social.get().requests.map((r) => r.id)).toEqual(['a', 'b']);
  });
});

describe('a step whose answer got lost', () => {
  const lost: ServerAnswer = { kind: 'unreachable' };

  it('is said until the server shows that it worked', async () => {
    const { social, brings } = setup(lost);
    social.start();
    brings({ friends: [friend('f')] });
    expect(await social.removeFriend('f')).toBe('UNREACHABLE');
    expect(social.get().refused).toEqual({ name: 'Name f', problem: 'UNREACHABLE' });
    brings({ friends: [friend('f')] });
    expect(social.get().refused).toEqual({ name: 'Name f', problem: 'UNREACHABLE' });
    brings({});
    expect(social.get().refused).toBeNull();
    // Forgotten for good: the same state as before the step does not bring the message back.
    brings({ friends: [friend('f')] });
    expect(social.get()).toMatchObject({ friends: [{ id: 'f' }], refused: null });
  });

  it('counts the same for a request sent and a request accepted', async () => {
    const { social, brings } = setup(lost);
    social.start();
    await social.askFriend({ season: 'Kenji' }, 'Kenji');
    expect(social.get().refused?.name).toBe('Kenji');
    brings({ asked: [{ ...request('k'), name: 'Kenji' }] });
    expect(social.get().refused).toBeNull();
    brings({ requests: [request('a')] });
    await social.answerFriend('a', true);
    expect(social.get().refused?.name).toBe('Name a');
    brings({ friends: [friend('a')] });
    expect(social.get().refused).toBeNull();
  });

  it('did work when the server has shown it before the answer was given up', async () => {
    const reply = later();
    const { social, brings } = setup(reply.promise);
    social.start();
    brings({ friends: [friend('f')] });
    const removed = social.removeFriend('f');
    brings({});
    reply.answer(lost);
    expect(await removed).toBeNull();
    expect(social.get().refused).toBeNull();
  });
});

describe('a list that did not come', () => {
  it('is said, can be asked for again, and is forgotten once it is there', async () => {
    const { social, line } = setup({ kind: 'unreachable' });
    social.start();
    line.lost();
    expect(social.get()).toMatchObject({ ready: false, failed: true });
    await social.retry();
    expect(line.woken).toBe(1);
    expect(social.get().failed).toBe(true);
    line.push({ type: 'state', state: NOBODY });
    expect(social.get()).toMatchObject({ ready: true, failed: false });
    line.lost();
    expect(social.get().failed).toBe(false);
  });
});

describe('what pops up by itself', () => {
  it('is a request that comes in now, not one that has been waiting', () => {
    const { social, brings } = setup();
    const notices = createNotices(social);
    social.start();
    brings({ requests: [request('old')], invites: [invited('p1')] });
    brings({ requests: [request('old'), request('new')], invites: [invited('p1')] });
    const shown = () => noticesOf(social.get(), notices.get());
    expect(shown().requests.map((r) => r.id)).toEqual(['new']);
    expect(shown().invites.map((i) => i.id)).toEqual(['p1']);
    notices.putAside('new');
    notices.putAside('p1');
    expect(shown()).toEqual({ lines: [], requests: [], invites: [] });
  });

  it('offers the way to a table only while the party is there', () => {
    const { social, brings, line } = setup();
    const notices = createNotices(social);
    social.start();
    const party = (table: string | null) => ({ members: [], leads: false, table, duel: false });
    brings({ party: party('CLUB-ABCDE') });
    line.push({ type: 'note', note: { kind: 'party-table', name: 'Ana', table: 'CLUB-ABCDE' } });
    const offered = () => noticesOf(social.get(), notices.get()).lines.length;
    expect(offered()).toBe(1);
    brings({ party: party('CLUB-FGHJK') });
    expect(offered()).toBe(0);
    brings({ party: null });
    expect(offered()).toBe(0);
  });

  it('is at most three lines, the newest ones, and each goes on its own', () => {
    const { social, line } = setup();
    const notices = createNotices(social);
    social.start();
    for (const name of ['A', 'B', 'C', 'D']) line.push({ type: 'note', note: { kind: 'party-yes', name } });
    expect(notices.get().lines.map((l) => l.note.name)).toEqual(['B', 'C', 'D']);
    notices.drop(notices.get().lines[1].key);
    expect(notices.get().lines.map((l) => l.note.name)).toEqual(['B', 'D']);
  });
});

describe('looking on', () => {
  it('tells friends the table while the player sits there', () => {
    const { social, said, line } = setup();
    social.start();
    social.sits('CLUB-ABCDE');
    social.at('table');
    line.open();
    social.sits(null);
    social.sits(null);
    social.at('lobby');
    const at = { type: 'place', place: 'table', table: 'CLUB-ABCDE' };
    expect(said.slice(1)).toEqual([at, at, { type: 'place', place: 'table' }, { type: 'place', place: 'lobby' }]);
  });

  it('leads to the table of the friend, or says why not', async () => {
    const go = vi.fn();
    const { social } = setup({ kind: 'ok', body: { state: NOBODY, table: 'CLUB-ABCDE' } });
    expect(await social.watch('f', go)).toBeNull();
    expect(go).toHaveBeenCalledExactlyOnceWith('CLUB-ABCDE');
    const refused = setup({ kind: 'refused', status: 409, code: 'NOT_PLAYING' });
    expect(await refused.social.watch('f', go)).toBe('NOT_PLAYING');
    expect(go).toHaveBeenCalledTimes(1);
  });
});

describe('a player', () => {
  it('is asked about by where they were seen', () => {
    expect(profilePath('me')).toBe('/api/players/profile?me=1');
    expect(profilePath({ season: 'Aylin K.' })).toBe('/api/players/profile?season=Aylin+K.');
    expect(profilePath({ table: 'CLUB-ABCDE', player: 'p-1' })).toBe('/api/players/profile?table=CLUB-ABCDE&player=p-1');
  });

  it('is to you what your own list says', () => {
    const friend = { ...request('f'), name: 'Mina', presence: 'online' as const, plays: null, busy: false, inParty: false };
    const lists = { friends: [friend], requests: [{ ...request('r'), name: 'Jo' }], asked: [{ ...request('a'), name: 'Li' }] };
    expect(relationTo('Mina', lists)).toEqual({ relation: 'friend', id: 'f' });
    expect(relationTo('Jo', lists)).toEqual({ relation: 'asks', id: 'r' });
    expect(relationTo('Li', lists)).toEqual({ relation: 'asked', id: 'a' });
    expect(relationTo('Neu', lists)).toBeNull();
  });
});
