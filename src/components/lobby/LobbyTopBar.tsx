import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent } from 'react';
import { EMBLEM_SRC } from '../../../shared/config/assets';
import type { SeasonRank } from '../../../shared/competitive/tiers';
import { fmtInt } from '../../../shared/utils/format';
import Button from '../ui/Button';
import Field from '../ui/Field';
import Icon from '../ui/Icon';
import Nav from '../ui/Nav';
import Skeleton from '../ui/Skeleton';
import { LOBBY_VIEWS, MAX_PLAYER_NAME, type LobbyView } from './lobbyState';
import Qty from './Qty';

interface Props {
  view: LobbyView;
  onNavigate: (view: LobbyView) => void;
  /** Chips for the Competitive tables. */
  bankroll: number;
  rank: SeasonRank;
  /** Ranking Points of the account, null for a guest: without an account there are none, so none are shown. */
  rp: number | null;
  name: string;
  /** Receives the raw edit; the lobby cleans it and saves it for Casual and Competitive at once. */
  onCommitName: (raw: string) => void;
  /** Counts up whenever something else needs the name (e.g. "Platz nehmen" without one): opens the inline edit. */
  editRequest?: number;
  /** Opens in edit mode (first paint); mainly for tests. */
  initialEditing?: boolean;
  /** Nobody knows yet who is there: friends, RP and account keep their places free, so nothing moves when they come. */
  waiting?: boolean;
  /** Account word at the end of the line: 'Anmelden' for a guest, 'Konto' when signed in, absent while accounts are off. */
  accountLabel?: string | null;
  /** Friends who are around, and whether somebody waits for an answer. Absent while accounts are off. */
  friends?: { online: number; waiting: boolean } | null;
  /** Destinations that need an account first: quieter and with a lock, they still open and say so. */
  lockedView?: LobbyView | null;
}

/**
 * The head of the lobby: club mark, the five destinations as one groove, friends, chips, name with RP, account. Every
 * number carries its unit at every size ("4.940 Chips", "96 RP"). A tap on the name turns it into a field (Enter / blur
 * saves, Escape cancels).
 */
export default function LobbyTopBar({ view, onNavigate, bankroll, rank, rp, name, onCommitName, editRequest = 0, initialEditing = false, waiting = false, accountLabel = null, friends = null, lockedView = null }: Props) {
  const [editing, setEditing] = useState(initialEditing);
  const [draft, setDraft] = useState(name);
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelled = useRef(false);

  const openEdit = () => {
    cancelled.current = false;
    setDraft(name);
    setEditing(true);
  };

  /** Only the request counter opens the edit; `name` is read at that moment. */
  const onRequest = useEffectEvent(openEdit);
  useEffect(() => {
    if (editRequest > 0) onRequest();
  }, [editRequest]);

  useEffect(() => {
    if (!editing) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [editing]);

  const commit = () => {
    if (!cancelled.current) onCommitName(draft);
    setEditing(false);
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      cancelled.current = true;
      e.currentTarget.blur();
    }
  };

  return (
    <header className={`lc-top${editing ? ' is-editing' : ''}`} data-qa="lobby-top">
      <div className="lc-brand">
        <img className="lc-brand-mark" src={EMBLEM_SRC} width={40} height={40} alt="" draggable={false} />
        <span className="lc-brand-name">Poker Club</span>
      </div>

      <Nav
        className="lc-nav"
        label="Lobby"
        value={view}
        onChange={onNavigate}
        items={LOBBY_VIEWS.map((v) => ({
          value: v.id,
          qa: `mode-${v.id}`,
          className: `lc-nav-item${v.id === lockedView ? ' is-locked' : ''}`,
          label:
            v.id === lockedView ? (
              <>
                {v.label}
                <Icon name="lock" size={16} />
                <span className="kyoto-sr-only">nur mit Konto</span>
              </>
            ) : (
              v.label
            ),
        }))}
      />

      <div className="lc-status">
        {waiting && <span className="lc-top-wait is-friends"><Skeleton shape="key" h="100%" /></span>}
        {friends && (
          <Button
            kind="friend"
            icon="friends"
            className="lc-top-friends"
            aria-current={view === 'freunde' ? 'page' : undefined}
            aria-label={`Freunde${friends.online ? `, ${friends.online} online` : ''}${friends.waiting ? ', jemand wartet auf deine Antwort' : ''}`}
            data-qa="friends-open"
            onClick={() => onNavigate('freunde')}
          >
            <span className="lc-top-friends-word">Freunde</span>
            {friends.online > 0 && <span className="lc-top-friends-count num">{friends.online}</span>}
            {(friends.waiting || friends.online > 0) && <span className={`lc-top-friends-dot${friends.waiting ? ' is-waiting' : ''}`} />}
          </Button>
        )}
        <Qty className="lc-bankroll" value={fmtInt(bankroll)} unit="Chips" qa="bankroll" />
        <span className="lc-identity">
          {editing ? (
            <Field
              ref={inputRef}
              className="lc-name-edit"
              label="Dein Name"
              labelHidden
              value={draft}
              maxLength={MAX_PLAYER_NAME}
              onChange={setDraft}
              onBlur={commit}
              onKeyDown={onKey}
              placeholder="Dein Name"
              spellCheck={false}
              data-qa="name-edit"
            />
          ) : (
            <>
              {rp !== null && !waiting && <img className="lc-identity-rank" src={rank.iconPath} width={28} height={28} alt={rank.name} draggable={false} />}
              <button type="button" className={`lc-name${name ? '' : ' is-empty'}`} onClick={openEdit} title="Namen ändern" data-qa="name">
                {name || 'Name wählen'}
              </button>
              {waiting ? (
                <Skeleton />
              ) : rp !== null ? (
                <Qty className="lc-identity-rp" value={fmtInt(rp)} unit="RP" qa="rp" />
              ) : (
                <span className="lc-identity-guest">Gast</span>
              )}
            </>
          )}
        </span>
        {waiting && <span className="lc-top-wait is-account"><Skeleton shape="key" h="100%" /></span>}
        {accountLabel && (
          <Button className="lc-top-account" aria-current={view === 'konto' ? 'page' : undefined} onClick={() => onNavigate('konto')} data-qa="account">
            {accountLabel}
          </Button>
        )}
      </div>
    </header>
  );
}
