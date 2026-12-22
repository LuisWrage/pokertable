import { useSyncExternalStore } from 'react';
import type { CompetitiveSummary } from '../competitive/clientSession';
import {
  applySettlement,
  createLocalProfileRepository,
  PROFILE_STORAGE_KEY,
  settlesOpenSession,
  type CompetitiveProfile,
  type CompetitiveProfileRepository,
} from '../competitive/profileStore';
import type { CompetitiveSessionSettlement } from '../types/protocol';

let repo: CompetitiveProfileRepository | null = null;
let current: CompetitiveProfile | null = null;
const listeners = new Set<() => void>();

/** The one profile repository of this browser (localStorage in the Phase-1 test version). */
function repository(): CompetitiveProfileRepository {
  if (!repo) {
    let storage: Storage | null = null;
    try {
      storage = window.localStorage;
    } catch {
      storage = null;
    }
    repo = createLocalProfileRepository(storage);
  }
  return repo;
}

function publish(profile: CompetitiveProfile): CompetitiveProfile {
  current = profile;
  for (const l of listeners) l();
  return profile;
}

export function readProfile(): CompetitiveProfile {
  return (current ??= repository().load());
}

/** Applies a pure transition to the stored profile, persists it and tells every view of it. */
export function updateProfile(fn: (p: CompetitiveProfile) => CompetitiveProfile): CompetitiveProfile {
  const stored = repository().load(); // another tab may have written since
  const next = fn(stored);
  if (next !== stored) repository().save(next);
  return publish(next);
}

/** Books a settlement and returns the figures for the summary, or null when it does not close the open session. */
export function bookSettlement(settlement: CompetitiveSessionSettlement): CompetitiveSummary | null {
  let rpBefore: number | null = null;
  const next = updateProfile((p) => {
    if (!settlesOpenSession(p, settlement)) return p;
    rpBefore = p.rp;
    return applySettlement(p, settlement, Date.now());
  });
  if (rpBefore === null) return null;
  return { settlement, rpBefore, rpAfter: next.rp, bankrollAfter: next.bankroll, lockedUntil: next.competitiveLockedUntil };
}

function onStorage(e: StorageEvent): void {
  if (e.key === PROFILE_STORAGE_KEY) publish(repository().load());
}

function subscribe(onChange: () => void): () => void {
  if (!listeners.size) window.addEventListener('storage', onStorage);
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
    if (!listeners.size) window.removeEventListener('storage', onStorage);
  };
}

/** The competitive profile, the same one in every component and kept in step with other tabs. */
export function useCompetitiveProfile(): CompetitiveProfile {
  return useSyncExternalStore(subscribe, readProfile, readProfile);
}
