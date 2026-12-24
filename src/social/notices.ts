/**
 * What pops up by itself while somebody is in the lobby or at a table: short lines about what just happened, and plates
 * that ask something. Kept outside the screens, so nothing is lost on the way from one to the other.
 */
import { useSyncExternalStore } from 'react';
import { social, useSocial, type Social } from './socialStore';
import type { FriendRequest, PartyInvite, SocialNote } from '../../shared/social/types';

export interface Line {
  key: number;
  note: SocialNote;
}

export interface Notices {
  lines: Line[];
  /** Asked while the page was open. Whatever waited before is shown in the list of friends. */
  requests: FriendRequest[];
  invites: PartyInvite[];
}

interface Kept {
  lines: readonly Line[];
  /** Ids that have been answered, put aside, or were there from the start. */
  aside: ReadonlySet<string>;
}

const MAX_LINES = 3;

export function createNotices(source: Pick<typeof social, 'get' | 'subscribe' | 'onNote'>) {
  let kept: Kept = { lines: [], aside: new Set() };
  let known = false;
  let count = 0;
  const listeners = new Set<() => void>();
  const set = (next: Partial<Kept>) => {
    kept = { ...kept, ...next };
    listeners.forEach((l) => l());
  };

  const look = () => {
    const { ready, requests } = source.get();
    if (ready && !known) set({ aside: new Set([...kept.aside, ...requests.map((r) => r.id)]) });
    known = ready;
  };
  source.subscribe(look);
  source.onNote((note) => set({ lines: [...kept.lines, { key: ++count, note }].slice(-MAX_LINES) }));

  return {
    get: () => kept,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    drop: (key: number) => set({ lines: kept.lines.filter((l) => l.key !== key) }),
    putAside: (id: string) => set({ aside: new Set([...kept.aside, id]) }),
  };
}

export function noticesOf({ requests, invites, party }: Pick<Social, 'requests' | 'invites' | 'party'>, { lines, aside }: Kept): Notices {
  // The way to a table is only offered while the party is there.
  return { lines: lines.filter(({ note }) => !note.table || note.table === party?.table), requests: requests.filter((r) => !aside.has(r.id)), invites: invites.filter((i) => !aside.has(i.id)) };
}

export const notices = createNotices(social);

export function useNotices(): Notices {
  return noticesOf(useSocial(), useSyncExternalStore(notices.subscribe, notices.get, notices.get));
}
