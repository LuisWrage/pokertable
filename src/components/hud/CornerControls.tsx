import IconButton from '../ui/IconButton';

interface Props {
  soundOn: boolean;
  emojiOn: boolean;
  isHost: boolean;
  onToggleSound: () => void;
  onToggleEmoji: () => void;
  onLedger: () => void;
  onAdmin: () => void;
  /** Action column of a phone: the ranking opens from here instead of the plate at the bottom left. */
  onRanking?: () => void;
  /** The same phone: sound and stickers are switched in the menu, so the row stays short. */
  compact?: boolean;
}

/** The tools at the top right: icons straight on the floor. */
export default function CornerControls({ soundOn, emojiOn, isHost, onToggleSound, onToggleEmoji, onLedger, onAdmin, onRanking, compact = false }: Props) {
  return (
    <nav className="kyoto-hud-tr" aria-label="Tischsteuerung">
      {!compact && (
        <>
          <IconButton className="kyoto-icon-btn" icon="sound" off={!soundOn} label={soundOn ? 'Ton ausschalten' : 'Ton einschalten'} onClick={onToggleSound} data-hud="sound" />
          <IconButton className="kyoto-icon-btn" icon="sticker" off={!emojiOn} label={emojiOn ? 'Sticker stummschalten' : 'Sticker einblenden'} onClick={onToggleEmoji} data-hud="stickers" />
        </>
      )}
      {onRanking && <IconButton className="kyoto-icon-btn" icon="ranking" label="Rangliste öffnen" onClick={onRanking} data-hud="ranking" />}
      {compact ? (
        <IconButton className="kyoto-icon-btn" icon="menu" label="Menü öffnen" onClick={onLedger} data-hud="ledger" />
      ) : (
        <IconButton className="kyoto-icon-btn" icon="ledger" label="Abrechnung öffnen" onClick={onLedger} data-hud="ledger" />
      )}
      {isHost && <IconButton className="kyoto-icon-btn" icon="host" label="Host-Steuerung öffnen" onClick={onAdmin} data-hud="host" />}
    </nav>
  );
}
