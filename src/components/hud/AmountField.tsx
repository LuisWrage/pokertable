import { useState } from 'react';
import { parseChipAmount } from '../../utils/betRounding';
import { clamp } from '../common/game';
import { fmtChips } from '../../../shared/utils/format';

interface Props {
  value: number;
  min: number;
  max: number;
  onAmount: (total: number) => void;
  onConfirm: () => void;
}

/**
 * The bet as a number to type, in chips and in German notation. Every legal amount counts at once; one outside the
 * limits is corrected in the field first, so Enter never sends a number the player has not seen.
 */
export default function AmountField({ value, min, max, onAmount, onConfirm }: Props) {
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

  return (
    <input
      className="kyoto-slider-val"
      type="text"
      inputMode="numeric"
      autoComplete="off"
      value={typed ?? fmtChips(value)}
      onFocus={(e) => e.target.select()}
      onChange={(e) => change(e.target.value)}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || e.repeat) return;
        e.preventDefault();
        enter();
      }}
      onBlur={() => setTyped(null)}
      aria-label="Betrag"
    />
  );
}
