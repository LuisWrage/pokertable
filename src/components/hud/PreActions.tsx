import type { PreAction } from '../../utils/actionSession';
import Toggle from '../ui/Toggle';

interface Props {
  pre: PreAction;
  onChange: (next: PreAction) => void;
  /** Hero is all-in: nothing to choose, one quiet line. */
  allIn: boolean;
  /** In the dock of a phone held upright. */
  dock?: boolean;
  /** Docked in the right action column. */
  column?: boolean;
}

const CHOICES = [['checkfold', 'Check oder Fold'], ['autocheck', 'Auto-Check']] as const;

/**
 * Before the own turn: two flat switches that only set something for later. Each stands exactly where the button will stand
 * that does the same, "Check oder Fold" on Fold and "Auto-Check" on Check.
 */
export default function PreActions({ pre, onChange, allIn, dock = false, column = false }: Props) {
  const name = `act-pre ${dock ? 'm-dock m-dock--pre' : `kyoto-pre${column ? ' is-column' : ''}`}`;
  if (allIn) {
    return (
      <p className={`${name} act-whisper`} role="status">
        All-In. Karten werden aufgedeckt.
      </p>
    );
  }
  return (
    <div className={name} role="group" aria-label="Vorab-Aktionen" tabIndex={-1} data-own-keys data-qa="pre-actions">
      {CHOICES.map(([id, word]) => (
        <Toggle key={id} className={dock ? 'm-pre' : 'kyoto-pre-toggle'} data-pre={id} on={pre === id} onChange={(on) => onChange(on ? id : null)}>
          {word}
        </Toggle>
      ))}
    </div>
  );
}
