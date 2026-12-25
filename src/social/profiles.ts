/** The numbers of a player window. An answer is shown again at once for a while, and asked for anew behind it. */
import { useEffect, useState } from 'react';
import { askServer } from '../utils/ownServer';
import type { PlayerProfile, PlayerRef, Relation, SocialState } from '../../shared/social/types';

const KEPT = 40;
const known = new Map<string, PlayerProfile>();

export function profilePath(ref: PlayerRef): string {
  return `/api/players/profile?${new URLSearchParams(ref === 'me' ? { me: '1' } : { ...ref })}`;
}

export type ProfileAnswer = { kind: 'loading' } | { kind: 'here'; profile: PlayerProfile } | { kind: 'gone' } | { kind: 'unreachable' };

/** What you are to somebody by your own list, which is always newer than a profile. No two accounts share a name. */
export function relationTo(name: string, { friends, requests, asked }: Pick<SocialState, 'friends' | 'requests' | 'asked'>): { relation: Relation; id: string } | null {
  const rows = [['friend', friends], ['asks', requests], ['asked', asked]] as const;
  for (const [relation, people] of rows) {
    const row = people.find((p) => p.name === name);
    if (row) return { relation, id: row.id };
  }
  return null;
}

/** `turn`: asks again whenever it changes, for example when the two have become friends. */
export function useProfile(ref: PlayerRef, turn: unknown): ProfileAnswer {
  const path = profilePath(ref);
  const [answer, setAnswer] = useState<{ path: string; value: ProfileAnswer } | null>(null);
  useEffect(() => {
    const stop = new AbortController();
    void askServer(path, { signal: stop.signal }).then((a) => {
      if (stop.signal.aborted) return;
      if (a.kind === 'ok') {
        const { profile } = a.body as { profile: PlayerProfile };
        known.delete(path);
        known.set(path, profile);
        if (known.size > KEPT) known.delete(known.keys().next().value!);
        setAnswer({ path, value: { kind: 'here', profile } });
      } else setAnswer({ path, value: { kind: a.kind === 'refused' ? 'gone' : 'unreachable' } });
    });
    return () => stop.abort();
  }, [path, turn]);
  if (answer?.path === path) return answer.value;
  const before = known.get(path);
  return before ? { kind: 'here', profile: before } : { kind: 'loading' };
}
