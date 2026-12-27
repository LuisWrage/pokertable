import type { ButtonHTMLAttributes, Ref } from 'react';
import Icon, { type IconName } from './Icon';

interface Props extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'children'> {
  icon: IconName;
  /** What it does. Read aloud, and shown beside it when the mouse rests on it. */
  label: string;
  size?: 16 | 20 | 24;
  /** The thing is switched off (sound, stickers): the icon is struck through. */
  off?: boolean;
  /** Where the hint appears. */
  hint?: 'below' | 'above' | 'left' | 'none';
  ref?: Ref<HTMLButtonElement>;
}

/** A tool: an icon without a surface, 44 x 44. The surface comes only under the pointer and while it is pressed. */
export default function IconButton({ icon, label, size = 24, off, hint = 'below', className, ...rest }: Props) {
  return (
    <button type="button" {...rest} aria-label={label} className={`${className ? `${className} ` : ''}ui-tool`}>
      <Icon name={icon} size={size} off={off} />
      {hint !== 'none' && (
        <span className={`ui-hint is-${hint}`} aria-hidden="true">
          {label}
        </span>
      )}
    </button>
  );
}
