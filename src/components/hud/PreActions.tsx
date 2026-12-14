export type PreAction = 'checkfold' | 'autocheck' | null;

interface Props {
  pre: PreAction;
  onChange: (next: PreAction) => void;
  /** Hero is all-in: no toggles, one quiet line. */
  allIn: boolean;
}

/** Slim idle controls at the bottom-right corner while it is not the hero's turn. */
export default function PreActions({ pre, onChange, allIn }: Props) {
  if (allIn) {
    return (
      <div className="hud-pre hud-pre--whisper" role="status">
        All-In — Karten werden aufgedeckt
      </div>
    );
  }
  return (
    <div className="hud-pre" role="group" aria-label="Vorab-Aktionen">
      <button
        type="button"
        className={`hud-toggle ${pre === 'checkfold' ? 'is-on' : ''}`}
        aria-pressed={pre === 'checkfold'}
        onClick={() => onChange(pre === 'checkfold' ? null : 'checkfold')}
      >
        <span className="hud-toggle-led" aria-hidden="true" />
        Check / Fold
      </button>
      <button
        type="button"
        className={`hud-toggle ${pre === 'autocheck' ? 'is-on' : ''}`}
        aria-pressed={pre === 'autocheck'}
        onClick={() => onChange(pre === 'autocheck' ? null : 'autocheck')}
      >
        <span className="hud-toggle-led" aria-hidden="true" />
        Auto-Check
      </button>
    </div>
  );
}
