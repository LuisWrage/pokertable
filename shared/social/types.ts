/** What the server says about players, friends and parties. Shared by both sides. */
import type { RankId } from '../competitive/tiers';
import type { AlbumHand } from '../replay/sharedHand';
import type { Career } from './career';
import type { TwoWeeks } from './weeks';
import type { Rivalry } from './rivalry';

/** `online`: around and free. `table`: sits in a round right now. */
export type Presence = 'online' | 'table' | 'offline';

/** The table somebody sits at. Friends may look on at both, a free seat is theirs only at an `open` one. `ranked`: Competitive. */
export type Plays = 'open' | 'ranked';

/** `asked`: you did, no answer yet. `asks`: they did. */
export type Relation = 'none' | 'asked' | 'asks' | 'friend' | 'refused';

/** Whom a player window is about. */
export type PlayerRef =
  | { table: string; player: string }
  | { season: string }
  | { friend: string }
  | 'me';

export interface PlayerProfile {
  name: string;
  /** `you` and `player` have an account and with it numbers, `guest` plays without one. */
  kind: 'you' | 'player' | 'guest';
  /** RP of this season, null for a guest. */
  rp: number | null;
  /** What the server makes of the RP: Meister also needs a place among the best of the Rangliste. */
  league: RankId | null;
  career: Career | null;
  /** Hands of this visit at the table the window was opened at. */
  here: { hands: number; won: number } | null;
  relation: Relation;
  /** Your row about them, once there is one: the key for everything you can do with a friend. */
  friendId: string | null;
  /** Hands they shared, newest first. Only for themselves and their friends. */
  hands?: AlbumHand[];
  /** How it stands between you and a friend. */
  rivalry?: Rivalry;
  /** Your own last two weeks. Nobody else gets them. */
  weeks?: TwoWeeks | null;
}

export interface Friend {
  id: string;
  name: string;
  rp: number;
  /** What the server makes of the RP: Meister also needs a place among the best of the Rangliste. */
  league: RankId | null;
  presence: Presence;
  /** Null: at no table, or at one that is nobody else's business. */
  plays: Plays | null;
  /** Said no to an invitation a moment ago. */
  busy: boolean;
  /** In your party already, or invited to it. */
  inParty: boolean;
}

/** Somebody who asked you, or whom you asked. */
export interface FriendRequest {
  id: string;
  name: string;
  rp: number;
  /** What the server makes of the RP: Meister also needs a place among the best of the Rangliste. */
  league: RankId | null;
}

interface PartyMember {
  id: string;
  name: string;
  you: boolean;
  leader: boolean;
  /** Invited, no answer yet. */
  asked: boolean;
}

export interface Party {
  members: PartyMember[];
  /** You pick the table. */
  leads: boolean;
  /** Code of the table the party plays at. Null: still in the lobby. */
  table: string | null;
  /** A challenge: two people, one table of their own as soon as the other one says yes. */
  duel: boolean;
}

export interface PartyInvite {
  id: string;
  from: string;
  /** Everybody in the party, `from` included. */
  names: string[];
  table: string | null;
  duel: boolean;
}

export interface SocialState {
  friends: Friend[];
  /** Waiting for your answer. */
  requests: FriendRequest[];
  /** Waiting for theirs. */
  asked: FriendRequest[];
  party: Party | null;
  invites: PartyInvite[];
}

export const NOBODY: SocialState = { friends: [], requests: [], asked: [], party: null, invites: [] };

/** Something that just happened, for a short line on the screen. */
export interface SocialNote {
  kind: 'friend-yes' | 'friend-no' | 'party-yes' | 'party-no' | 'party-left' | 'party-table';
  name: string;
  /** `party-table`: where the party goes. */
  table?: string;
}

/** Messages of the live connection (/api/social/live). */
export type SocialPush = { type: 'state'; state: SocialState } | { type: 'note'; note: SocialNote };
/** Why the server closes the live connection. `askAgain`: come back if you are still signed in. */
export const SOCIAL_CLOSED = { madeRoom: 4001, askAgain: 4002, gone: 4401 } as const;
/** The browser says where it is. `table`: code of the table the player sits at, absent while they only look on. */
export type SocialHello = { type: 'place'; place: 'lobby' | 'table'; table?: string };
