import type { ButtonHTMLAttributes, ReactNode } from 'react';
import Icon from './Icon';

interface Props extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onChange'> {
  on: boolean;
  onChange: (next: boolean) => void;
  children: ReactNode;
}

/** A flat switch the size of a button, without thickness: pressing it only sets something for later ("Check oder Fold"). */
export default function Toggle({ on, onChange, className, children, ...rest }: Props) {
  return (
    <button type="button" {...rest} aria-pressed={on} className={`${className ? `${className} ` : ''}ui-toggle`} onClick={() => onChange(!on)}>
      <span className="ui-toggle-mark">{on && <Icon name="check" size={16} />}</span>
      {children}
    </button>
  );
}
