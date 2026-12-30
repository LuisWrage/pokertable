import { soundEngine } from '../../audio/soundEngine';
import { feel } from '../../utils/feel';
import type { Preset } from '../common/game';

interface Props {
  presets: Preset[];
  /** Street total the raise controls show; the size with this amount is marked. */
  value: number;
  fmt: (n: number) => string;
  buttonClass: string;
  onPick: (total: number) => void;
}

/** The quick sizes as buttons: the amount that is bet, and above it in small type what share of the pot that is. */
export default function QuickSizes({ presets, value, fmt, buttonClass, onPick }: Props) {
  return presets.map((p) => {
    const amount = fmt(p.amount);
    return (
      <button
        key={p.id}
        type="button"
        className={`quick-size ${buttonClass} ${p.amount === value ? 'is-active' : ''}`}
        data-preset={p.id}
        aria-pressed={p.amount === value}
        onClick={() => {
          soundEngine.play('uiSwitch');
          if (p.amount !== value) feel('step');
          onPick(p.amount);
        }}
      >
        <span className="quick-size-share">{p.label}</span>
        <span className={`quick-size-amount ${amount.length >= 8 ? 'is-long' : amount.length >= 6 ? 'is-mid' : ''}`}>{amount}</span>
      </button>
    );
  });
}
