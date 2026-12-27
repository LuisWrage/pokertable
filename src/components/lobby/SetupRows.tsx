import { useEffect, useRef, type ReactNode } from 'react';
import Choice from '../ui/Choice';
import IconButton from '../ui/IconButton';

/** Numbers with figures of one width inside a sentence: "10/20 · 6 Plätze". */
export function withNumbers(text: string): ReactNode[] {
  return text.split(/(\d[\d./]*)/).map((part, i) => (i % 2 ? <span className="lc-num" key={i}>{part}</span> : part));
}

/** The groove of a setting. */
export const ChoiceRail = Choice;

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
      <IconButton icon="arrow-left" label={backLabel} data-qa="setup-back" onClick={onBack} />
      <h2 className="ui-title" ref={ref} tabIndex={-1}>
        {title}
      </h2>
    </div>
  );
}

interface RowProps {
  label: string;
  id: string;
  /** Second, quieter line under the label. */
  note?: ReactNode;
  children: ReactNode;
}

/** One setting per line: what it is on the left, its value on the right. All values share both edges. */
export function SetupRow({ label, id, note, children }: RowProps) {
  return (
    <div className="lc-set">
      <div className="lc-set-name">
        <span id={id}>{label}</span>
        {note && <span className="lc-set-note">{note}</span>}
      </div>
      <div className="lc-set-value">{children}</div>
    </div>
  );
}
