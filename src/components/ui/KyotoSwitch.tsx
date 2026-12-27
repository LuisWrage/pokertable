import { useId, type ReactNode } from 'react';
import { soundEngine } from '../../audio/soundEngine';
import Icon from './Icon';

interface SwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  id?: string;
  disabled?: boolean;
  /** Accessible name when the switch stands alone (no visible label). */
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
  className?: string;
}

/**
 * A groove with a round ivory knob that springs across; on is mint green with a check, so it is not the colour alone
 * that says so. A native <button role="switch">: Space and Enter toggle it without extra key handling.
 */
export function KyotoSwitch({
  checked,
  onChange,
  id,
  disabled = false,
  className,
  ...aria
}: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      id={id}
      aria-checked={checked}
      disabled={disabled}
      className={`kyoto-switch${className ? ` ${className}` : ''}`}
      onClick={() => {
        soundEngine.play('uiSwitch');
        onChange(!checked);
      }}
      {...aria}
    >
      <span className="kyoto-switch-mark" aria-hidden>
        <Icon name="check" size={16} />
      </span>
      <span className="kyoto-switch-thumb" aria-hidden />
    </button>
  );
}

interface RowProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: ReactNode;
  /** Quiet second line under the label. */
  note?: ReactNode;
  id?: string;
  disabled?: boolean;
}

/** A line of the settings: the word on the left, the switch on the right, the whole line is the target. */
export function KyotoSwitchRow({ checked, onChange, label, note, id, disabled = false }: RowProps) {
  const autoId = useId();
  const switchId = id ?? `kyoto-switch-${autoId}`;
  const labelId = `${switchId}-label`;
  const noteId = `${switchId}-note`;
  return (
    <label className={`kyoto-switch-row${disabled ? ' is-disabled' : ''}`} htmlFor={switchId}>
      <span className="kyoto-switch-text">
        <span className="kyoto-switch-label" id={labelId}>
          {label}
        </span>
        {note && (
          <span className="kyoto-switch-note" id={noteId}>
            {note}
          </span>
        )}
      </span>
      <KyotoSwitch
        id={switchId}
        checked={checked}
        onChange={onChange}
        disabled={disabled}
        aria-labelledby={labelId}
        aria-describedby={note ? noteId : undefined}
      />
    </label>
  );
}
