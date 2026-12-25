/**
 * Parties: friends who go to a table together. Pure state without I/O; the hub (worker/socialHub.ts) tells it what
 * happens, keeps it and carries out what comes out of it (`drain`).
 *
 * The leader, always the first member, picks the table. An account is in one party at a time. Simulated players are
 * members like everybody else, except that their answer is drawn when they are asked.
 */
import { randomCode } from '../../shared/utils/randomCode';
import type { Party, PartyInvite, SocialNote } from '../../shared/social/types';

export const MAX_PARTY = 6;
/** A person has this long to answer. */
export const INVITE_MS = 2 * 60_000;
/** Somebody who is not on the site first has to see the notification. */
export const CALL_MS = 10 * 60_000;
/** Whoever is away from the site for longer is out. */
export const AWAY_MS = 5 * 60_000;

export interface Joiner {
  /** Account id, or `sim:<name key>`. */
  key: string;
  name: string;
  simulated: boolean;
}

interface Member extends Joiner {
  id: string;
  /** No answer yet: until when it counts. `yes` only for a simulated player who is around: they answer at that moment. */
  asked: { by: string; until: number; yes?: boolean } | null;
  /** A person without a page open, since when. A simulated player in the lobby: until when they wait for a table. */
  since: number | null;
}

export interface PartyRecord {
  id: string;
  members: Member[];
  /** Code of the table, with the invite key if it has one. */
  table: string | null;
  /** One against one. Ends as soon as somebody else is invited. */
  duel: boolean;
}

export interface PartyEvents {
  notes: Array<{ to: string; note: SocialNote }>;
  /** Who said no to whom, or did not answer. */
  refused: Array<{ by: string; to: string }>;
  /** Simulated players who are free again. */
  left: Array<{ party: string; name: string; table: string | null }>;
  /** Simulated players who go to a table, from the lobby or from the table before. */
  goes: Array<{ party: string; name: string; from: string | null; to: string }>;
}

const nothing = (): PartyEvents => ({ notes: [], refused: [], left: [], goes: [] });

export type InviteResult = 'asked' | 'already' | 'full';

export interface InviteOptions {
  /** Of a simulated player, drawn by the caller. */
  answer?: { at: number; yes: boolean };
  /** How long the invitation counts. */
  patience?: number;
  /** Of the party, from `idFor`. */
  id?: string;
  duel?: boolean;
}

export class Parties {
  private readonly parties: Map<string, PartyRecord>;
  private events = nothing();

  constructor(saved: readonly PartyRecord[] = [], private readonly random: () => number = Math.random) {
    this.parties = new Map(saved.map((p) => [p.id, p]));
  }

  records(): PartyRecord[] {
    return [...this.parties.values()];
  }

  /** What has to be done since the last call. */
  drain(): PartyEvents {
    const { events } = this;
    this.events = nothing();
    return events;
  }

  /** The party somebody is in. An invitation alone does not count. */
  of(key: string): PartyRecord | null {
    return this.records().find((p) => p.members.some((m) => m.key === key && !m.asked)) ?? null;
  }

  /** The party `invite` will use: the one somebody is in or a new one. */
  idFor(key: string): string {
    return this.of(key)?.id ?? `PARTY-${randomCode(10)}`;
  }

  invite(from: Joiner, who: Joiner, now: number, { answer, patience = INVITE_MS, id = this.idFor(from.key), duel = false }: InviteOptions = {}): InviteResult {
    const party: PartyRecord = this.of(from.key) ?? { id, members: [{ ...from, id: randomCode(8), asked: null, since: null }], table: null, duel };
    if (party.members.some((m) => m.key === who.key)) return 'already';
    if (party.members.length >= MAX_PARTY) return 'full';
    this.parties.set(party.id, party);
    party.duel &&= party.members.length === 1;
    party.members.push({ ...who, id: randomCode(8), since: null, asked: { by: from.key, until: answer?.at ?? now + patience, ...(answer ? { yes: answer.yes } : {}) } });
    return 'asked';
  }

  /** False: the invitation is gone. */
  answer(key: string, partyId: string, yes: boolean, now: number): boolean {
    const party = this.parties.get(partyId);
    const member = party?.members.find((m) => m.key === key && m.asked);
    if (!party || !member) return false;
    if (yes) this.leave(key);
    this.decide(party, member, yes, now);
    return true;
  }

  private decide(party: PartyRecord, member: Member, yes: boolean, now: number): void {
    this.events.notes.push({ to: member.asked!.by, note: { kind: yes ? 'party-yes' : 'party-no', name: member.name } });
    if (!yes) {
      this.events.refused.push({ by: member.key, to: member.asked!.by });
      return this.takeOut(party, member);
    }
    member.asked = null;
    if (!member.simulated) return;
    if (party.table) this.events.goes.push({ party: party.id, name: member.name, from: null, to: party.table });
    else member.since = this.waitsUntil(now);
  }

  /** Nobody waits in the lobby for ever. */
  private waitsUntil(now: number): number {
    return now + (9 + this.random() * 7) * 60_000;
  }

  leave(key: string): void {
    const party = this.of(key);
    const member = party?.members.find((m) => m.key === key);
    if (!party || !member) return;
    this.takeOut(party, member);
    this.tell(party, { kind: 'party-left', name: member.name });
  }

  /** The leader takes an invitation back or somebody out. */
  drop(leader: string, memberId: string): boolean {
    const party = this.of(leader);
    const member = party?.members.find((m) => m.id === memberId);
    if (!party || !member || party.members[0].key !== leader || member.key === leader) return false;
    this.takeOut(party, member);
    return true;
  }

  /** The leader sits down at a table: everybody else follows. */
  go(leader: string, table: string): boolean {
    const party = this.of(leader);
    if (!party || party.members[0].key !== leader) return false;
    if (party.table === table) return true;
    const from = party.table;
    party.table = table;
    for (const m of party.members) {
      if (m.asked) continue;
      if (m.simulated) {
        m.since = null;
        this.events.goes.push({ party: party.id, name: m.name, from, to: table });
      } else if (m.key !== leader) this.events.notes.push({ to: m.key, note: { kind: 'party-table', name: party.members[0].name, table } });
    }
    return true;
  }

  /** `here`: has a page open. `sits`: this simulated player still has a chair at the table of the party. */
  tick(now: number, here: (key: string) => boolean, sits: (name: string, table: string) => boolean): void {
    for (const party of this.records()) {
      for (const m of [...party.members]) {
        if (m.asked) {
          if (m.asked.until <= now) this.decide(party, m, m.asked.yes ?? false, now);
        } else if (m.simulated) {
          const gone = party.table ? !sits(m.name, party.table) : m.since !== null && m.since <= now;
          if (!gone) continue;
          this.takeOut(party, m);
          this.tell(party, { kind: 'party-left', name: m.name });
        } else if (here(m.key)) m.since = null;
        else {
          m.since ??= now;
          if (now - m.since >= AWAY_MS) this.leave(m.key);
        }
      }
    }
  }

  /** When `tick` has something to do next. */
  nextAt(): number | null {
    const times = this.records().flatMap((p) => p.members.flatMap((m) => {
      if (m.asked) return [m.asked.until];
      if (m.since === null) return [];
      return [m.simulated ? m.since : m.since + AWAY_MS];
    }));
    return times.length ? Math.min(...times) : null;
  }

  private tell(party: PartyRecord, note: SocialNote): void {
    for (const m of party.members) if (!m.simulated && !m.asked) this.events.notes.push({ to: m.key, note });
  }

  private takeOut(party: PartyRecord, member: Member): void {
    party.members = party.members.filter((m) => m !== member);
    if (member.simulated) this.events.left.push({ party: party.id, name: member.name, table: member.asked ? null : party.table });
    // A person leads, and somebody alone is no party.
    const next = party.members.findIndex((m) => !m.simulated && !m.asked);
    if (next > 0) party.members.unshift(...party.members.splice(next, 1));
    if (next >= 0 && party.members.length > 1) return;
    this.parties.delete(party.id);
    for (const m of party.members) if (m.simulated) this.events.left.push({ party: party.id, name: m.name, table: m.asked ? null : party.table });
  }

  viewFor(key: string): Party | null {
    const party = this.of(key);
    if (!party) return null;
    const leader = party.members[0];
    return {
      leads: leader.key === key,
      table: party.table,
      duel: party.duel,
      members: party.members.map((m) => ({ id: m.id, name: m.name, you: m.key === key, leader: m === leader, asked: m.asked !== null })),
    };
  }

  invitesFor(key: string): PartyInvite[] {
    return this.records().flatMap((p) => {
      const asked = p.members.find((m) => m.key === key && m.asked)?.asked;
      const from = asked && p.members.find((m) => m.key === asked.by);
      return from ? [{ id: p.id, from: from.name, names: p.members.filter((m) => !m.asked).map((m) => m.name), table: p.table, duel: p.duel }] : [];
    });
  }

  /** The account is deleted. */
  forget(key: string): void {
    this.leave(key);
    for (const p of this.records()) {
      const m = p.members.find((x) => x.key === key);
      if (m) this.takeOut(p, m);
    }
  }
}
