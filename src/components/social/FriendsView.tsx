import type { ReactNode } from 'react';
import { getRank } from '../../../shared/competitive/tiers';
import type { Navigate } from '../../hooks/useRoute';
import { watchFriend } from '../../hooks/useSocialLink';
import type { OpenPlayer } from '../../social/openPlayer';
import { social, useSocial, type KnownFriend, type Social, type SocialProblem } from '../../social/socialStore';
import type { Friend, FriendRequest, PartyInvite, PlayerRef } from '../../../shared/social/types';
import { inviteText, presenceLight, sortFriends, stateWord } from '../../social/socialWords';
import { fmtInt } from '../../../shared/utils/format';
import { Emblem } from '../competitive/CompIcon';
import Qty from '../lobby/Qty';
import { useAcceptInvite, useAsk } from './FriendActions';
import PartyPanel from './PartyPanel';
import PlayerName from './PlayerName';

interface Props {
  navigate: Navigate;
  onOpenPlayer: (player: OpenPlayer) => void;
  onRanking: () => void;
}

type OpenRow = (id: string, who: PlayerRef, name: string, from: Element) => void;

function League({ rp, league }: Pick<Friend, 'rp' | 'league'>) {
  const rank = league && getRank(league);
  if (!rank) return <span className="friend-league">Noch ohne Rang</span>;
  return (
    <span className="friend-league">
      <Emblem src={rank.iconPath} size={18} />
      {rank.name}
      <Qty value={fmtInt(rp ?? 0)} unit="RP" />
    </span>
  );
}

interface RowProps extends Pick<Friend, 'id' | 'name' | 'rp' | 'league'> {
  sub: ReactNode;
  /** Missing: there is no window to open yet. */
  onOpen?: OpenRow;
  /** Gets the state of its own row: one request at a time. */
  children: (ask: (what: () => Promise<SocialProblem | null>) => void, busy: boolean) => ReactNode;
}

/** One person per line: name and what they are up to, their league, what you can do. The line opens their window. */
function Row({ id, name, rp, league, sub, onOpen, children }: RowProps) {
  const { busy, problem, run } = useAsk(name);
  return (
    <li className="friend-row" data-qa="friend-row">
      <span className="friend-who">
        <PlayerName name={name} className="friend-name" onOpen={onOpen && ((from) => onOpen(id, { friend: id }, name, from))} />
        {problem ? (
          <span className="friend-sub is-problem" role="alert">
            {problem}
          </span>
        ) : (
          <span className="friend-sub">{sub}</span>
        )}
      </span>
      <League rp={rp} league={league} />
      <span className="friend-do">{children((what) => void run(what), busy)}</span>
    </li>
  );
}

function FriendRow({ friend: f, state, navigate, onOpen }: { friend: KnownFriend; state: Social; navigate: Navigate; onOpen: OpenRow }) {
  const asked = f.inParty && state.party?.members.some((m) => m.name === f.name && m.asked);
  const free = f.presence !== 'table' && !f.busy && !f.inParty;
  const sub = f.fresh ? (
    'Jetzt befreundet'
  ) : (
    <>
      <span className={presenceLight(f)} aria-hidden />
      {stateWord(f)}
    </>
  );
  return (
    <Row id={f.id} name={f.name} rp={f.rp} league={f.league} sub={sub} onOpen={onOpen}>
      {(ask, busy) =>
        f.fresh ? null : f.plays ? (
          <button type="button" className="friend-btn is-quiet" data-qa="row-watch" disabled={busy} onClick={() => ask(() => watchFriend(f.id, navigate))}>
            Zuschauen
          </button>
        ) : f.inParty ? (
          <span className="friend-state">{asked ? 'Eingeladen' : 'In der Party'}</span>
        ) : (
          free && (
            <>
              <button type="button" className="friend-btn is-quiet friend-duel" data-qa="row-duel" disabled={busy} title="Eins gegen eins an einem eigenen Tisch" onClick={() => ask(() => social.invite(f.id, { duel: true }))}>
                Herausfordern
              </button>
              <button type="button" className={`friend-btn ${f.presence === 'offline' ? 'is-quiet' : 'is-tint'}`} data-qa="row-invite" disabled={busy} onClick={() => ask(() => social.invite(f.id))}>
                Einladen
              </button>
            </>
          )
        )
      }
    </Row>
  );
}

function RequestRow({ request: r, onOpen }: { request: FriendRequest; onOpen: OpenRow }) {
  return (
    <Row id={r.id} name={r.name} rp={r.rp} league={r.league} sub="Neue Anfrage" onOpen={onOpen}>
      {(ask, busy) => (
        <>
          <button type="button" className="friend-btn is-quiet" data-qa="row-no" disabled={busy} onClick={() => ask(() => social.answerFriend(r.id, false))}>
            Ablehnen
          </button>
          <button type="button" className="friend-btn" data-qa="row-yes" disabled={busy} onClick={() => ask(() => social.answerFriend(r.id, true))}>
            Annehmen
          </button>
        </>
      )}
    </Row>
  );
}

function InviteRow({ invite, navigate }: { invite: PartyInvite; navigate: Navigate }) {
  const { busy, problem, answer } = useAcceptInvite(invite, navigate);
  return (
    <li className="friend-row is-invite" data-qa="invite-row">
      <span className="friend-who">
        <span className="friend-name">{invite.duel ? 'Herausforderung' : 'Einladung'}</span>
        <span className={`friend-sub${problem ? ' is-problem' : ''}`}>{problem ?? inviteText(invite)}</span>
      </span>
      <span className="friend-do">
        <button type="button" className="friend-btn is-quiet" disabled={busy} onClick={() => answer(false)}>
          Ablehnen
        </button>
        <button type="button" className="friend-btn" data-qa="invite-yes" disabled={busy} onClick={() => answer(true)}>
          Annehmen
        </button>
      </span>
    </li>
  );
}

/** Lines in the shape of a friend, while the list is on its way. */
function Waiting() {
  return (
    <ul className="friends-group" aria-busy="true" aria-label="Freunde werden geladen">
      {[0, 1, 2].map((i) => (
        <li key={i} className="friend-row friend-wait" aria-hidden="true">
          <span className="friend-who">
            <span className="friend-bar" />
            <span className="friend-bar is-short" />
          </span>
          <span className="friend-league">
            <span className="friend-bar" />
          </span>
          <span className="friend-do">
            <span className="friend-bar is-key" />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Friends: who asks something, who is around, and the party beside them. */
export default function FriendsView({ navigate, onOpenPlayer, onRanking }: Props) {
  const state = useSocial();
  const { ready, failed, friends, requests, asked, invites, party } = state;
  const around = friends.filter((f) => f.presence !== 'offline').length;
  const open: OpenRow = (id, who, name, from) => onOpenPlayer({ id, who, name, anchor: from.getBoundingClientRect() });
  const alone = ready && !friends.length && !requests.length && !asked.length && !invites.length;

  return (
    <section className="lc-sheet friends" data-qa="friends" aria-label="Freunde">
      <header className="lc-sheet-head">
        <div className="lc-sheet-heading">
          <h2 className="lc-sheet-title">Freunde</h2>
          <div className="lc-board-line">
            <p className="lc-sheet-sub">
              {friends.length > 0 ? (
                <>
                  <span className="lc-num">{around}</span> von <span className="lc-num">{friends.length}</span> online
                </>
              ) : ready ? (
                'Noch niemand auf deiner Liste'
              ) : failed ? (
                'Nicht geladen'
              ) : (
                'Wird geladen'
              )}
            </p>
            <button type="button" className="friend-btn is-quiet is-chip" data-qa="my-numbers" data-opens-player="" onClick={(e) => open('me', 'me', 'Du', e.currentTarget)}>
              Meine Zahlen
            </button>
          </div>
        </div>
      </header>
      <div className="lc-read">
        <div className="friends-body">
          <div className="friends-list">
            {!ready &&
              (failed ? (
                <div className="friends-empty">
                  <p role="alert">Die Freundesliste lässt sich gerade nicht laden.</p>
                  <button type="button" className="lc-ghost" data-qa="friends-retry" onClick={() => void social.retry()}>
                    Erneut versuchen
                  </button>
                </div>
              ) : (
                <Waiting />
              ))}
            {alone && (
              <div className="friends-empty">
                <p>Tippe am Tisch oder in der Rangliste auf einen Namen, um dich anzufreunden.</p>
                <button type="button" className="lc-ghost" onClick={onRanking}>
                  Zur Rangliste
                </button>
              </div>
            )}
            {(invites.length > 0 || requests.length > 0) && (
              <ul className="friends-group" aria-label="Wartet auf dich">
                {invites.map((i) => <InviteRow key={i.id} invite={i} navigate={navigate} />)}
                {requests.map((r) => <RequestRow key={r.id} request={r} onOpen={open} />)}
              </ul>
            )}
            {friends.length > 0 && (
              <ul className="friends-group" aria-label="Freunde">
                {sortFriends(friends).map((f) => <FriendRow key={f.id} friend={f} state={state} navigate={navigate} onOpen={open} />)}
              </ul>
            )}
            {asked.length > 0 && (
              <ul className="friends-group" aria-label="Gesendete Anfragen">
                {asked.map((r) => (
                  <Row key={r.id || r.name} id={r.id} name={r.name} rp={r.rp} league={r.league} sub="Anfrage gesendet" onOpen={r.id ? open : undefined}>
                    {(ask, busy) => (
                      // Without an id the request is still on its way to the server.
                      <button type="button" className="friend-btn is-quiet" disabled={busy || !r.id} onClick={() => ask(() => social.removeFriend(r.id))}>
                        Zurückziehen
                      </button>
                    )}
                  </Row>
                ))}
              </ul>
            )}
          </div>
          {(friends.length > 0 || party) && <PartyPanel party={party} navigate={navigate} />}
        </div>
      </div>
    </section>
  );
}
