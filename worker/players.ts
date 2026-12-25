/** Who somebody is that a player taps on, and what the player window says about them. */
import { getServerByName } from 'partyserver';
import type { D1Like } from '../party/persistence/ingest';
import { careerOf, rankPointsAbove, rankPointsOf } from '../party/social/persona';
import type { Seated } from '../party/table/model';
import { SEASON_CAST } from '../shared/competitive/seasonField';
import { leagueAt } from '../shared/competitive/seasonLeaderboard';
import type { PlayerProfile, PlayerRef } from '../shared/social/types';
import { FriendBook, keyOfPerson, relationOf, type FriendRow, type Person } from './friendBook';
import { D1HandShelf } from './handShelf';
import type { Main } from './index';
import { ROOM_CODE } from './partyGate';
import { D1SeasonBook } from './seasonBook';

export interface PlayersEnv {
  Main: DurableObjectNamespace<Main>;
  LEDGER_DB: D1Like;
}

interface Found {
  name: string;
  /** Null: nobody one can be friends with, a guest. */
  person: Person | null;
  here: PlayerProfile['here'];
  row: FriendRow | undefined;
}

const PLAYER_ID = /^[A-Za-z0-9-]{4,64}$/;

/** A reference as it came from outside. Null: not one of ours. */
export function readRef(raw: unknown): PlayerRef | null {
  if (raw === 'me') return raw;
  const { table, player, season, friend } = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  if (typeof table === 'string' && ROOM_CODE.test(table) && typeof player === 'string' && PLAYER_ID.test(player)) return { table, player };
  if (typeof season === 'string' && SEASON_CAST.includes(season)) return { season };
  if (typeof friend === 'string' && /^f_[A-Z0-9]{16}$/.test(friend)) return { friend };
  return null;
}

function personAt(seated: Seated, now: number): Person | null {
  if (seated.kind === 'account') return { kind: 'account', id: seated.accountId, name: seated.name };
  if (seated.kind !== 'simulated') return null;
  const rp = rankPointsOf(seated.name, now) ?? rankPointsAbove(seated.name, seated.rpFloor);
  return { kind: 'simulated', name: seated.name, rp };
}

/** `viewer`: account id, null for a guest. */
export async function findPlayer(env: PlayersEnv, ref: Exclude<PlayerRef, 'me'>, viewer: string | null, now: number): Promise<Found | null> {
  const rows = viewer ? await new FriendBook(env.LEDGER_DB).list(viewer, now) : [];
  if ('friend' in ref) {
    const row = rows.find((r) => r.id === ref.friend);
    return row ? { name: row.person.name, person: row.person, here: null, row } : null;
  }
  let found: Omit<Found, 'row'>;
  if ('season' in ref) found = { name: ref.season, person: { kind: 'simulated', name: ref.season, rp: rankPointsOf(ref.season, now) }, here: null };
  else {
    const room = (await getServerByName(env.Main as never, ref.table)) as unknown as Main;
    const seated = await room.whoIs(ref.player);
    if (!seated) return null;
    found = { name: seated.name, here: seated.here, person: personAt(seated, now) };
  }
  const key = found.person && keyOfPerson(found.person);
  return { ...found, row: rows.find((r) => keyOfPerson(r.person) === key) };
}

export async function profileOf(env: PlayersEnv, ref: PlayerRef, viewer: string | null, now: number): Promise<PlayerProfile | null> {
  /** `own`: the account asks about itself and gets what is only for its own eyes. */
  const ofAccount = async (id: string, own = false) => {
    const { rp, career, weeks } = await new D1SeasonBook(env.LEDGER_DB).career(id, now);
    return { rp, league: leagueAt(rp, now), career, ...(own ? { weeks, hands: await album(id) } : {}) };
  };
  const album = (id: string) => new D1HandShelf(env.LEDGER_DB).album(id);
  const nobody = { rp: null, league: null, career: null, relation: 'none', friendId: null } as const;
  if (ref === 'me') {
    if (!viewer) return null;
    const me = await env.LEDGER_DB.prepare('SELECT display_name AS name FROM players WHERE id = ?1').bind(viewer).first<{ name: string }>();
    return me && { ...nobody, name: me.name, kind: 'you', here: null, ...(await ofAccount(viewer, true)) };
  }
  const found = await findPlayer(env, ref, viewer, now);
  if (!found) return null;
  const { name, person, here, row } = found;
  if (!person) return { ...nobody, name, kind: 'guest', here };
  if (person.kind === 'account' && person.id === viewer) return { ...nobody, name, kind: 'you', here, ...(await ofAccount(viewer, true)) };
  const numbers = person.kind === 'account' ? await ofAccount(person.id) : { rp: person.rp ?? 0, league: leagueAt(person.rp, now), career: careerOf(person.name, now) };
  const relation = relationOf(row);
  return { name, kind: 'player', here, ...numbers, relation, friendId: row?.id ?? null, ...(relation === 'friend' ? { rivalry: row!.rivalry, hands: person.kind === 'account' ? await album(person.id) : [] } : {}) };
}
