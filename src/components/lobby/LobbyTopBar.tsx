import { feel } from '../../utils/feel';
import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent } from 'react';
import { EMBLEM_SRC } from '../../../shared/config/assets';
import type { SeasonRank } from '../../../shared/competitive/tiers';
import { fmtInt } from '../../../shared/utils/format';
import { LOBBY_VIEWS, MAX_PLAYER_NAME, type LobbyView } from './lobbyState';
import { LineIcon } from '../competitive/CompIcon';
import CountUp from '../ui/CountUp';
import GlideMark from '../ui/GlideMark';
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

/** Two heads, filled: at this size a line drawing of friends would read as noise. */
function FriendsGlyph() {
  return (
    <svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <g fill="currentColor">
        <circle cx="9" cy="8" r="3.4" />
        <path d="M2.8 19.6a6.2 6.2 0 0 1 12.4 0z" />
      </g>
      <path d="M15.6 4.8a3.6 3.6 0 0 1 0 6.4M18 14.4a6.4 6.4 0 0 1 3.2 5.2" />
    </svg>
  );
}

/**
 * The top of the lobby, on the room itself: club mark, friends, chips and identity in one line, and the five views as
 * a rail (below the line where it gets narrow, in its middle where there is room).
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
        <img className="lc-brand-mark" src={EMBLEM_SRC} width={28} height={28} alt="" draggable={false} />
        <span className="lc-brand-name">Poker Club</span>
      </div>

      <nav className="lc-nav rail" aria-label="Lobby">
        {/* A lock that comes or goes moves the cells too. */}
        <GlideMark at={`${view} ${lockedView}`} />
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
              <FriendsGlyph />
            </span>
            <span className="lc-friends-word">Freunde</span>
            {friends.online > 0 && <span className="lc-num lc-friends-online">{friends.online}</span>}
          </button>
        )}
        <Qty className={`lc-bankroll${fmtInt(bankroll).length > 6 ? ' is-long' : ''}`} numClassName="tabular-nums" value={<CountUp value={bankroll} />} unit="Chips" qa="bankroll" />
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
              inputMode="text"
              enterKeyHint="done"
              autoCapitalize="words"
              autoComplete="nickname"
              data-qa="name-edit"
            />
          ) : (
            <button type="button" className={`lc-name${name ? '' : ' is-empty'}`} onClick={openEdit} title="Namen ändern" data-qa="name">
              {name || 'Name wählen'}
            </button>
          )}
          {rp !== null && <Qty className="lc-identity-rp" numClassName="tabular-nums" value={<CountUp value={rp} />} unit="RP" qa="rp" />}
          {accountLabel && (
            <button
              type="button"
              className={`lc-account-link${view === 'konto' ? ' is-active' : ''}`}
              aria-current={view === 'konto' ? 'page' : undefined}
              onClick={() => onNavigate('konto')}
              data-qa="account"
            >
              <span className="lc-account-word">{accountLabel}</span>
            </button>
          )}
        </span>
      </div>
    </header>
  );
}
