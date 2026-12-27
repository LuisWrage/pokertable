import type { ReactNode } from 'react';
import { useStone } from './useStone';

interface NavItem<T extends string> {
  value: T;
  label: ReactNode;
  /** Something new waits there: a dot, and this sentence for screen readers. */
  news?: string;
  qa?: string;
  className?: string;
}

interface Props<T extends string> {
  items: ReadonlyArray<NavItem<T>>;
  /** `null` while a page is open that none of them leads to. */
  value: T | null;
  onChange: (value: T) => void;
  label: string;
  className?: string;
}

/** The main navigation: the same groove and stone as a choice, but links to pages (`aria-current`), no tabs. */
export default function Nav<T extends string>({ items, value, onChange, label, className }: Props<T>) {
  const groove = useStone(value);
  return (
    <nav className={`${className ? `${className} ` : ''}ui-nav`} aria-label={label}>
      <div className="ui-groove" ref={groove}>
        {items.map((item) => (
          <button
            type="button"
            className={`${item.className ? `${item.className} ` : ''}ui-cell${item.value === value ? ' is-chosen' : ''}`}
            data-qa={item.qa}
            key={item.value}
            aria-current={item.value === value ? 'page' : undefined}
            onClick={() => onChange(item.value)}
          >
            {item.value === value && <span className="ui-stone" />}
            <span className="ui-cell-label">
              {item.label}
              {item.news && <span className="ui-news">{item.news}</span>}
            </span>
          </button>
        ))}
      </div>
    </nav>
  );
}
