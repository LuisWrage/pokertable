import HudIcon, { type HudIconName } from './HudIcon';

interface Props {
  soundOn: boolean;
  emojiOn: boolean;
  isHost: boolean;
  onToggleSound: () => void;
  onToggleEmoji: () => void;
  onLedger: () => void;
  onAdmin: () => void;
  /** Action column layout: the ranking opens from here instead of the bottom-left plate. */
  onRanking?: () => void;
  /** Action column layout: sound and sticker switches live in the menu, the row keeps 44px touch targets. */
  compact?: boolean;
}

interface BtnProps {
  icon: HudIconName;
  label: string;
  tip: string;
  onClick: () => void;
  /** undefined = plain action button, boolean = toggle with on/off look */
  pressed?: boolean;
  testId: string;
}

function IconButton({ icon, label, tip, onClick, pressed, testId }: BtnProps) {
  const isToggle = pressed !== undefined;
  const off = isToggle && !pressed;
  return (
    <button
      type="button"
      className={`kyoto-icon-btn ${isToggle ? (pressed ? 'is-on' : 'is-off') : ''}`}
      onClick={onClick}
      aria-label={label}
      aria-pressed={isToggle ? pressed : undefined}
      data-hud={testId}
    >
      <HudIcon name={icon} off={off} size={17} stroke={1.4} />
      <span className="kyoto-tip" role="tooltip">
        {tip}
      </span>
    </button>
  );
}

/** Floating top-right row of borderless 34px icon buttons; tonal fill only on hover / active. */
export default function CornerControls({ soundOn, emojiOn, isHost, onToggleSound, onToggleEmoji, onLedger, onAdmin, onRanking, compact = false }: Props) {
  return (
    <nav className={`kyoto-hud-tr${compact ? ' is-compact' : ''}`} aria-label="Tischsteuerung">
      {!compact && (
        <>
      <IconButton
        icon="sound"
        label={soundOn ? 'Ton ausschalten' : 'Ton einschalten'}
        tip={soundOn ? 'Ton an' : 'Ton aus'}
        pressed={soundOn}
        onClick={onToggleSound}
        testId="sound"
      />
      <IconButton
        icon="sticker"
        label={emojiOn ? 'Sticker stummschalten' : 'Sticker einblenden'}
        tip={emojiOn ? 'Sticker an' : 'Sticker aus'}
        pressed={emojiOn}
        onClick={onToggleEmoji}
        testId="stickers"
      />
        </>
      )}
      {onRanking && (
        <button type="button" className="kyoto-icon-btn" onClick={onRanking} aria-label="Rangliste öffnen" data-hud="ranking">
          <span className="kyoto-ui-icon kyoto-ui-icon--ranking" aria-hidden />
        </button>
      )}
      {compact ? (
        <button type="button" className="kyoto-icon-btn" onClick={onLedger} aria-label="Menü öffnen" data-hud="ledger">
          <span className="kyoto-ui-icon kyoto-ui-icon--menu" aria-hidden />
        </button>
      ) : (
        <IconButton icon="ledger" label="Abrechnung öffnen" tip="Abrechnung" onClick={onLedger} testId="ledger" />
      )}
      {isHost && <IconButton icon="host" label="Host-Steuerung öffnen" tip="Host" onClick={onAdmin} testId="host" />}
    </nav>
  );
}
