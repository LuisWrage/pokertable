import { useMemo, useState, type Ref } from 'react';
import type { PublicTableState } from '../../../shared/types/protocol';
import { getCoarseSliderStep, stepBetAmount } from '../../utils/betRounding';
import { buildPresets, type ActionOptions } from '../common/game';
import Button from '../ui/Button';
import IconButton from '../ui/IconButton';
import AmountField from './AmountField';
import KyotoPrecisionSlider from './KyotoPrecisionSlider';
import QuickSizes from './QuickSizes';

interface Props {
  state: PublicTableState;
  opts: ActionOptions;
  /** Street total the controls show. */
  value: number;
  /** The amount was chosen by the player (not only the minimum offered at first): its quick size lies as a stone. */
  chosen: boolean;
  fmt: (n: number) => string;
  onAmount: (total: number) => void;
  onConfirm: () => void;
  sliderRef?: Ref<HTMLDivElement>;
  /** Where it stands: above the dock of a phone, in the action column, in the console of the desktop. */
  place: 'dock' | 'column' | 'console';
  /** The dock closes it again. */
  onClose?: () => void;
}

const HOOKS = {
  dock: { className: 'm-raise', 'data-qa': 'raise-drawer' },
  column: { className: 'kyoto-col-size', 'data-qa': 'col-size' },
  console: { className: 'kyoto-presets', 'data-qa': 'console-size' },
};

/** Quick sizes, slider and the amount to type with minus and plus: the same controls everywhere, each place lays them out. */
export default function BetSizer({ state, opts, value, chosen, fmt, onAmount, onConfirm, sliderRef, place, onClose }: Props) {
  const step = getCoarseSliderStep(state.config.bigBlind);
  const presets = useMemo(() => buildPresets(state, opts), [state, opts]);
  // Short column: the quick sizes swap in for the amount, in exactly the same height.
  const [quickOpen, setQuickOpen] = useState(false);
  const { className, ...qa } = HOOKS[place];
  const word = opts.aggressiveKind === 'bet' ? 'Bet' : 'Raise auf';
  return (
    <div className={`bet-size ${className}${quickOpen ? ' is-quick' : ''}`} role="group" aria-label="Einsatz" {...qa}>
      <div className="bet-picks">
        <QuickSizes
          presets={presets}
          state={state}
          toCall={opts.toCall}
          value={chosen ? value : null}
          fmt={fmt}
          onPick={(total) => {
            onAmount(total);
            setQuickOpen(false);
          }}
        />
        {place === 'dock' && <IconButton icon="close" label="Betrag schließen" hint="none" data-qa="raise-close" onClick={onClose} />}
        {place === 'column' && <IconButton className="bet-picks-close" icon="close" label="Schnellwahl schließen" hint="none" onClick={() => setQuickOpen(false)} />}
      </div>
      {place === 'column' && (
        <Button size="s" kind="quiet" className="bet-more" aria-expanded={quickOpen} data-qa="col-more" onClick={() => setQuickOpen(true)}>
          Schnellwahl
        </Button>
      )}
      <KyotoPrecisionSlider ref={sliderRef} min={opts.minTo} max={opts.maxTo} value={value} step={step} onChange={onAmount} valueText={(v) => `${word} ${fmt(v)}`} />
      <AmountField
        value={value}
        min={opts.minTo}
        max={opts.maxTo}
        onAmount={onAmount}
        onConfirm={onConfirm}
        onStep={(dir) => onAmount(stepBetAmount(value, dir, opts.minTo, opts.maxTo, step, false))}
      />
    </div>
  );
}
