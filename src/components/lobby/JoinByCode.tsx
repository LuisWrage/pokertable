import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { extractRoomCode } from '../../hooks/useRoute';
import { readRecentRooms, smartExtractRoomCode } from '../../utils/recentRooms';
import { StepHead, withNumbers } from './SetupRows';

interface Props {
  onBack: () => void;
  onJoin: (code: string) => void;
}

/** "Mit Code beitreten": one field, and the own tables played last, one tap away. */
export default function JoinByCode({ onBack, onJoin }: Props) {
  const [input, setInput] = useState('');
  const [error, setError] = useState(false);
  const [recent] = useState(() => readRecentRooms(3));
  const [mouse] = useState(() => window.matchMedia('(pointer: fine)').matches);
  const fieldRef = useRef<HTMLInputElement>(null);
  // With a mouse the cursor waits in the field; on a phone the keyboard only comes when the field is tapped.
  useEffect(() => {
    if (mouse) fieldRef.current?.focus({ preventScroll: true });
  }, [mouse]);

  const change = (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    // Smart paste: a pasted invite link or message collapses to its CLUB-XXXXX code.
    const looksPasted = raw.includes('/') || /\s/.test(raw.trim()) || raw.length > 24;
    const extracted = looksPasted ? smartExtractRoomCode(raw) : null;
    setInput(extracted ?? raw.toUpperCase());
    setError(false);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const code = smartExtractRoomCode(input) ?? extractRoomCode(input);
    if (code) onJoin(code);
    else setError(true);
  };

  return (
    <form className="lc-setup" data-qa="join-by-code" onSubmit={submit}>
      <div className="lc-setup-side">
        <StepHead title="Mit Code beitreten" backLabel="Zurück zur Auswahl" onBack={onBack} focusTitle={!mouse} />
      </div>
      <div className="lc-setup-body">
        <div className="lc-set-list">
          <div className={`lc-code${error ? ' is-invalid' : ''}`}>
            <label className="lc-code-label" htmlFor="lobby-join">
              Raumcode oder Einladungslink
            </label>
            <input
              className="lc-code-input lc-num"
              id="lobby-join"
              ref={fieldRef}
              value={input}
              onChange={change}
              placeholder="CLUB-XXXXX"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              enterKeyHint="go"
              aria-invalid={error}
              aria-describedby={error ? 'lobby-join-error' : undefined}
            />
          </div>
          {error && (
            <p className="lc-error" id="lobby-join-error" role="alert" data-qa="join-error">
              Das ist kein gültiger Code. Er sieht so aus: <span className="lc-num lc-nowrap">CLUB-XXXXX</span>
            </p>
          )}
          {recent.length > 0 && (
            <>
              <p className="lc-recent-label" id="join-recent">
                Zuletzt gespielt
              </p>
              <ul className="lc-recent" aria-labelledby="join-recent">
                {recent.map((r) => (
                  <li key={r.code}>
                    <button type="button" className="lc-set lc-recent-row" onClick={() => onJoin(r.code)}>
                      <span>{withNumbers(r.label.replace(/\s*\/\s*/, '/'))}</span>
                      <span className="lc-recent-code lc-num">{r.code}</span>
                      <span className="kyoto-ui-icon kyoto-ui-icon--chevron-down" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <div className="lc-setup-actions">
          <button type="submit" className="lc-cta" data-qa="casual-join">
            Beitreten
          </button>
        </div>
      </div>
    </form>
  );
}
