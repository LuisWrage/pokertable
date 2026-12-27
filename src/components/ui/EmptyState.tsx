import type { ReactNode } from 'react';

/** Flat pictures from the table, 56 high: two cards face down, a small stack of chips, an empty stool, a torn line. */
const MARKS = {
  cards: (
    <>
      <g transform="rotate(-9 24 30)">
        <rect className="is-edge" x="9" y="9" width="31" height="43" rx="5" />
        <rect className="is-ivory" x="9" y="6" width="31" height="43" rx="5" />
        <rect className="is-back" x="13" y="10" width="23" height="35" rx="2.5" />
      </g>
      <g transform="rotate(8 46 30)">
        <rect className="is-edge" x="32" y="9" width="31" height="43" rx="5" />
        <rect className="is-ivory" x="32" y="6" width="31" height="43" rx="5" />
        <rect className="is-back" x="36" y="10" width="23" height="35" rx="2.5" />
        <path className="is-ivory" d="m47.5 20.5 6 7-6 7-6-7z" />
      </g>
    </>
  ),
  chips: (
    <>
      {[40, 31, 22].map((y, i) => (
        <g key={y} transform={`translate(${[0, 1.5, -1][i]} 0)`}>
          <path className="is-edge" d={`M14 ${y}v5c0 5 9.85 8.5 22 8.5s22-3.5 22-8.5v-5z`} />
          <path className="is-inlay" d={`M20 ${y + 5.5}v5.2c1.8 1 4 1.8 6.5 2.3v-5.2zM32.5 ${y + 8.4}v5.1h7v-5.1zM52 ${y + 5.5}v5.2c-1.8 1-4 1.8-6.5 2.3v-5.2z`} />
          <ellipse className="is-ivory" cx="36" cy={y} rx="22" ry="8.5" />
        </g>
      ))}
      <ellipse className="is-ring" cx="35" cy="22" rx="13" ry="5" />
    </>
  ),
  seat: (
    <>
      <circle className="is-edge" cx="36" cy="30" r="25" />
      <circle className="is-ivory" cx="36" cy="27" r="25" />
      <circle className="is-hollow" cx="36" cy="27" r="19.5" />
      <path className="is-hollow-edge" d="M16.5 27a19.5 19.5 0 0 1 39 0 19.6 17.4 0 0 0-39 0z" />
    </>
  ),
  offline: (
    <>
      <rect className="is-edge" x="6" y="23" width="22" height="19" rx="6" />
      <rect className="is-ivory" x="6" y="19" width="22" height="19" rx="6" />
      <rect className="is-edge" x="44" y="23" width="22" height="19" rx="6" />
      <rect className="is-ivory" x="44" y="19" width="22" height="19" rx="6" />
      <path className="is-plus" d="m33 15-3-6M39 15l3-6M33 43l-3 6M39 43l3 6" />
    </>
  ),
};

/** Where the drawing begins, so that it stands on the left edge of the text. */
const LEFT: Record<keyof typeof MARKS, number> = { cards: 6, chips: 13, seat: 11, offline: 6 };

interface Props {
  mark: keyof typeof MARKS;
  /** `page`: nothing else stands on the screen. The picture is twice as large, the sentence is the title of the view. */
  size?: 'page';
  /** What will stand here, or what went wrong. */
  title: ReactNode;
  /** Which heading the sentence is: the title of a view that shows nothing else (1, so it is on a `page`), the heading
      of a part of it (2, else the rule), or of a group below such a heading (3). */
  level?: 1 | 2 | 3;
  /** How it comes to that, or what helps now. */
  children?: ReactNode;
  /** One button: the next step. */
  action?: ReactNode;
  className?: string;
}

/** A place where nothing is yet, or where something did not work: a sign from the table, one sentence, one step. */
export default function EmptyState({ mark, size, level, title, children, action, className }: Props) {
  const page = size === 'page';
  const Title = `h${level ?? (page ? 1 : 2)}` as const;
  return (
    <div className={`${className ? `${className} ` : ''}ui-empty${page ? ' is-page' : ''}`}>
      <svg className="ui-empty-mark" viewBox={`${LEFT[mark]} 0 72 56`} width="72" height="56" aria-hidden="true" focusable="false">
        {MARKS[mark]}
      </svg>
      <Title className={page ? 'ui-title' : 'ui-empty-title'}>{title}</Title>
      {children && <p className="ui-empty-text">{children}</p>}
      {action}
    </div>
  );
}
