import { SHAPES } from './iconShapes';

export type IconName = Exclude<keyof typeof SHAPES, 'sound-off'>;

interface Props {
  name: IconName;
  /** 16 in lines and tags, 20 in buttons, 24 alone. */
  size?: 16 | 20 | 24;
  /** The thing is switched off: a stroke runs across it. */
  off?: boolean;
  className?: string;
}

/**
 * The one set of icons. It takes the colour of the text around it and is silent for screen readers: whoever shows an
 * icon alone names the control (`IconButton label`).
 */
export default function Icon({ name, size = 20, off = false, className }: Props) {
  return (
    <svg
      className={`${className ? `${className} ` : ''}ui-icon`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {off && name === 'sound' ? SHAPES['sound-off'] : SHAPES[name]}
      {off && name !== 'sound' && <path d="m2.5 2.5 19 19" />}
    </svg>
  );
}
