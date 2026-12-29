import { feel } from '../../utils/feel';
import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent } from 'react';
import { EMBLEM_SRC } from '../../../shared/config/assets';
import type { SeasonRank } from '../../../shared/competitive/tiers';
import { fmtInt } from '../../../shared/utils/format';
import { LOBBY_VIEWS, MAX_PLAYER_NAME, type LobbyView } from './lobbyState';
import { LineIcon } from '../competitive/CompIcon';
import HudIcon from '../hud/HudIcon';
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
  /** Account word beside the name: 'Anmelden' for a guest, 'Konto' when signed in, absent while accounts are off. */
  accountLabel?: string | null;
  /** Friends who are around, and whether somebody waits for an answer: that mark goes first. Absent while accounts are off. */
  friends?: { online: number; waiting: boolean } | null;
  /** Destinations that need an account first: greyed out with a lock, they still open and say so. */
  lockedView?: LobbyView | null;
}

/**
 * Corner HUD above the room, without any bar or box behind it: club mark on the left, the flat destinations in
 * the middle (the active one carries a 2px washi stroke under its word), friends, chips and identity on the right.
 * Every number here carries its unit at every size ("4.940 Chips", "96 RP").
 * The player name is plain type; only a click turns it into an underlined inline edit (Enter / blur saves, Escape
 * cancels).
 */
export default function LobbyTopBar({ view, onNavigate, bankroll, rank, rp, name, onCommitName, editRequest = 0, initialEditing = false, accountLabel = null, friends = null, lockedView = null }: Props) {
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
        <img className="lc-brand-mark" src={EMBLEM_SRC} width={22} height={22} alt="" draggable={false} />
        <span className="lc-brand-name">Poker Club</span>
      </div>

      <nav className="lc-nav" aria-label="Lobby">
        {LOBBY_VIEWS.map((v) => (
          <button
            type="button"
            key={v.id}
            className={`lc-nav-item${v.id === view ? ' is-active' : ''}${v.id === lockedView ? ' is-locked' : ''}`}
            aria-current={v.id === view ? 'page' : undefined}
            data-qa={`mode-${v.id}`}
            onClick={() => {
              if (v.id !== view) feel('step');
              onNavigate(v.id);
            }}
          >
            <span className="lc-nav-word">{v.label}</span>
            {v.id === lockedView && (
              <>
                <LineIcon name="lock" size={11} />
                <span className="lc-visually-hidden">nur mit Konto</span>
              </>
            )}
          </button>
        ))}
      </nav>

      <div className="lc-status">
        {friends && (
          <button
            type="button"
            className={`lc-friends${view === 'freunde' ? ' is-active' : ''}`}
            aria-current={view === 'freunde' ? 'page' : undefined}
            aria-label={`Freunde${friends.online ? `, ${friends.online} online` : ''}${friends.waiting ? ', jemand wartet auf deine Antwort' : ''}`}
            data-qa="friends-open"
            onClick={() => onNavigate('freunde')}
          >
            <span className={`lc-friends-icon${friends.waiting ? ' is-waiting' : friends.online ? ' has-online' : ''}`}>
              <HudIcon name="friends" size={19} stroke={1.5} />
            </span>
            <span className="lc-friends-word">Freunde</span>
            {friends.online > 0 && <span className="lc-num lc-friends-online">{friends.online}</span>}
          </button>
        )}
        <Qty className="lc-bankroll" value={fmtInt(bankroll)} unit="Chips" qa="bankroll" />
        <span className="lc-identity">
          {rp !== null && <img className="lc-identity-rank" src={rank.iconPath} width={22} height={22} alt={rank.name} draggable={false} />}
          {editing ? (
            <input
              ref={inputRef}
              className="lc-name-edit"
              value={draft}
              maxLength={MAX_PLAYER_NAME}
              size={Math.max(4, Math.min(MAX_PLAYER_NAME, draft.length + 1))}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commit}
              onKeyDown={onKey}
              placeholder="Dein Name"
              aria-label="Spielername"
              spellCheck={false}
              autoComplete="off"
              data-qa="name-edit"
            />
          ) : (
            <button type="button" className={`lc-name${name ? '' : ' is-empty'}`} onClick={openEdit} title="Namen ändern" data-qa="name">
              {name || 'Name wählen'}
            </button>
          )}
          {rp !== null && <Qty className="lc-identity-rp" value={fmtInt(rp)} unit="RP" qa="rp" />}
          {accountLabel && (
            <button
              type="button"
              className={`lc-account-link${view === 'konto' ? ' is-active' : ''}`}
              aria-current={view === 'konto' ? 'page' : undefined}
              onClick={() => onNavigate('konto')}
              data-qa="account"
            >
              {accountLabel}
            </button>
          )}
        </span>
      </div>
    </header>
  );
}
