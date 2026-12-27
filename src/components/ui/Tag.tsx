import type { ReactNode } from 'react';
import Icon, { type IconName } from './Icon';
import type { Tone } from './Note';

/** A small flat sign beside a name or on a thing: "Host", "Du", "Abwesend", "Angelegt". */
export default function Tag({ tone, icon, className, children }: { tone?: Tone; icon?: IconName; className?: string; children: ReactNode }) {
  return (
    <span className={`${className ? `${className} ` : ''}ui-tag${tone ? ` is-${tone}` : ''}`}>
      {icon && <Icon name={icon} size={16} />}
      {children}
    </span>
  );
}
