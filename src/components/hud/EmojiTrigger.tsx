import HudIcon from './HudIcon';

interface Props {
  open: boolean;
  disabled: boolean;
  onClick: () => void;
}

/** Round, unobtrusive emoji-wheel trigger at the bottom-left corner. */
export default function EmojiTrigger({ open, disabled, onClick }: Props) {
  return (
    <button
      type="button"
      className={`hud-emoji-trigger ${open ? 'is-open' : ''} ${disabled ? 'is-cooling' : ''}`}
      onClick={onClick}
      aria-label="Sticker senden"
      aria-haspopup="menu"
      aria-expanded={open}
      title="Sticker senden (E)"
    >
      <HudIcon name="face" size={24} />
    </button>
  );
}
