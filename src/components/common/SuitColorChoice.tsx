import { soundEngine } from '../../audio/soundEngine';
import { feel } from '../../utils/feel';
import { chooseSuitColors, useSuitColors, type SuitColors } from '../../cosmetics/suitColors';
import { radioKeys } from '../../utils/radioKeys';
import GlideMark from '../ui/GlideMark';
import { cardSrc } from './game';

const CHOICES: { colors: SuitColors; name: string; note: string }[] = [
  { colors: 'classic', name: 'Klassisch', note: 'Rot und Schwarz wie echte Karten' },
  { colors: 'four', name: 'Vierfarbig', note: 'Leichter auseinander\u00ADzuhalten' },
];
const ACES = ['AS', 'AH', 'AC', 'AD'] as const;

/** Both looks of the cards side by side, as pictures. A tap changes every open card at once. */
export default function SuitColorChoice() {
  const colors = useSuitColors();
  return (
    <div className="suit-choice" role="radiogroup" aria-label="Kartenfarben" data-qa="suit-choice" onKeyDown={radioKeys}>
      <GlideMark at={colors} />
      {CHOICES.map((c) => (
        <button
          key={c.colors}
          type="button"
          role="radio"
          aria-checked={c.colors === colors}
          tabIndex={c.colors === colors ? 0 : -1}
          className="suit-choice-option"
          data-qa={`suits-${c.colors}`}
          onClick={() => {
            soundEngine.play('uiSwitch');
            if (c.colors !== colors) feel('step');
            chooseSuitColors(c.colors);
          }}
        >
          <span className="suit-choice-cards" aria-hidden>
            {ACES.map((code) => <img key={code} src={cardSrc(code, c.colors)} width={140} height={196} alt="" draggable={false} />)}
          </span>
          <span className="suit-choice-name">{c.name}</span>
          <span className="suit-choice-note">{c.note}</span>
        </button>
      ))}
    </div>
  );
}
