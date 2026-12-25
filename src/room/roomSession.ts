/** What this browser remembers about a table: who it is there, which seat it had, how it opened it. */
import type { TableSkinId } from '../../shared/cosmetics/loadout';
import { deviceStore, readObject, tabStore, type KeyValueStorage } from '../utils/browserStorage';

export const NAME_KEY = 'pokerclub:name';

export interface StoredSession {
  playerId: string;
  seatToken: string;
  name?: string;
  /** The seat to take again after a lost connection. Absent once the player got up. */
  seatIndex?: number;
}

const sessionKey = (room: string) => `pokerclub:session:${room}`;

export const loadSession = (room: string) =>
  readObject<StoredSession>(deviceStore, sessionKey(room), (s) => typeof s.playerId === 'string' && typeof s.seatToken === 'string');
export const saveSession = (room: string, s: StoredSession) => deviceStore.setItem(sessionKey(room), JSON.stringify(s));
export const clearSession = (room: string) => deviceStore.removeItem(sessionKey(room));

/** Keeps the identity but not the seat: a reconnect only watches. */
export function forgetSeat(room: string): void {
  const s = loadSession(room);
  if (s) saveSession(room, { playerId: s.playerId, seatToken: s.seatToken, name: s.name });
}

/** Room creation parameters passed to the server as query params on the creator's FIRST connect. */
export interface CreateParams {
  sb: number;
  bb: number;
  stack: number;
  timer: number;
  seats: number;
  pw?: string;
  visibility?: 'private' | 'public';
  /** Public table: the dealer chooses two or three cards before every hand. */
  threeCardRule?: boolean;
  /** Private table: shorter pauses between the hands. */
  fastPace?: boolean;
  /** Private table: an all-in may be dealt twice. */
  runTwice?: boolean;
  /** Private table: a tournament, minutes per level. */
  tournamentMin?: number;
  /** The table skin everybody there sees. Absent: the house table. */
  tableSkinId?: TableSkinId;
  /** Public table: key of the invite link (see `splitInviteCode`). */
  inviteKey?: string;
  /** Known to this browser alone: whoever brings it is the host, even when a friend sat down first. */
  creator: string;
}

const createKey = (room: string) => `pokerclub:create:${room}`;
const passwordKey = (room: string) => `pokerclub:pw:${room}`;

/** `lasting`: the table is for another day, its creator comes back in another tab. */
export const saveCreateParams = (room: string, p: CreateParams, lasting = false) => (lasting ? deviceStore : tabStore).setItem(createKey(room), JSON.stringify(p));
export const savePassword = (room: string, password: string) => tabStore.setItem(passwordKey(room), password);
export const clearPassword = (room: string) => tabStore.removeItem(passwordKey(room));

/** Query of a table connection: identity, password and, for its creator, the settings. */
export function connectQuery(room: string, inviteKey?: string): Record<string, string> {
  const q: Record<string, string> = {};
  const known = (store: KeyValueStorage) => readObject<CreateParams>(store, createKey(room), (c) => typeof c.sb === 'number' && typeof c.bb === 'number');
  const create = known(tabStore) ?? known(deviceStore);
  if (create) {
    q.sb = String(create.sb);
    q.bb = String(create.bb);
    q.stack = String(create.stack);
    q.timer = String(create.timer);
    q.seats = String(create.seats);
    if (create.visibility) q.vis = create.visibility;
    if (create.threeCardRule) q.three = '1';
    if (create.fastPace) q.fast = '1';
    if (create.runTwice) q.twice = '1';
    if (create.tournamentMin) q.turnier = String(create.tournamentMin);
    if (create.tableSkinId) q.skin = create.tableSkinId;
    if (create.creator) q.creator = create.creator;
  }
  const inv = create?.inviteKey ?? inviteKey;
  if (inv) q.inv = inv;
  const pw = create?.pw ?? tabStore.getItem(passwordKey(room));
  if (pw) q.pw = pw;
  const session = loadSession(room);
  if (session) {
    q.pid = session.playerId;
    q.token = session.seatToken;
  }
  return q;
}
