import { useId, type ReactNode } from 'react';
import '../../styles/kyoto-switch.css';
import { soundEngine } from '../../audio/soundEngine';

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
 * Tactile capsule switch (44 x 26, concentric 22px thumb, 2px inset).
 * A native <button role="switch"> so Space and Enter toggle it without extra key handling.
 * Pressing stretches the thumb to 26px; releasing glides it across and lets it settle round again.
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

/**
 * A full settings row: the whole surface is clickable and passes its press state on to the switch,
 * so the thumb stretches wherever the row is held down.
 */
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

export default KyotoSwitch;
