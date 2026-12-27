import { useId, type InputHTMLAttributes, type ReactNode, type Ref } from 'react';
import Icon from './Icon';

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'size' | 'value'> {
  /** Stands above the field and stays there while somebody types. */
  label: ReactNode;
  /** Only for screen readers, where the heading above already says it. */
  labelHidden?: boolean;
  value: string;
  onChange: (value: string) => void;
  /** One quiet sentence below. An error takes its place. */
  hint?: ReactNode;
  /** What is wrong and what helps now. */
  error?: ReactNode;
  /** Small word inside the field on the right ("Chips"). */
  unit?: ReactNode;
  /** A button on the same line. */
  action?: ReactNode;
  ref?: Ref<HTMLInputElement>;
}

/** A field to type in: ivory, sunk in, 44 high. Text, password, number, date: whatever `type` says. */
export default function Field({ label, labelHidden, value, onChange, hint, error, unit, action, id, className, ref, ...input }: Props) {
  const autoId = useId();
  const field = id ?? autoId;
  const below = `${field}-below`;
  return (
    <div className={`${className ? `${className} ` : ''}ui-field${error ? ' is-wrong' : ''}`}>
      <label className={labelHidden ? 'kyoto-sr-only' : 'ui-field-label'} htmlFor={field}>
        {label}
      </label>
      <div className="ui-field-line">
        <span className="ui-field-box">
          <input
            autoComplete="off"
            {...input}
            id={field}
            ref={ref}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error || hint ? below : undefined}
          />
          {unit && <span className="ui-field-unit">{unit}</span>}
          {error && <Icon name="warning" size={20} />}
        </span>
        {action}
      </div>
      {(error || hint) && (
        <p className={error ? 'ui-field-error' : 'ui-field-hint'} id={below} role={error ? 'alert' : undefined}>
          {error || hint}
        </p>
      )}
    </div>
  );
}
