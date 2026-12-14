import { useState } from 'react';
import { roomUrl } from '../../hooks/useRoute';
import { copyText } from '../common/format';
import Emblem from '../common/Emblem';

interface Props {
  roomCode: string;
  blindsLabel: string;
  soundOn: boolean;
  emojiOn: boolean;
  isHost: boolean;
  onToggleSound: () => void;
  onToggleEmoji: () => void;
  onLedger: () => void;
  onAdmin: () => void;
  onHome: () => void;
}

export default function RoomHeader(p: Props) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    const ok = await copyText(roomUrl(p.roomCode));
    setCopied(ok);
    if (ok) window.setTimeout(() => setCopied(false), 2000);
  };
  return (
    <header className="room-header">
      <button className="brand" onClick={p.onHome} aria-label="Zur Lobby">
        <Emblem size={34} />
        <span className="brand-name">Poker Club</span>
      </button>
      <div className="room-meta">
        <span className="mode-badge small">Casual</span>
        <span className="room-code tabular-nums">{p.roomCode}</span>
        <span className="blinds-label tabular-nums">{p.blindsLabel}</span>
        <button className="action-btn btn-quiet" onClick={() => void copy()}>
          {copied ? 'Kopiert' : 'Link kopieren'}
        </button>
      </div>
      <nav className="header-actions">
        <button className={`action-btn btn-toggle ${p.soundOn ? 'is-on' : ''}`} onClick={p.onToggleSound} aria-pressed={p.soundOn}>
          Ton {p.soundOn ? 'an' : 'aus'}
        </button>
        <button className={`action-btn btn-toggle ${p.emojiOn ? 'is-on' : ''}`} onClick={p.onToggleEmoji} aria-pressed={p.emojiOn}>
          Sticker {p.emojiOn ? 'an' : 'aus'}
        </button>
        <button className="action-btn btn-quiet" onClick={p.onLedger}>
          Ledger
        </button>
        {p.isHost && (
          <button className="action-btn btn-brass" onClick={p.onAdmin}>
            Host
          </button>
        )}
      </nav>
    </header>
  );
}
