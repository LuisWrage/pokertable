export type HudIconName = 'sound' | 'sticker' | 'ledger' | 'host' | 'face' | 'close' | 'friends' | 'friend-add' | 'check' | 'share' | 'play' | 'pause' | 'again' | 'trash' | 'clock' | 'more';

interface Props {
  name: HudIconName;
  /** Draws a diagonal slash over the glyph (muted state). */
  off?: boolean;
  size?: number;
  /** Line weight in viewBox units (24x24). */
  stroke?: number;
}

/** Hand-drawn 24x24 line icons. No icon library, no OS emoji. */
export default function HudIcon({ name, off = false, size = 20, stroke = 1.7 }: Props) {
  return (
    <svg
      className="hud-icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {name === 'sound' && (
        <>
          <path d="M4 9.5v5h3.6L13 19V5L7.6 9.5H4z" />
          {!off && (
            <>
              <path d="M16 9.2a4.2 4.2 0 0 1 0 5.6" />
              <path d="M18.6 6.6a8 8 0 0 1 0 10.8" />
            </>
          )}
        </>
      )}
      {name === 'sticker' && (
        <>
          <path d="M6 4h12a2 2 0 0 1 2 2v8l-6 6H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" />
          <path d="M20 14h-4a2 2 0 0 0-2 2v4" />
          {!off && (
            <>
              <circle cx="9" cy="9.5" r="0.8" fill="currentColor" stroke="none" />
              <circle cx="14" cy="9.5" r="0.8" fill="currentColor" stroke="none" />
              <path d="M8.6 13.2c1.2 1.3 3.2 1.3 4.4 0" />
            </>
          )}
        </>
      )}
      {name === 'clock' && (
        <>
          <circle cx="12" cy="12" r="8.2" />
          <path d="M12 7.4V12l3.2 2" />
        </>
      )}
      {name === 'ledger' && (
        <>
          <path d="M6 3.5h10.5A2.5 2.5 0 0 1 19 6v14H8.5A2.5 2.5 0 0 1 6 17.5V3.5z" />
          <path d="M6 17.5A2.5 2.5 0 0 1 8.5 15H19" />
          <path d="M9.6 7.5h5.8" />
          <path d="M9.6 10.8h5.8" />
        </>
      )}
      {name === 'host' && (
        <>
          <circle cx="8" cy="15.5" r="3.6" />
          <path d="M10.6 12.9L19.5 4" />
          <path d="M16.2 7.3l2.3 2.3" />
          <path d="M13.6 9.9l1.9 1.9" />
          <circle cx="8" cy="15.5" r="0.9" fill="currentColor" stroke="none" />
        </>
      )}
      {(name === 'friends' || name === 'friend-add') && (
        <>
          <circle cx="9" cy="8" r="3.6" />
          <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
          {name === 'friends' ? (
            <>
              <path d="M15.4 4.8a3.6 3.6 0 0 1 0 6.4" />
              <path d="M18 14.6a6.5 6.5 0 0 1 3.5 5.4" />
            </>
          ) : (
            <path d="M19 8.5v6M16 11.5h6" />
          )}
        </>
      )}
      {name === 'check' && <path d="M5 12.6l4.4 4.4L19 7.4" />}
      {name === 'share' && (
        <>
          <path d="M12 14.5V4M8.2 7.6L12 3.8l3.8 3.8" />
          <path d="M8 10.5H6.5A1.5 1.5 0 0 0 5 12v6.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V12a1.5 1.5 0 0 0-1.5-1.5H16" />
        </>
      )}
      {name === 'play' && <path d="M8 5.5v13l10.5-6.5z" fill="currentColor" />}
      {name === 'pause' && <path d="M8.5 6v12M15.5 6v12" strokeWidth={stroke * 1.8} />}
      {name === 'again' && <path d="M19 12a7 7 0 1 1-2.2-5.1M17.2 3.4v3.8h-3.8" />}
      {name === 'trash' && <path d="M5 7h14M9.5 7V4.5h5V7M7 7l.8 12.5h8.4L17 7M10.3 10.5v5.5M13.7 10.5v5.5" />}
      {name === 'more' && <path d="M9.5 6l6 6-6 6" />}
      {name === 'close' && <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />}
      {name === 'face' && (
        <>
          <circle cx="12" cy="12" r="8.2" />
          <circle cx="9" cy="10.2" r="0.95" fill="currentColor" stroke="none" />
          <circle cx="15" cy="10.2" r="0.95" fill="currentColor" stroke="none" />
          <path d="M8.2 14c1.9 2.3 5.7 2.3 7.6 0" />
        </>
      )}
      {off && <path className="hud-icon-slash" d="M4.5 4.5l15 15" />}
    </svg>
  );
}
