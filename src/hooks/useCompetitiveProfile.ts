import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  createLocalProfileRepository,
  PROFILE_STORAGE_KEY,
  type CompetitiveProfile,
  type CompetitiveProfileRepository,
} from '../competitive/profileStore';

let repo: CompetitiveProfileRepository | null = null;

/** The one profile repository of this browser (localStorage in the Phase-1 test version). */
export function profileRepository(): CompetitiveProfileRepository {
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

/**
 * React view of the competitive profile. `update` applies a pure transition and persists it; changes from another tab
 * (storage event) are picked up as well.
 */
export function useCompetitiveProfile(): { profile: CompetitiveProfile; update: (fn: (p: CompetitiveProfile) => CompetitiveProfile) => CompetitiveProfile } {
  const repository = useMemo(() => profileRepository(), []);
  const [profile, setProfile] = useState<CompetitiveProfile>(() => repository.load());

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === PROFILE_STORAGE_KEY) setProfile(repository.load());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [repository]);

  const update = useCallback(
    (fn: (p: CompetitiveProfile) => CompetitiveProfile) => {
      const next = fn(repository.load());
      repository.save(next);
      setProfile(next);
      return next;
    },
    [repository],
  );

  return { profile, update };
}
