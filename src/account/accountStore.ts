import { useSyncExternalStore } from 'react';
import { matchPlayerId } from '../competitive/matchClient';
import { getLoadout, setLoadout, subscribeLoadout } from '../cosmetics/loadoutStore';
import { sameLoadout, type CosmeticLoadout } from '../cosmetics/loadout';
import { profileRepository } from '../hooks/useCompetitiveProfile';
import { PLAYER_NAME_KEY } from '../components/lobby/lobbyState';

/**
 * Client side of the accounts (worker/accounts.ts). The session is an HttpOnly cookie; this module never sees it.
 *
 * - `off`: the server has no accounts (404 ACCOUNTS_OFF) or is unreachable. Everything stays a guest, as before.
 * - `guest`: accounts exist, nobody is signed in on this device.
 * - `signed-in`: name and loadout come from the account; changes on this device are written back.
 *
 * Coming back from Google / Discord the URL carries `?konto=<result>`. On `neu` / `angemeldet` the device's guest
 * data (guest ids, name, loadout, competitive profile snapshot) is sent once to POST /api/account/guest; the server
 * decides what the account adopts.
 */
export type ProviderId = 'google' | 'discord';

export interface Account {
  id: string;
  name: string;
  loadout: CosmeticLoadout;
  logins: ProviderId[];
  createdMs: number;
}

export type AccountStatus = 'loading' | 'off' | 'guest' | 'signed-in';

/** Result of the last provider round trip, shown once in the account sheet. */
export type ReturnResult = 'neu' | 'angemeldet' | 'verbunden' | 'abgebrochen' | 'vergeben' | 'fehler' | 'aus' | 'besetzt' | 'abgemeldet';
const RESULTS: readonly ReturnResult[] = ['neu', 'angemeldet', 'verbunden', 'abgebrochen', 'vergeben', 'fehler', 'aus', 'besetzt', 'abgemeldet'];

export interface AccountState {
  status: AccountStatus;
  account: Account | null;
  providers: ProviderId[];
  /** Set right after the return from a provider; cleared when the sheet has shown it. */
  returned: ReturnResult | null;
  busy: boolean;
}

let state: AccountState = { status: 'loading', account: null, providers: [], returned: null, busy: false };
const listeners = new Set<() => void>();
let started = false;
/** Last loadout known to be stored in the account, so applying it does not echo back as a PATCH. */
let syncedLoadout: CosmeticLoadout | null = null;

function set(patch: Partial<AccountState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

async function call<T>(path: string, init?: RequestInit): Promise<{ ok: boolean; status: number; body: T | null }> {
  try {
    const res = await fetch(path, {
      credentials: 'same-origin',
      ...init,
      headers: init?.body !== undefined ? { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } : init?.headers,
    });
    const isJson = (res.headers.get('Content-Type') ?? '').includes('application/json');
    return { ok: res.ok, status: res.status, body: isJson ? ((await res.json()) as T) : null };
  } catch {
    return { ok: false, status: 0, body: null };
  }
}

/** What this device knows as a guest. Ids only travel when they look like ids. */
export function guestCarry(): Record<string, unknown> {
  let name: string | null = null;
  try {
    name = window.localStorage.getItem(PLAYER_NAME_KEY);
  } catch {
    /* storage unavailable */
  }
  const profile = profileRepository().load();
  return {
    matchId: matchPlayerId(),
    competitiveId: profile.playerId,
    name: name ?? profile.displayName,
    loadout: getLoadout(),
    profile,
  };
}

/** The account is the truth once signed in: its look and name replace this device's. */
function applyAccount(account: Account) {
  syncedLoadout = account.loadout;
  if (!sameLoadout(getLoadout(), account.loadout)) setLoadout(account.loadout);
  try {
    window.localStorage.setItem(PLAYER_NAME_KEY, account.name);
  } catch {
    /* storage unavailable */
  }
  const repo = profileRepository();
  const p = repo.load();
  if (p.displayName !== account.name) repo.save({ ...p, displayName: account.name });
}

function takeReturnResult(): ReturnResult | null {
  try {
    const url = new URL(window.location.href);
    const r = url.searchParams.get('konto');
    if (r === null) return null;
    url.searchParams.delete('konto');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    return (RESULTS as readonly string[]).includes(r) ? (r as ReturnResult) : 'fehler';
  } catch {
    return null;
  }
}

async function load() {
  const returned = takeReturnResult();
  const me = await call<{ account: Account | null; providers: ProviderId[] }>('/api/account/me');
  if (!me.ok || !me.body) {
    set({ status: 'off', account: null, providers: [], returned: null });
    return;
  }
  let account = me.body.account;
  if (account && (returned === 'neu' || returned === 'angemeldet')) {
    const moved = await call<{ account: Account }>('/api/account/guest', { method: 'POST', body: JSON.stringify({ guest: guestCarry() }) });
    if (moved.ok && moved.body) account = moved.body.account;
  }
  if (account) applyAccount(account);
  set({ status: account ? 'signed-in' : 'guest', account, providers: me.body.providers, returned });
}

let pushTimer: ReturnType<typeof setTimeout> | null = null;

function watchLoadout() {
  subscribeLoadout(() => {
    if (state.status !== 'signed-in') return;
    const next = getLoadout();
    if (syncedLoadout && sameLoadout(next, syncedLoadout)) return;
    if (pushTimer) clearTimeout(pushTimer);
    // Equip clicks come in bursts (sticker tray): one write after they settle.
    pushTimer = setTimeout(() => {
      pushTimer = null;
      void patch({ loadout: getLoadout() });
    }, 600);
  });
}

async function patch(body: { name?: string; loadout?: CosmeticLoadout }): Promise<boolean> {
  const res = await call<{ account: Account }>('/api/account/me', { method: 'PATCH', body: JSON.stringify(body) });
  if (res.ok && res.body) {
    syncedLoadout = res.body.account.loadout;
    set({ account: res.body.account });
    return true;
  }
  if (res.status === 401) set({ status: 'guest', account: null });
  return false;
}

export function startAccount() {
  if (started || typeof window === 'undefined') return;
  started = true;
  watchLoadout();
  void load();
}

export function getAccountState(): AccountState {
  return state;
}

export function subscribeAccount(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useAccount(): AccountState {
  startAccount();
  return useSyncExternalStore(subscribeAccount, getAccountState, getAccountState);
}

/* ------------------------------------------------------------------ actions */

/** Full-page round trip to the provider; we come back to /?konto=<result>. */
export function signInWith(provider: ProviderId, link = false) {
  window.location.assign(`/api/account/oauth/${provider}/start${link ? '?link=1' : ''}`);
}

export function renameAccount(name: string) {
  if (state.status === 'signed-in' && state.account?.name !== name) void patch({ name });
}

export function clearReturned() {
  if (state.returned) set({ returned: null });
}

export async function signOut() {
  set({ busy: true });
  await call('/api/account/logout', { method: 'POST', body: '{}' });
  syncedLoadout = null;
  // The device keeps the look and name it had while signed in; it is a guest again.
  set({ status: 'guest', account: null, busy: false });
}

export async function deleteAccount(): Promise<boolean> {
  set({ busy: true });
  const res = await call('/api/account/me', { method: 'DELETE', body: '{}' });
  if (res.ok) {
    syncedLoadout = null;
    set({ status: 'guest', account: null, busy: false });
    return true;
  }
  set({ busy: false });
  return false;
}
