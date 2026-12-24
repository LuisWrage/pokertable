import type { PublicSeatState, PublicTableState } from '../../../shared/types/protocol';

interface Props {
  state: PublicTableState;
  me: PublicSeatState | null;
  competitive: boolean;
  publicTable: boolean;
  onStart: () => void;
}

/** In the middle of the table before the first hand: whom everybody waits for, or the host's button to begin. */
export default function WaitingNote({ state, me, competitive, publicTable, onStart }: Props) {
  const seated = state.seats.filter((s) => s !== null);
  const ready = seated.filter((s) => s.isConnected && s.stack > 0 && s.status !== 'sitting_out').length;
  const text = () => {
    if (competitive) {
      if (state.isPaused) return 'Tisch pausiert';
      if (ready >= 2) return 'Die nächste Hand wird vorbereitet …';
      return me ? 'Deine Gegner nehmen Platz, gleich geht es los.' : 'Competitive-Tisch wird vorbereitet …';
    }
    if (publicTable) return state.isPaused ? 'Tisch pausiert' : 'Dein Tisch ist offen, gleich setzt sich jemand dazu.';
    return seated.length < 2 ? 'Warte auf Mitspieler. Teile den Link.' : 'Warte auf den Host …';
  };
  const hostStarts = !competitive && !publicTable && seated.length >= 2 && !!me?.isHost && !state.isPaused;
  return (
    <div className={`hud-waiting${hostStarts ? ' is-bare' : ''}`}>
      {hostStarts ? (
        <button type="button" className="hud-btn hud-btn--call" onClick={onStart}>
          Hand starten
        </button>
      ) : (
        <p>{text()}</p>
      )}
    </div>
  );
}
