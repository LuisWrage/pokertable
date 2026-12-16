import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { SeasonRank } from '../../competitive/tiers';
import { fmtInt } from '../competitive/format';
import { LOBBY_VIEWS, MAX_PLAYER_NAME, type LobbyView } from './lobbyState';

interface Props {
  view: LobbyView;
  onNavigate: (view: LobbyView) => void;
  bankroll: number;
  coins: number;
  rank: SeasonRank;
  rp: number;
  name: string;
  /** Receives the raw edit; the lobby cleans it and saves it for Casual and Competitive at once. */
  onCommitName: (raw: string) => void;
  /** Counts up whenever something else needs the name (e.g. "Platz nehmen" without one): opens the inline edit. */
  editRequest?: number;
  /** Opens in edit mode (first paint); mainly for tests. */
  initialEditing?: boolean;
}

/**
 * The one calm line above the room: club mark, the four flat destinations, and a compact status strip (bankroll,
 * coins, identity) divided by hairlines. The player name is plain type; only a click turns it into an underlined
 * inline edit (Enter / blur saves, Escape cancels).
 */
export default function LobbyTopBar({ view, onNavigate, bankroll, coins, rank, rp, name, onCommitName, editRequest = 0, initialEditing = false }: Props) {
  const [editing, setEditing] = useState(initialEditing);
  const [draft, setDraft] = useState(name);
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelled = useRef(false);

  const openEdit = () => {
    cancelled.current = false;
    setDraft(name);
    setEditing(true);
  };

  useEffect(() => {
    if (editRequest > 0) openEdit();
    // Only the request counter opens the edit; `name` is read at that moment.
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
    <header className="lc-top" data-qa="lobby-top">
      <div className="lc-brand">
        <img className="lc-brand-mark" src="/assets/raster/club-emblem.webp" width={26} height={26} alt="" draggable={false} />
        <span className="lc-brand-name">Poker Club</span>
      </div>

      <nav className="lc-nav" aria-label="Lobby">
        {LOBBY_VIEWS.map((v) => (
          <button
            type="button"
            key={v.id}
            className={`lc-nav-item${v.id === view ? ' is-active' : ''}`}
            aria-current={v.id === view ? 'page' : undefined}
            data-qa={`mode-${v.id}`}
            onClick={() => onNavigate(v.id)}
          >
            {v.label}
          </button>
        ))}
      </nav>

      <div className="lc-status">
        <span className="lc-status-item" title="Bankroll · Spiel-Chips">
          <span className="lc-num lc-status-value" data-qa="bankroll">
            {fmtInt(bankroll)}
          </span>
          <span className="lc-status-unit">Chips</span>
        </span>
        <span className="lc-status-rule" aria-hidden />
        <button type="button" className="lc-status-item lc-coins" title="Coins · zum Shop" data-qa="coins" onClick={() => onNavigate('shop')}>
          <img src="/assets/ui/icons/coin.svg" width={15} height={15} alt="" draggable={false} />
          <span className="lc-num lc-coins-value">{fmtInt(coins)}</span>
          <span className="lc-visually-hidden">Coins</span>
        </button>
        <span className="lc-status-rule" aria-hidden />
        <span className="lc-identity">
          <img className="lc-identity-rank" src={rank.iconPath} width={20} height={20} alt={rank.name} draggable={false} />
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
          <span className="lc-num lc-identity-rp">{fmtInt(rp)} RP</span>
        </span>
      </div>
    </header>
  );
}
