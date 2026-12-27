import type { AnchorHTMLAttributes, ButtonHTMLAttributes, MouseEvent, ReactNode, Ref } from 'react';
import Icon, { type IconName } from './Icon';
import Rim from './Rim';

export type ButtonKind = 'main' | 'side' | 'quiet' | 'friend' | 'danger' | 'text';

interface Look {
  /** `main` once per view; `side` for everything else that matters; `quiet` for what is rare or harmless. */
  kind?: ButtonKind;
  /** Lid 36, 44 or 52 high. `s` grows to 44 under a finger. */
  size?: 's' | 'm' | 'l';
  /** As wide as its place. */
  wide?: boolean;
  /** Something is on its way: the rim rolls in front of the word, the button keeps its width and answers no press. */
  loading?: boolean;
  icon?: IconName;
  /** A number below the word and larger than it ("Call" and "50"). */
  amount?: ReactNode;
  /** The word in Hepta Slab: Fold, Check, Call, Raise. The large yellow button always speaks in it. */
  display?: boolean;
  /** Old class names that code and checks look for. */
  className?: string;
  children: ReactNode;
}

type AsButton = Look & Omit<ButtonHTMLAttributes<HTMLButtonElement>, keyof Look> & { href?: undefined; ref?: Ref<HTMLButtonElement> };
type AsLink = Look & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, keyof Look> & { href: string; ref?: Ref<HTMLAnchorElement> };

const stay = (e: MouseEvent) => e.preventDefault();

/**
 * A body with an edge and a lid on it. The lid sinks by exactly the thickness of the edge; the element that is hit
 * does not move. With `href` it is a link that looks the same.
 */
export default function Button({ kind = 'side', size = 'm', wide, loading, icon, amount, display, className, children, ...rest }: AsButton | AsLink) {
  const hepta = display || (kind === 'main' && size === 'l');
  const look = [className, 'ui-btn', `is-${kind}`, `is-${size}`, wide && 'is-wide', loading && 'is-loading', hepta && 'is-display', icon && 'has-icon', amount !== undefined && 'has-amount']
    .filter(Boolean)
    .join(' ');
  const lid = (
    <span className="ui-btn-lid">
      {loading ? <Rim flat size={icon && size !== 's' ? 20 : 16} /> : icon && <Icon name={icon} size={size === 's' ? 16 : 20} />}
      <span className="ui-btn-label">
        {amount === undefined ? children : <span className="ui-btn-word">{children}</span>}
        {amount !== undefined && <span className="ui-btn-amount">{amount}</span>}
      </span>
    </span>
  );
  const busy = loading ? { 'aria-busy': true, 'aria-disabled': true, onClick: stay } : {};
  if (rest.href !== undefined) {
    return (
      <a {...rest} {...busy} className={look}>
        {lid}
      </a>
    );
  }
  return (
    <button type="button" {...rest} {...busy} className={look}>
      {lid}
    </button>
  );
}
