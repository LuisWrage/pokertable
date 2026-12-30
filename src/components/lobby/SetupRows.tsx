import { useEffect, useRef, type ReactNode } from 'react';
import { feel } from '../../utils/feel';
import { radioKeys } from '../../utils/radioKeys';
import GlideMark from '../ui/GlideMark';

/** Numbers in figures of equal width, words as they are: "10/20, 6 Plätze". */
export function withNumbers(text: string): ReactNode[] {
  return text.split(/(\d[\d./]*)/).map((part, i) => (i % 2 ? <span className="lc-num" key={i}>{part}</span> : part));
}

const STEP_ICONS = {
  back: 'M14.5 5.5 8 12l6.5 6.5',
  ahead: 'M9.5 5.5 16 12l-6.5 6.5',
  down: 'm6 9.5 6 6 6-6',
  less: 'M6 12h12',
  more: 'M6 12h12M12 6v12',
};

/** The line signs of the steps: 24x24, round ends. */
export function StepIcon({ name }: { name: keyof typeof STEP_ICONS }) {
  return (
    <svg className="lc-step-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={STEP_ICONS[name]} />
    </svg>
  );
}

interface StepHeadProps {
  title: string;
  backLabel: string;
  onBack: () => void;
  /** Off where the step puts the cursor into its own field. */
  focusTitle?: boolean;
}

/** One line per step: the way back and where you are. Takes the focus, so the step is also announced. */
export function StepHead({ title, backLabel, onBack, focusTitle = true }: StepHeadProps) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusTitle) ref.current?.focus({ preventScroll: true });
  }, [focusTitle]);
  return (
    <div className="lc-step-head">
      <button type="button" className="lc-step-back" data-qa="setup-back" aria-label={backLabel} title={backLabel} onClick={onBack}>
        <StepIcon name="back" />
      </button>
      <h2 className="lc-step-title" ref={ref} tabIndex={-1}>
        {title}
      </h2>
    </div>
  );
}

interface RailOption<T> {
  value: T;
  label: ReactNode;
  qa?: string;
}

interface RailProps<T> {
  options: ReadonlyArray<RailOption<T>>;
  value: T;
  onChange: (value: T) => void;
  labelledBy: string;
  className?: string;
}

/**
 * Equal cells in a rail (`rail.css`); the plate glides to the chosen one.
 * One tab stop, arrow keys move the choice.
 */
export function ChoiceRail<T extends string | number | boolean>({ options, value, onChange, labelledBy, className }: RailProps<T>) {
  return (
    <div className={`lc-rail rail${className ? ` ${className}` : ''}`} role="radiogroup" aria-labelledby={labelledBy} onKeyDown={radioKeys}>
      <GlideMark at={String(value)} />
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            key={String(o.value)}
            data-qa={o.qa}
            className={`lc-rail-option${active ? ' is-active' : ''}`}
            onClick={() => {
              if (!active) feel('step');
              onChange(o.value);
            }}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

interface RowProps {
  label: string;
  id: string;
  /** Second, quieter line under the label. */
  note?: ReactNode;
  htmlFor?: string;
  children: ReactNode;
}

/** One setting per line: what it is on the left, its value on the right. */
export function SetupRow({ label, id, note, htmlFor, children }: RowProps) {
  const Label = htmlFor ? 'label' : 'span';
  return (
    <div className="lc-set">
      <div className="lc-set-name">
        <Label id={id} {...(htmlFor ? { htmlFor } : {})}>
          {label}
        </Label>
        {note && <span className="lc-set-note">{note}</span>}
      </div>
      {children}
    </div>
  );
}
