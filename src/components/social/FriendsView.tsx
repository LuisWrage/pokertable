import type { ReactNode } from 'react';
import { getRank } from '../../../shared/competitive/tiers';
import type { Navigate } from '../../hooks/useRoute';
import { watchFriend } from '../../hooks/useSocialLink';
import type { OpenPlayer } from '../../social/openPlayer';
import { social, useSocial, type Social, type SocialProblem } from '../../social/socialStore';
import type { Friend, FriendRequest, PartyInvite, PlayerRef } from '../../../shared/social/types';
import { inviteText, isHere, sortFriends, stateWord } from '../../social/socialWords';
import { rimOf } from '../../../shared/challenges/keepsakes';
import { stoolSrc } from '../../../shared/cosmetics/loadout';
import { fmtInt } from '../../../shared/utils/format';
import Avatar from '../ui/Avatar';
import Button from '../ui/Button';
import EmptyState from '../ui/EmptyState';
import Skeleton from '../ui/Skeleton';
import Tag from '../ui/Tag';
import { useAsk } from './FriendActions';
import PartyPanel from './PartyPanel';
import PlayerName from './PlayerName';
import { useAcceptInvite } from './SocialNotices';

interface Props {
  navigate: Navigate;
  onOpenPlayer: (player: OpenPlayer) => void;
  onRanking: () => void;
}

type OpenRow = (id: string, who: PlayerRef, name: string, from: Element) => void;

/** "Gold, 1.180 RP" */
const leagueText = ({ rp, league }: Pick<Friend, 'rp' | 'league'>) => (league ? `${getRank(league).name}, ${fmtInt(rp ?? 0)} RP` : 'Noch ohne Liga');

interface RowProps extends Pick<Friend, 'id' | 'name' | 'rp' | 'league'> {
  /** What they are up to. */
  sub: ReactNode;
  here?: boolean;
  /** They ask you something: the line is handed to you on ivory. */
  asks?: boolean;
  onOpen: OpenRow;
  /** Gets the state of its own row: one request at a time. */
  children: (ask: (what: () => Promise<SocialProblem | null>) => void, busy: boolean) => ReactNode;
}

/** One person per line: who, what they are up to and their league, what you can do. The line opens their window. */
function Row({ id, name, rp, league, sub, here, asks, onOpen, children }: RowProps) {
  const { busy, problem, run } = useAsk(name);
  return (
    <li className={`ui-row friend-row${asks ? ' is-asking on-ivory' : ''}`} data-qa="friend-row">
      <Avatar name={name} rim={league ? stoolSrc(rimOf(league)) : undefined} here={here} />
      <span className="ui-row-text">
        <PlayerName name={name} className="ui-row-name" onOpen={(from) => onOpen(id, { friend: id }, name, from)} />
        {problem ? (
          <span className="friend-note is-problem" role="alert">
            {problem}
          </span>
        ) : (
          <span className="friend-note">
            <span>{sub}</span>
            <span className="friend-league">{leagueText({ rp, league })}</span>
          </span>
        )}
      </span>
      <span className="friend-do">{children((what) => void run(what), busy)}</span>
    </li>
  );
}

function FriendRow({ friend: f, state, navigate, onOpen }: { friend: Friend; state: Social; navigate: Navigate; onOpen: OpenRow }) {
  const asked = f.inParty && state.party?.members.some((m) => m.name === f.name && m.asked);
  const free = f.presence !== 'table' && !f.busy && !f.inParty;
  return (
    <Row id={f.id} name={f.name} rp={f.rp} league={f.league} sub={<span className={`presence is-${f.busy ? 'busy' : f.presence}`}>{stateWord(f)}</span>} here={isHere(f)} onOpen={onOpen}>
      {(ask, busy) =>
        f.plays ? (
          <Button kind="friend" size="s" icon="eye" data-qa="row-watch" aria-label={`Zuschauen: ${f.name}`} aria-disabled={busy} onClick={() => ask(() => watchFriend(f.id, navigate))}>
            Zuschauen
          </Button>
        ) : f.inParty ? (
          asked ? <Tag icon="clock">Eingeladen</Tag> : <Tag tone="good" icon="check">In der Party</Tag>
        ) : (
          free && (
            <>
              <Button kind="quiet" size="s" className="friend-duel" data-qa="row-duel" aria-label={`Herausfordern: ${f.name}`} aria-disabled={busy} title="Eins gegen eins an einem eigenen Tisch" onClick={() => ask(() => social.invite(f.id, { duel: true }))}>
                Herausfordern
              </Button>
              <Button kind="friend" size="s" data-qa="row-invite" aria-label={`Einladen: ${f.name}`} aria-disabled={busy} onClick={() => ask(() => social.invite(f.id))}>
                Einladen
              </Button>
            </>
          )
        )
      }
    </Row>
  );
}

function RequestRow({ request: r, onOpen }: { request: FriendRequest; onOpen: OpenRow }) {
  return (
    <Row id={r.id} name={r.name} rp={r.rp} league={r.league} sub="Möchte mit dir befreundet sein" asks onOpen={onOpen}>
      {(ask, busy) => (
        <>
          <Button kind="friend" size="s" icon="check" data-qa="row-yes" aria-label={`Annehmen: ${r.name}`} aria-disabled={busy} onClick={() => ask(() => social.answerFriend(r.id, true))}>
            Annehmen
          </Button>
          <Button kind="quiet" size="s" data-qa="row-no" aria-label={`Ablehnen: ${r.name}`} aria-disabled={busy} onClick={() => ask(() => social.answerFriend(r.id, false))}>
            Ablehnen
          </Button>
        </>
      )}
    </Row>
  );
}

function InviteRow({ invite, navigate }: { invite: PartyInvite; navigate: Navigate }) {
  const { busy, problem, answer } = useAcceptInvite(invite, navigate);
  const what = invite.duel ? 'Herausforderung' : 'Einladung';
  return (
    <li className="ui-row friend-row is-asking on-ivory" data-qa="invite-row">
      <Avatar name={invite.from} here />
      <span className="ui-row-text">
        <span className="ui-row-name">{what}</span>
        <span className={`friend-note${problem ? ' is-problem' : ''}`}>{problem ?? inviteText(invite)}</span>
      </span>
      <span className="friend-do">
        <Button kind="friend" size="s" icon="check" data-qa="invite-yes" aria-label={`Annehmen: ${what} von ${invite.from}`} aria-disabled={busy} onClick={() => answer(true)}>
          Annehmen
        </Button>
        <Button kind="quiet" size="s" aria-label={`Ablehnen: ${what} von ${invite.from}`} aria-disabled={busy} onClick={() => answer(false)}>
          Ablehnen
        </Button>
      </span>
    </li>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="friends-group" aria-label={title}>
      <h2 className="ui-heading">{title}</h2>
      <ul>{children}</ul>
    </section>
  );
}

/** The list while it is on its way: the same group, the same lines, the same buttons. */
function Waiting() {
  return (
    <div className="friends-group" role="status" aria-label="Freunde werden geladen">
      <p className="ui-heading">
        <Skeleton w="132px" />
      </p>
      <ul aria-hidden="true">
        {[42, 30, 48, 36, 40].map((name) => (
          <li key={name} className="ui-row friend-row">
            <Skeleton shape="round" />
            <span className="ui-row-text">
              <Skeleton w={`${name}%`} />
              <Skeleton w={`${name + 18}%`} />
            </span>
            <span className="friend-do">
              <Skeleton shape="key" w="96px" />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Friends: who asks something, who is around, and the party beside them. */
export default function FriendsView({ navigate, onOpenPlayer, onRanking }: Props) {
  const state = useSocial();
  const { ready, friends, requests, asked, invites, party } = state;
  const around = friends.filter((f) => f.presence !== 'offline').length;
  const open: OpenRow = (id, who, name, from) => onOpenPlayer({ id, who, name, anchor: from.getBoundingClientRect() });
  const waiting = invites.length > 0 || requests.length > 0;
  const alone = ready && !waiting && !friends.length && !asked.length;

  return (
    <section className="lc-sheet friends" data-qa="friends" aria-label="Freunde" aria-busy={!ready}>
      <header className="lc-sheet-head friends-head">
        <h1 className="lc-sheet-title">Freunde</h1>
        <p className="lc-sheet-sub num">
          {!ready ? <Skeleton w="104px" /> : friends.length > 0 ? `${around} von ${friends.length} online` : 'Noch niemand auf deiner Liste'}
        </p>
        <Button kind="text" icon="person" className="friends-numbers" data-qa="my-numbers" data-opens-player="" onClick={(e) => open('me', 'me', 'Du', e.currentTarget)}>
          Meine Zahlen
        </Button>
      </header>
      <div className="friends-body">
        <div className="friends-list">
          {!ready && <Waiting />}
          {alone && (
            <EmptyState
              mark="cards"
              title="Hier stehen bald deine Freunde"
              action={
                <Button kind="main" onClick={onRanking}>
                  Zur Rangliste
                </Button>
              }
            >
              Tippe am Tisch oder in der Rangliste auf einen Namen und frag, ob ihr Freunde sein wollt.
            </EmptyState>
          )}
          {waiting && (
            <Group title="Wartet auf dich">
              {invites.map((i) => <InviteRow key={i.id} invite={i} navigate={navigate} />)}
              {requests.map((r) => <RequestRow key={r.id} request={r} onOpen={open} />)}
            </Group>
          )}
          {friends.length > 0 && (
            <Group title="Deine Freunde">
              {sortFriends(friends).map((f) => <FriendRow key={f.id} friend={f} state={state} navigate={navigate} onOpen={open} />)}
            </Group>
          )}
          {asked.length > 0 && (
            <Group title="Deine Anfragen">
              {asked.map((r) => (
                <Row key={r.id} id={r.id} name={r.name} rp={r.rp} league={r.league} sub="Anfrage gesendet" onOpen={open}>
                  {(ask, busy) => (
                    <Button kind="quiet" size="s" aria-label={`Zurückziehen: Anfrage an ${r.name}`} aria-disabled={busy} onClick={() => ask(() => social.removeFriend(r.id))}>
                      Zurückziehen
                    </Button>
                  )}
                </Row>
              ))}
            </Group>
          )}
        </div>
        <PartyPanel party={party} navigate={navigate} />
      </div>
    </section>
  );
}
