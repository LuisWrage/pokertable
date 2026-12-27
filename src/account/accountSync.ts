import { sameLoadout, type CosmeticLoadout } from '../../shared/cosmetics/loadout';
import { mergeIntro, NO_INTRO, sameIntro, type IntroProgress } from '../../shared/croupier/intro';
import { readObject, type BrowserStorage } from '../utils/browserStorage';
import type { Question, ServerAnswer } from '../utils/ownServer';

/**
 * The rules between this device and the account on the server (worker/accounts.ts), without browser or React.
 *
 * - `off`: this server has no accounts. Everything stays a guest.
 * - `unreachable`: nobody knows yet. The device keeps its name and look and asks again on its own.
 * - `guest`: accounts exist, nobody is signed in on this device.
 * - `signed-in`: name and look come from the account; changes on this device are written back until they arrived.
 *
 * How far somebody is with learning the game only grows: device and account always take the higher value.
 */
/** `apple` is offered inside the iOS app only; an account made there says so everywhere. */
export type ProviderId = 'apple' | 'google' | 'discord';

export interface Account {
  id: string;
  name: string;
  loadout: CosmeticLoadout;
  intro?: IntroProgress;
  logins: ProviderId[];
  createdMs: number;
}

export type AccountStatus = 'loading' | 'off' | 'unreachable' | 'guest' | 'signed-in';

/** Result of the last round trip to Google / Discord, shown once in the account sheet. */
export type ReturnResult = 'neu' | 'angemeldet' | 'verbunden' | 'abgebrochen' | 'vergeben' | 'fehler' | 'aus' | 'abgemeldet';

export interface AccountState {
  status: AccountStatus;
  account: Account | null;
  providers: ProviderId[];
  /** Set right after the return from a provider; cleared when the sheet has shown it. */
  returned: ReturnResult | null;
  busy: boolean;
}

/** What this device wears and calls itself, and what it knows as a guest. */
interface AccountDevice {
  readLoadout(): CosmeticLoadout;
  writeLoadout(next: CosmeticLoadout): void;
  writeName(name: string): void;
  readIntro(): IntroProgress;
  learnIntro(known: IntroProgress): void;
  guest(): Record<string, unknown>;
}

interface Deps {
  ask: (path: string, question?: Question) => Promise<ServerAnswer>;
  device: AccountDevice;
  storage: BrowserStorage;
}

/** What the account had when this device last heard from it, and what it has not been told yet. */
interface Memo {
  id: string;
  loadout: CosmeticLoadout;
  intro?: IntroProgress;
  newName?: string;
}

const MEMO_KEY = 'pokerclub:account-sync';
const RETRY_MS = [3000, 10_000, 30_000, 60_000];

export function createAccountSync({ ask, device, storage }: Deps) {
  let state: AccountState = { status: 'loading', account: null, providers: [], returned: null, busy: false };
  const listeners = new Set<() => void>();
  let result: ReturnResult | null = null;
  let tries = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let writing = false;

  const set = (patch: Partial<AccountState>) => {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  };
  const memo = (): Memo | null => readObject<Memo>(storage, MEMO_KEY, (m) => typeof m.id === 'string' && !!m.loadout);
  const remember = (next: Memo | null) => (next ? storage.setItem(MEMO_KEY, JSON.stringify(next)) : storage.removeItem(MEMO_KEY));

  const later = (run: () => Promise<void>) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void run();
    }, RETRY_MS[Math.min(tries, RETRY_MS.length - 1)]);
    tries += 1;
  };

  /** What this device changed since the account last heard from it. */
  const unsaved = (id: string): Partial<Pick<Account, 'name' | 'loadout' | 'intro'>> => {
    const known = memo();
    if (known?.id !== id) return {};
    const loadout = device.readLoadout();
    const learned = known.intro ?? NO_INTRO;
    const intro = mergeIntro(learned, device.readIntro());
    return {
      ...(known.newName === undefined ? {} : { name: known.newName }),
      ...(sameLoadout(loadout, known.loadout) ? {} : { loadout }),
      ...(sameIntro(intro, learned) ? {} : { intro }),
    };
  };

  /** The account is the truth, except for what was changed here meanwhile. */
  const adopt = (account: Account): Account => {
    const changed = unsaved(account.id);
    const mine = { ...account, ...changed };
    remember({ id: account.id, loadout: account.loadout, intro: account.intro, newName: changed.name });
    if (!sameLoadout(device.readLoadout(), mine.loadout)) device.writeLoadout(mine.loadout);
    device.writeName(mine.name);
    device.learnIntro(account.intro ?? NO_INTRO);
    return mine;
  };

  const signedOut = () => {
    remember(null);
    set({ status: 'guest', account: null, busy: false });
  };

  async function load(): Promise<void> {
    const me = await ask('/api/account/me');
    if (me.kind === 'off') return set({ status: 'off', account: null, providers: [], returned: null });
    if (me.kind !== 'ok') {
      set({ status: 'unreachable' });
      return later(load);
    }
    const { providers, ...body } = me.body as { account: Account | null; providers: ProviderId[] };
    let { account } = body;
    if (account && (result === 'neu' || result === 'angemeldet')) {
      // A fresh sign-in: the server decides what the account takes over from this guest.
      const moved = await ask('/api/account/guest', { method: 'POST', body: { guest: device.guest() } });
      if (moved.kind === 'unreachable' || moved.kind === 'limited') {
        set({ status: 'unreachable' });
        return later(load);
      }
      if (moved.kind === 'ok') account = (moved.body as { account: Account }).account;
      remember(null);
    }
    tries = 0;
    if (!account) remember(null);
    set({ status: account ? 'signed-in' : 'guest', account: account && adopt(account), providers, returned: result });
    result = null;
    await save();
  }

  /** Tells the account what changed here, until it has arrived. */
  async function save(): Promise<void> {
    const change = state.account ? unsaved(state.account.id) : {};
    if (writing || !Object.keys(change).length) return;
    writing = true;
    const answer = await ask('/api/account/me', { method: 'PATCH', body: change });
    writing = false;
    if (state.status !== 'signed-in') return;
    if (answer.kind === 'ok') {
      tries = 0;
      const { account } = answer.body as { account: Account };
      const known = memo();
      const wanted = known?.newName;
      const newName = wanted === change.name ? undefined : wanted;
      // What was told once counts as known, also to a server that has no place for it.
      const intro = mergeIntro(account.intro ?? NO_INTRO, change.intro ?? known?.intro ?? NO_INTRO);
      // Worn here is what the account knew until now: whatever it has instead comes from this change or another device.
      const wornIsKnown = sameLoadout(device.readLoadout(), change.loadout ?? known?.loadout ?? account.loadout);
      remember({ id: account.id, loadout: account.loadout, intro, newName });
      device.learnIntro(intro);
      // The server may have tidied up what it was sent; without this the difference would be sent for ever.
      if (change.name !== undefined && newName === undefined) device.writeName(account.name);
      if (wornIsKnown && !sameLoadout(device.readLoadout(), account.loadout)) device.writeLoadout(account.loadout);
      set({ account });
      return save(); // changed again meanwhile
    }
    if (answer.kind === 'refused') {
      if (answer.status === 401) return signedOut();
      remember(null); // the account does not take it: its own values count
      return load();
    }
    if (answer.kind !== 'off') later(save);
  }

  async function leave(question: Question, path: string): Promise<boolean> {
    set({ busy: true });
    const answer = await ask(path, question);
    if (answer.kind === 'ok' || (answer.kind === 'refused' && answer.status === 401)) {
      signedOut();
      return true;
    }
    set({ busy: false });
    return false;
  }

  return {
    get: () => state,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    /** `cameBack`: the page was opened by the return from a provider, with this result. */
    load(cameBack: ReturnResult | null = null) {
      result = cameBack;
      return load();
    },
    save,
    rename(name: string) {
      const known = memo(); // only there while somebody is signed in, also if the server is out of reach
      if (!known || (known.newName ?? state.account?.name) === name) return;
      remember({ ...known, newName: name });
      void save();
    },
    shown: () => state.returned && set({ returned: null }),
    /** The device keeps the look and name it had while signed in; it is a guest again. False: still signed in. */
    signOut: () => leave({ method: 'POST', body: {} }, '/api/account/logout'),
    remove: () => leave({ method: 'DELETE', body: {} }, '/api/account/me'),
  };
}
