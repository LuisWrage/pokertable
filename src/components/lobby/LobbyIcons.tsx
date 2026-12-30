import type { ReactNode } from 'react';

/** The line icons of the lobby: 24 by 24, one stroke, round ends, in the colour of the text around them. */
export type LobbyIconName = 'play' | 'challenges' | 'ranking' | 'atelier' | 'person' | 'friends' | 'check' | 'goal' | 'plus' | 'key' | 'onward';

const DRAWING: Record<LobbyIconName, ReactNode> = {
  /* A hand of two cards, the spade of the club on the upper one. */
  play: (
    <>
      <path d="M7.3 5.4 5 5.9a1.9 1.9 0 0 0-1.4 2.2l1.9 9.1" />
      <rect x="9.3" y="5.5" width="9.8" height="13.8" rx="1.9" transform="rotate(8 14.2 12.4)" />
      <path
        d="M12 3.5c-2.6 3.3-7 5.3-7 9.1a3.7 3.7 0 0 0 6.2 2.7c-.1 2-.7 3.6-1.9 5.2h5.4c-1.2-1.6-1.8-3.2-1.9-5.2a3.7 3.7 0 0 0 6.2-2.7c0-3.8-4.4-5.8-7-9.1z"
        transform="rotate(8 14.2 12.4) translate(9.88 8.08) scale(0.36)"
        fill="currentColor"
        stroke="none"
      />
    </>
  ),
  /* A target. */
  challenges: (
    <>
      <circle cx="12" cy="12" r="8.4" />
      <circle cx="12" cy="12" r="4.3" />
      <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  /* A podium, the first place in the middle. */
  ranking: (
    <>
      <path d="M3.4 19.4v-5.2a1.2 1.2 0 0 1 1.2-1.2h4.1V6.4a1.2 1.2 0 0 1 1.2-1.2h4.2a1.2 1.2 0 0 1 1.2 1.2v3.8h4.1a1.2 1.2 0 0 1 1.2 1.2v8z" />
      <path d="M8.7 13v6.4M15.3 10.2v9.2" />
    </>
  ),
  /* A writing brush. */
  atelier: (
    <>
      <path d="M11.2 10.7 17.9 4a1.49 1.49 0 0 1 2.1 2.1l-6.7 6.7z" />
      <path d="M11.2 10.7c-1.8.4-3.6 2.2-4.2 4.7-.4 1.6-1.6 3-2.8 4.4 1.4-1.2 2.8-2.4 4.4-2.8 2.5-.6 4.3-2.4 4.7-4.2" />
    </>
  ),
  person: (
    <>
      <circle cx="12" cy="8.2" r="3.8" />
      <path d="M4.8 20a7.2 7.2 0 0 1 14.4 0" />
    </>
  ),
  friends: (
    <>
      <circle cx="9" cy="8.2" r="3.4" />
      <path d="M2.8 19.6a6.2 6.2 0 0 1 12.4 0M15.6 5a3.6 3.6 0 0 1 0 6.4M18 14.6a6.4 6.4 0 0 1 3.2 5" />
    </>
  ),
  check: (
    <>
      <circle cx="12" cy="12" r="8.4" />
      <path d="m8.2 12.3 2.6 2.6 5-5.3" />
    </>
  ),
  /* The target of the challenges, small and still open. */
  goal: (
    <>
      <circle cx="12" cy="12" r="8.4" />
      <circle cx="12" cy="12" r="3.2" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  /* A key with a round bow. */
  key: (
    <>
      <circle cx="15.6" cy="8.4" r="5" />
      <path d="M12 12 3.8 20.2M6.6 17.4l2.6 2.6" />
    </>
  ),
  onward: <path d="m9.5 6 6 6-6 6" />,
};

/** Small ones have the heavier stroke, so that all of them look equally strong beside their words. */
const strokeFor = (size: number) => (size < 20 ? 2 : 1.75);

export default function LobbyIcon({ name, size = 24, className }: { name: LobbyIconName; size?: number; className?: string }) {
  return (
    <svg
      className={`lc-icon${className ? ` ${className}` : ''}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeFor(size)}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {DRAWING[name]}
    </svg>
  );
}
