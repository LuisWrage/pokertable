import { useId, useState, type InputHTMLAttributes, type KeyboardEvent, type ReactNode } from 'react';
import Icon from './Icon';

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'size' | 'type' | 'value' | 'placeholder'> {
  /** Stands above the field and stays there. */
  label: ReactNode;
  /** Only for screen readers, where the word already stands beside the field. */
  labelHidden?: boolean;
  /** On the clock of this device, as inputs write it: "2026-12-28T20:00". Empty while nothing is chosen. */
  value: string;
  onChange: (value: string) => void;
  /** One quiet sentence below. An error takes its place. */
  hint?: ReactNode;
  /** What is wrong and what helps now. */
  error?: ReactNode;
}

const weekday = new Intl.DateTimeFormat('de-DE', { weekday: 'short' });
const date = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'short' });
const clock = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });

/** "Mo, 28. Dez., 20:00" */
function inWords(value: string): string | null {
  const at = new Date(value);
  return Number.isNaN(at.getTime()) ? null : `${weekday.format(at)}, ${date.format(at)}, ${clock.format(at)}`;
}

/** Keys that change a part of the date. Tab, Enter, Escape and the space bar, which opens the picker, do not. */
const TYPES = /^(?:[0-9a-z]|Arrow(?:Up|Down|Left|Right)|Backspace|Delete)$/i;

/**
 * Date and time. It looks like a `Field` and says its value in words; the input of the device lies on top, unseen. A tap
 * opens the picker of the device. Whoever types the date instead sees the parts of the input until the focus leaves.
 */
export default function DateField({ label, labelHidden, value, onChange, hint, error, id, className, onClick, onKeyDown, onBlur, ...input }: Props) {
  const autoId = useId();
  const field = id ?? autoId;
  const below = `${field}-below`;
  const [typing, setTyping] = useState(false);
  const words = inWords(value);
  const key = (e: KeyboardEvent<HTMLInputElement>) => {
    onKeyDown?.(e);
    if (TYPES.test(e.key) && !e.altKey && !e.ctrlKey && !e.metaKey) setTyping(true);
  };
  return (
    <div className={`${className ? `${className} ` : ''}ui-field${error ? ' is-wrong' : ''}`}>
      <label className={labelHidden ? 'kyoto-sr-only' : 'ui-field-label'} htmlFor={field}>
        {label}
      </label>
      <span className={`ui-field-box ui-date${typing ? ' is-typing' : ''}`}>
        <span className={`ui-date-words${words ? '' : ' is-empty'}`} aria-hidden="true">
          {words ?? 'Tag und Uhrzeit wählen'}
        </span>
        <Icon name={error ? 'warning' : 'calendar'} />
        <input
          autoComplete="off"
          {...input}
          type="datetime-local"
          id={field}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onClick={(e) => {
            onClick?.(e);
            try {
              e.currentTarget.showPicker();
            } catch {
              // No picker to open from here: the input takes what is typed.
            }
          }}
          onKeyDown={key}
          onBlur={(e) => {
            onBlur?.(e);
            setTyping(false);
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? below : undefined}
        />
      </span>
      {(error || hint) && (
        <p className={error ? 'ui-field-error' : 'ui-field-hint'} id={below} role={error ? 'alert' : undefined}>
          {error || hint}
        </p>
      )}
    </div>
  );
}
