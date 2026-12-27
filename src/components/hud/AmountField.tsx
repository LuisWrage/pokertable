import { useState, type CSSProperties } from 'react';
import { parseChipAmount } from '../../utils/betRounding';
import { fmtInt } from '../../../shared/utils/format';
import { clamp } from '../common/game';
import Field from '../ui/Field';
import IconButton from '../ui/IconButton';

interface Props {
  value: number;
  min: number;
  max: number;
  onAmount: (total: number) => void;
  onConfirm: () => void;
  onStep: (dir: 1 | -1) => void;
}

/**
 * The bet as a number to type, in chips and in German notation, with minus and plus at its ends. Every legal amount
 * counts at once; one outside the limits is corrected in the field first, so Enter never sends a number the player has
 * not seen.
 */
export default function AmountField({ value, min, max, onAmount, onConfirm, onStep }: Props) {
  const [typed, setTyped] = useState<string | null>(null);

  const change = (text: string) => {
    setTyped(text);
    const amount = parseChipAmount(text);
    if (amount !== null) onAmount(clamp(amount, min, max));
  };

  const enter = () => {
    const amount = typed === null ? value : parseChipAmount(typed);
    setTyped(null);
    if (amount === value) onConfirm();
  };

  const digits = fmtInt(max).length;
  return (
    // As wide as the largest amount of this turn needs it.
    <div className={`bet-amount${digits > 8 ? ' is-long' : ''}`} style={{ '--digits': digits } as CSSProperties}>
      <IconButton className="m-step on-ivory" icon="minus" label="Weniger" size={20} hint="none" data-qa="col-minus" disabled={value <= min} onClick={() => onStep(-1)} />
      <Field
        label="Betrag"
        labelHidden
        aria-label="Betrag"
        inputMode="numeric"
        enterKeyHint="done"
        value={typed ?? fmtInt(value)}
        onChange={change}
        onFocus={(e) => e.target.select()}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.repeat) return;
          e.preventDefault();
          enter();
        }}
        onBlur={() => setTyped(null)}
      />
      <IconButton className="m-step on-ivory" icon="plus" label="Mehr" size={20} hint="none" data-qa="col-plus" disabled={value >= max} onClick={() => onStep(1)} />
    </div>
  );
}
