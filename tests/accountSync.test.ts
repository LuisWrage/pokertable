import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAccountSync, type Account } from '../src/account/accountSync';
import { mergeIntro, NO_INTRO, type IntroProgress } from '../shared/croupier/intro';
import type { CosmeticLoadout } from '../shared/cosmetics/loadout';
import type { Question, ServerAnswer } from '../src/utils/ownServer';
import { memoryStorage } from './support/memoryStorage';

const WAVE: CosmeticLoadout = { deck: 'deck_indigo_wave' };
const WASHI: CosmeticLoadout = { deck: 'deck_washi_minimal' };

/** A server with one account, and a page of one browser in front of it. */
function world(account: Partial<Account> | null = {}) {
  const server = {
    up: true,
    account: account && ({ id: 'a1', name: 'Konto', loadout: WAVE, intro: NO_INTRO, logins: ['google'], createdMs: 1, ...account } as Account),
    asked: [] as string[],
    refuse: 0,
    tidy: {} as Partial<Account>,
    told: [] as unknown[],
  };
  const ask = async (path: string, { method = 'GET', body }: Question = {}): Promise<ServerAnswer> => {
    const what = `${method} ${path.slice('/api/account/'.length)}`;
    server.asked.push(what);
    if (!server.up) return { kind: 'unreachable' };
    if (server.refuse && method === 'PATCH') return { kind: 'refused', status: server.refuse };
    if (method === 'PATCH') server.told.push(body);
    if (what === 'PATCH me') server.account = { ...server.account!, ...(body as Partial<Account>), ...server.tidy };
    if (what === 'POST guest') server.account = { ...server.account!, name: String((body as { guest: { name: string } }).guest.name) };
    if (what === 'POST logout' || what === 'DELETE me') server.account = null;
    return { kind: 'ok', body: { account: server.account, providers: ['google', 'discord'] } };
  };
  const storage = memoryStorage();
  const device = { name: 'Gast', loadout: {} as CosmeticLoadout, intro: NO_INTRO };
  const open = () => createAccountSync({
    ask, storage,
    device: {
      readLoadout: () => device.loadout,
      writeLoadout: (l) => { device.loadout = l; },
      writeName: (n) => { device.name = n; },
      readIntro: () => device.intro,
      learnIntro: (known: IntroProgress) => { device.intro = mergeIntro(device.intro, known); },
      guest: () => ({ name: device.name, loadout: device.loadout }),
    },
  });
  return { server, device, open };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('account and device', () => {
  it('takes name and look from the account', async () => {
    const { device, open } = world();
    const sync = open();
    await sync.load();
    expect(sync.get()).toMatchObject({ status: 'signed-in', account: { name: 'Konto' } });
    expect(device).toMatchObject({ name: 'Konto', loadout: WAVE });
  });

  it('says "unreachable" instead of "no accounts", and finds the account once the server is back', async () => {
    const { server, open } = world();
    server.up = false;
    const sync = open();
    await sync.load();
    expect(sync.get().status).toBe('unreachable');
    server.up = true;
    await vi.advanceTimersByTimeAsync(3000);
    expect(sync.get().status).toBe('signed-in');
  });

  it('keeps asking, but less and less often', async () => {
    const { server, open } = world();
    server.up = false;
    await open().load();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(server.asked.length).toBeGreaterThan(5);
    expect(server.asked.length).toBeLessThan(10);
  });

  it('delivers a new name and look that were chosen while the server was away', async () => {
    const { server, device, open } = world();
    const sync = open();
    await sync.load();
    server.up = false;
    sync.rename('Neu');
    device.loadout = WASHI;
    await vi.advanceTimersByTimeAsync(5000);
    expect(server.account!.name).toBe('Konto');
    server.up = true;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(server.account).toMatchObject({ name: 'Neu', loadout: WASHI });
    expect(sync.get().account?.name).toBe('Neu');
  });

  it('delivers them after a reload too, and does not lose what changed elsewhere', async () => {
    const { server, device, open } = world();
    const before = open();
    await before.load();
    server.up = false;
    device.loadout = WASHI;
    await before.save();
    server.up = true;
    server.account = { ...server.account!, name: 'Vom Handy' };
    const sync = open();
    await sync.load();
    expect(server.account).toMatchObject({ name: 'Vom Handy', loadout: WASHI });
    expect(device).toMatchObject({ name: 'Vom Handy', loadout: WASHI });
  });

  it('lets the server decide on a fresh sign-in, and tries the hand-over again if it got lost', async () => {
    const { server, device, open } = world();
    device.name = 'Tischkönig';
    const sync = open();
    server.up = false;
    await sync.load('neu');
    expect(sync.get()).toMatchObject({ status: 'unreachable', returned: null });
    server.up = true;
    await vi.advanceTimersByTimeAsync(3000);
    expect(server.asked).toContain('POST guest');
    expect(sync.get()).toMatchObject({ status: 'signed-in', returned: 'neu', account: { name: 'Tischkönig' } });
  });

  it('stays signed in when signing out did not work', async () => {
    const { server, open } = world();
    const sync = open();
    await sync.load();
    server.up = false;
    expect(await sync.signOut()).toBe(false);
    expect(sync.get()).toMatchObject({ status: 'signed-in', busy: false });
    server.up = true;
    expect(await sync.signOut()).toBe(true);
    expect(sync.get()).toMatchObject({ status: 'guest', account: null, busy: false });
  });

  it('never carries changes of a guest into the account that was signed in before', async () => {
    const { server, device, open } = world();
    const first = open();
    await first.load();
    const mine = server.account;
    await first.signOut();
    device.loadout = WASHI;
    first.rename('Gast 2');
    server.account = mine;
    await open().load('angemeldet');
    expect(server.asked.filter((a) => a === 'PATCH me')).toHaveLength(0);
  });

  it('takes over what the server made of a change instead of sending it for ever', async () => {
    const { server, device, open } = world();
    const sync = open();
    await sync.load();
    device.loadout = WASHI;
    server.tidy = { loadout: {} };
    await sync.save();
    expect(device.loadout).toEqual({});
    expect(server.asked.filter((a) => a === 'PATCH me')).toHaveLength(1);
  });

  it('takes over a look chosen on another device while it tells something else', async () => {
    const { server, device, open } = world();
    const sync = open();
    await sync.load();
    server.account = { ...server.account!, loadout: WASHI };
    sync.rename('Anna');
    await vi.advanceTimersByTimeAsync(0);
    expect(device.loadout).toEqual(WASHI);
    await sync.save();
    expect(server.account).toMatchObject({ name: 'Anna', loadout: WASHI });
  });

  it('gives in when the account refuses a change, and turns into a guest when the session is over', async () => {
    const { server, device, open } = world();
    const sync = open();
    await sync.load();
    server.refuse = 400;
    sync.rename('???');
    await vi.advanceTimersByTimeAsync(0);
    expect(device.name).toBe('Konto');
    server.refuse = 401;
    device.loadout = WASHI;
    await sync.save();
    expect(sync.get().status).toBe('guest');
  });

  it('brings the learned hands of device and account together, in both directions', async () => {
    const { server, device, open } = world({ intro: { hands: 6, understood: false } });
    device.intro = { hands: 2, understood: true };
    const sync = open();
    await sync.load();
    expect(device.intro).toEqual({ hands: 6, understood: true });
    expect(server.told).toEqual([{ intro: { hands: 6, understood: true } }]);
    device.intro = { hands: 7, understood: true };
    await sync.save();
    expect(server.account!.intro).toEqual({ hands: 7, understood: true });
    await sync.save();
    await open().load();
    expect(server.told).toHaveLength(2);
  });

  it('delivers hands that were played while the server was away', async () => {
    const { server, device, open } = world();
    const sync = open();
    await sync.load();
    server.up = false;
    device.intro = { hands: 3, understood: false };
    await sync.save();
    server.up = true;
    await open().load();
    expect(server.account!.intro).toEqual({ hands: 3, understood: false });
  });

  it('tells a server that knows nothing about learning only once', async () => {
    const { server, device, open } = world({ intro: undefined });
    server.tidy = { intro: undefined };
    device.intro = { hands: 3, understood: false };
    const sync = open();
    await sync.load();
    await sync.save();
    expect(server.told).toHaveLength(1);
    expect(device.intro).toEqual({ hands: 3, understood: false });
  });
});
