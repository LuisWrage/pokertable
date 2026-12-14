export type PreAction = 'checkfold' | 'autocheck' | null;

interface Props {
  pre: PreAction;
  onChange: (next: PreAction) => void;
  /** Hero is all-in: no toggles, one quiet line. */
  allIn: boolean;
}

/** Idle bottom-right: ONLY two slim pre-action toggles (Check / Fold, Auto-Check). */
export default function PreActions({ pre, onChange, allIn }: Props) {
  if (allIn) {
    return (
      <div className="kyoto-pre kyoto-pre--whisper" role="status">
        All-In — Karten werden aufgedeckt
      </div>
    );
  }
  return (
    <div className="kyoto-pre" role="group" aria-label="Vorab-Aktionen">
      <button
        type="button"
        className={`kyoto-pre-toggle ${pre === 'checkfold' ? 'is-on' : ''}`}
        aria-pressed={pre === 'checkfold'}
        onClick={() => onChange(pre === 'checkfold' ? null : 'checkfold')}
      >
        <span className="kyoto-pre-led" aria-hidden="true" />
        Check / Fold
      </button>
      <button
        type="button"
        className={`kyoto-pre-toggle ${pre === 'autocheck' ? 'is-on' : ''}`}
        aria-pressed={pre === 'autocheck'}
        onClick={() => onChange(pre === 'autocheck' ? null : 'autocheck')}
      >
        <span className="kyoto-pre-led" aria-hidden="true" />
        Auto-Check
      </button>
    </div>
  );
}
