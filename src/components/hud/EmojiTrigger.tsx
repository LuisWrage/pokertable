interface Props {
  open: boolean;
  disabled: boolean;
  onClick: () => void;
}

/** Washi sticker trigger of the bottom-left HUD box (E / click own stool / 1-8). */
export default function EmojiTrigger({ open, disabled, onClick }: Props) {
  return (
    <button
      type="button"
      className={`kyoto-icon-btn ${open ? 'is-open' : ''} ${disabled ? 'is-cooling' : ''}`}
      onClick={onClick}
      aria-label="Sticker senden"
      aria-haspopup="menu"
      aria-expanded={open}
      title="Reaktion senden (E)"
    >
      <img src="/assets/emojis/laugh.webp" alt="" draggable={false} />
    </button>
  );
}
