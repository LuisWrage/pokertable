import { hasShareSheet } from '#platform/share';
import { useState } from 'react';
import type { PublicSeatState, PublicTableState } from '../../../shared/types/protocol';
import { roomUrl } from '../../hooks/useRoute';
import { winnerOf } from '../../tournament/standing';
import { shareLink } from '../../utils/shareLink';

interface Props {
  state: PublicTableState;
  me: PublicSeatState | null;
  competitive: boolean;
  publicTable: boolean;
  /** Code of the invite link. */
  inviteCode: string;
  onStart: () => void;
  onQr: () => void;
  /** The others have gone and there is something to look back at. */
  onLookBack?: () => void;
}

/** In the middle of the table before the first hand: whom everybody waits for, the ways to ask people over, or the host's button to begin. */
export default function WaitingNote({ state, me, competitive, publicTable, inviteCode, onStart, onQr, onLookBack }: Props) {
  const [copied, setCopied] = useState(false);
  const seated = state.seats.filter((s) => s !== null);
  const ready = seated.filter((s) => s.isConnected && s.stack > 0 && s.status !== 'sitting_out').length;
  const text = () => {
    if (competitive) {
      if (state.isPaused) return 'Tisch pausiert';
      if (ready >= 2) return 'Die nächste Hand wird vorbereitet …';
      return me ? 'Deine Gegner nehmen Platz, gleich geht es los.' : 'Competitive-Tisch wird vorbereitet …';
    }
    if (publicTable) return state.isPaused ? 'Tisch pausiert' : 'Dein Tisch ist offen, gleich setzt sich jemand dazu.';
    return 'Warte auf den Host …';
  };
  const winner = winnerOf(state);
  if (winner) {
    return (
      <div className="hud-waiting is-bare is-result" data-qa="tournament-over">
        <p>{winner} gewinnt das Turnier</p>
        {onLookBack && (
          <button type="button" className="hud-btn hud-btn--call" data-qa="waiting-look-back" onClick={onLookBack}>
            Ergebnis ansehen
          </button>
        )}
      </div>
    );
  }
  if (!competitive && !publicTable && !state.tournament && seated.length < 2) {
    const share = async () => {
      const done = await shareLink({ title: 'Poker Club', url: roomUrl(inviteCode) });
      if (done === 'refused') onQr();
      if (done !== 'copied') return;
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    };
    return (
      <div className="hud-waiting is-bare is-invite" data-qa="waiting-invite">
        <p>{onLookBack ? 'Die anderen sind gegangen.' : 'Hol deine Leute an den Tisch.'}</p>
        <div className="hud-waiting-ways">
          {onLookBack ? (
            <button type="button" className="hud-btn hud-btn--call" data-qa="waiting-look-back" onClick={onLookBack}>
              Rückblick ansehen
            </button>
          ) : (
            <button type="button" className="hud-btn hud-btn--call" data-qa="waiting-share" onClick={() => void share()} aria-live="polite">
              {copied ? 'Link kopiert' : hasShareSheet() ? 'Link teilen' : 'Link kopieren'}
            </button>
          )}
          <button type="button" className="hud-btn hud-btn--quiet" data-qa="waiting-qr" onClick={onQr}>
            QR-Code
          </button>
        </div>
      </div>
    );
  }
  const hostStarts = !competitive && !publicTable && !!me?.isHost && !state.isPaused;
  return (
    <div className={`hud-waiting${hostStarts ? ' is-bare' : ''}`}>
      {hostStarts ? (
        <button type="button" className="hud-btn hud-btn--call" onClick={onStart}>
          {state.config.tournament && !state.tournament ? 'Turnier starten' : 'Hand starten'}
        </button>
      ) : (
        <p>{text()}</p>
      )}
    </div>
  );
}
