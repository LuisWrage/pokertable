import '../../styles/kyoto-bots.css';

interface Props {
  checked: boolean;
  onChange: (next: boolean) => void;
  id: string;
  disabled?: boolean;
  /** Quiet second line under the label. */
  note?: string;
}

/** Calm Kyoto switch for "Leere Plätze mit Bots füllen" (lobby and host drawer). */
export default function BotSwitch({ checked, onChange, id, disabled = false, note }: Props) {
  return (
    <label className={`kyoto-switch-row${disabled ? ' is-disabled' : ''}`} htmlFor={id}>
      <span className="kyoto-switch-text">
        <span className="kyoto-switch-label">Leere Plätze mit Bots füllen</span>
        {note && <span className="kyoto-switch-note">{note}</span>}
      </span>
      <input
        id={id}
        type="checkbox"
        role="switch"
        className="kyoto-switch-input"
        checked={checked}
        disabled={disabled}
        aria-checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="kyoto-switch" aria-hidden>
        <span className="kyoto-switch-knob" />
      </span>
    </label>
  );
}
