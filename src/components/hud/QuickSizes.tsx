import { soundEngine } from '../../audio/soundEngine';
import type { Preset } from '../common/game';
import Choice from '../ui/Choice';

interface Props {
  presets: Preset[];
  /** Street total of the chosen amount; the size with this amount lies as a stone. */
  value: number | null;
  fmt: (n: number) => string;
  onPick: (total: number) => void;
}

const WHY = { 'zu hoch': 'Dafür reichen deine Chips nicht.', 'zu klein': 'Das ist weniger als der kleinste erlaubte Einsatz.' };

/** The quick sizes: the amount that is bet, and above it in smaller type what it means. */
export default function QuickSizes({ presets, value, fmt, onPick }: Props) {
  return (
    <Choice
      className="quick-sizes"
      label="Schnellwahl"
      value={presets.find((p) => p.amount !== null && p.amount === value)?.id ?? null}
      onChange={(id) => {
        const total = presets.find((p) => p.id === id)?.amount;
        if (!total) return;
        soundEngine.play('uiSwitch');
        onPick(total);
      }}
      options={presets.map((p) => {
        const amount = p.amount === null ? null : fmt(p.amount);
        return {
          value: p.id,
          data: { 'data-preset': p.id },
          locked: p.off && WHY[p.off],
          label: (
            <span className="quick-size">
              <span className="quick-size-share">{p.label}</span>
              {amount === null ? (
                <span className="quick-size-off">{p.off}</span>
              ) : (
                <span className={`quick-size-amount${amount.length > 7 ? ' is-long' : amount.length > 5 ? ' is-mid' : ''}`}>{amount}</span>
              )}
            </span>
          ),
        };
      })}
    />
  );
}
