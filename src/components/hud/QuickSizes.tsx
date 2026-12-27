import type { PublicTableState } from '../../../shared/types/protocol';
import { soundEngine } from '../../audio/soundEngine';
import { potShare, type Preset } from '../common/game';
import Choice from '../ui/Choice';

interface Props {
  presets: Preset[];
  state: PublicTableState;
  toCall: number;
  /** Street total of the chosen amount; the size with this amount lies as a stone. */
  value: number | null;
  fmt: (n: number) => string;
  onPick: (total: number) => void;
}

/** The quick sizes: the amount that is bet, and above it in small type what share of the pot that is. */
export default function QuickSizes({ presets, state, toCall, value, fmt, onPick }: Props) {
  return (
    <Choice
      className={`quick-sizes is-${presets.length}`}
      label="Schnellwahl"
      value={value}
      onChange={(total: number) => {
        soundEngine.play('uiSwitch');
        onPick(total);
      }}
      options={presets.map((p) => {
        const amount = fmt(p.amount);
        return {
          value: p.amount,
          data: { 'data-preset': p.id },
          label: (
            <span className="quick-size">
              <span className="quick-size-share">{potShare(p, state, toCall)}</span>
              <span className={`quick-size-amount${amount.length > 7 ? ' is-long' : amount.length > 5 ? ' is-mid' : ''}`}>{amount}</span>
            </span>
          ),
        };
      })}
    />
  );
}
