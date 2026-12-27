import { soundEngine } from '../../audio/soundEngine';
import { chooseSuitColors, useSuitColors, type SuitColors } from '../../cosmetics/suitColors';
import Choice from '../ui/Choice';
import { cardSrc } from './game';

const LOOKS: { colors: SuitColors; name: string; note: string }[] = [
  { colors: 'classic', name: 'Klassisch', note: 'Rot und Schwarz wie echte Karten' },
  { colors: 'four', name: 'Vierfarbig', note: 'Leichter auseinander\u00ADzuhalten' },
];
const ACES = ['AS', 'AH', 'AC', 'AD'] as const;

const OPTIONS = LOOKS.map(({ colors, name, note }) => ({
  value: colors,
  label: (
    <>
      <span className="suit-choice-cards" aria-hidden>
        {ACES.map((code) => <img key={code} src={cardSrc(code, colors)} width={140} height={196} alt="" draggable={false} />)}
      </span>
      {name}
    </>
  ),
  note,
  qa: `suits-${colors}`,
  className: 'suit-choice-option',
}));

/** Both looks of the cards side by side, as pictures. A tap changes every open card at once. */
export default function SuitColorChoice() {
  return (
    <Choice
      className="suit-choice"
      label="Kartenfarben"
      options={OPTIONS}
      value={useSuitColors()}
      onChange={(colors) => {
        soundEngine.play('uiSwitch');
        chooseSuitColors(colors);
      }}
    />
  );
}
