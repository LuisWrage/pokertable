export type { PreAction } from '../../utils/actionSession';
import type { PreAction } from '../../utils/actionSession';

interface Props {
  pre: PreAction;
  onChange: (next: PreAction) => void;
  /** Hero is all-in: no toggles, one quiet line. */
  allIn: boolean;
  /** Docked in the right action column (stacked, 44px touch targets). */
  column?: boolean;
}

/** Idle bottom-right: ONLY two slim pre-action toggles (Check / Fold, Auto-Check). */
export default function PreActions({ pre, onChange, allIn, column = false }: Props) {
  if (allIn) {
    return (
      <div className={`kyoto-pre kyoto-pre--whisper${column ? ' is-column' : ''}`} role="status">
        All-In. Karten werden aufgedeckt.
      </div>
    );
  }
  return (
    <div className={`kyoto-pre${column ? ' is-column' : ''}`} role="group" aria-label="Vorab-Aktionen" data-qa="pre-actions">
      <button
        type="button"
        className={`kyoto-pre-toggle ${pre === 'checkfold' ? 'is-on' : ''}`}
        data-pre="checkfold"
        aria-pressed={pre === 'checkfold'}
        onClick={() => onChange(pre === 'checkfold' ? null : 'checkfold')}
      >
        <span className="kyoto-pre-led" aria-hidden="true" />
        Check / Fold
      </button>
      <button
        type="button"
        className={`kyoto-pre-toggle ${pre === 'autocheck' ? 'is-on' : ''}`}
        data-pre="autocheck"
        aria-pressed={pre === 'autocheck'}
        onClick={() => onChange(pre === 'autocheck' ? null : 'autocheck')}
      >
        <span className="kyoto-pre-led" aria-hidden="true" />
        Auto-Check
      </button>
    </div>
  );
}
