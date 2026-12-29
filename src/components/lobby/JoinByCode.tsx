import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { extractRoomCode } from '../../../shared/utils/tableCodes';
import { feel } from '../../utils/feel';
import { readRecentRooms, smartExtractRoomCode } from '../../utils/recentRooms';
import { StepHead, StepIcon, withNumbers } from './SetupRows';

interface Props {
  onBack: () => void;
  /** Goes to the table; false when nobody opened one with this code. */
  onJoin: (code: string) => Promise<boolean>;
}

/** "Mit Code beitreten": one field, and the own tables played last, one tap away. */
export default function JoinByCode({ onBack, onJoin }: Props) {
  const [input, setInput] = useState('');
  /** `code`: not a code at all. `table`: nobody opened a table with it. */
  const [error, setError] = useState<'code' | 'table' | null>(null);
  const [asking, setAsking] = useState(false);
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
    setError(null);
  };

  const join = async (code: string) => {
    setError(null);
    setAsking(true);
    const found = await onJoin(code);
    setAsking(false);
    if (found) return;
    setInput(code);
    feel('no');
    setError('table');
    if (mouse) fieldRef.current?.focus();
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const code = smartExtractRoomCode(input) ?? extractRoomCode(input);
    if (code) return void join(code);
    feel('no');
    setError('code');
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
              inputMode="text"
              autoComplete="off"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="go"
              aria-invalid={error !== null}
              aria-describedby={error ? 'lobby-join-error' : undefined}
            />
          </div>
          {/* The room for two lines of an error is always there: nothing moves when it comes. */}
          <div className="lc-code-says">
            {error && (
              <p className="lc-error" id="lobby-join-error" role="alert" data-qa="join-error">
                {error === 'table' ? (
                  'Diesen Tisch gibt es nicht. Prüf den Code oder frag nach einem neuen Link.'
                ) : (
                  <>Das ist kein gültiger Code. Er sieht so aus: <span className="lc-num is-code lc-nowrap">CLUB-XXXXX</span></>
                )}
              </p>
            )}
          </div>
          {recent.length > 0 && (
            <>
              <p className="lc-recent-label" id="join-recent">
                Zuletzt gespielt
              </p>
              <ul className="lc-recent" aria-labelledby="join-recent">
                {recent.map((r) => (
                  <li key={r.code}>
                    <button type="button" className="lc-set lc-recent-row" disabled={asking} onClick={() => void join(r.code)}>
                      <span>{withNumbers(r.label.replace(/\s*\/\s*/, '/').replace(' · ', ', '))}</span>
                      <span className="lc-recent-code lc-num is-code">{r.code}</span>
                      <StepIcon name="ahead" />
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        <div className="lc-setup-actions">
          <button type="submit" className="lc-cta" data-qa="casual-join" disabled={asking} aria-busy={asking}>
            <span>{asking ? 'Wird gesucht …' : 'Beitreten'}</span>
          </button>
        </div>
      </div>
    </form>
  );
}
