import { useState, type ReactNode } from 'react';
import { radioKeys } from '../../utils/radioKeys';
import Icon, { type IconName } from './Icon';
import { useStone } from './useStone';

interface ChoiceOption<T> {
  value: T;
  label: ReactNode;
  /** Quieter second line. */
  note?: ReactNode;
  icon?: IconName;
  /** Cannot be chosen, and why: the sentence appears below the groove when somebody tries. */
  locked?: string;
  qa?: string;
  /** Further `data-*` that code and checks look for. */
  data?: Record<`data-${string}`, string>;
  className?: string;
}

interface Props<T> {
  options: ReadonlyArray<ChoiceOption<T>>;
  value: T | null;
  onChange: (value: T) => void;
  /** Name of the group; `labelledBy` where it already stands on the page. */
  label?: string;
  labelledBy?: string;
  size?: 's' | 'm';
  className?: string;
}

/**
 * A row to choose from: a groove with an ivory stone that slides to what is chosen. One stop for Tab, the arrow keys
 * move the choice.
 */
export default function Choice<T extends string | number | boolean>({ options, value, onChange, label, labelledBy, size = 'm', className }: Props<T>) {
  const groove = useStone(value);
  const [asked, setAsked] = useState<T | null>(null);
  const chosen = options.findIndex((o) => o.value === value);
  const why = options.find((o) => o.value === asked)?.locked;
  return (
    <div className={`${className ? `${className} ` : ''}ui-choice is-${size}`}>
      <div className="ui-groove" role="radiogroup" aria-label={label} aria-labelledby={labelledBy} ref={groove} onKeyDown={radioKeys}>
        {options.map((o, i) => (
          <button
            type="button"
            role="radio"
            key={String(o.value)}
            aria-checked={i === chosen}
            aria-disabled={o.locked ? true : undefined}
            tabIndex={i === Math.max(chosen, 0) ? 0 : -1}
            data-qa={o.qa}
            {...o.data}
            className={`${o.className ? `${o.className} ` : ''}ui-cell${i === chosen ? ' is-chosen' : ''}${o.locked ? ' is-off' : ''}`}
            onClick={() => {
              setAsked(o.locked ? o.value : null);
              if (!o.locked && i !== chosen) onChange(o.value);
            }}
          >
            {i === chosen && <span className="ui-stone" />}
            <span className="ui-cell-label">
              {o.icon && <Icon name={o.icon} size={16} />}
              {o.label}
            </span>
            {o.note !== undefined && <span className="ui-cell-note">{o.note}</span>}
          </button>
        ))}
      </div>
      {options.some((o) => o.locked) && (
        <p className="ui-choice-why" role="status">
          {why}
        </p>
      )}
    </div>
  );
}
