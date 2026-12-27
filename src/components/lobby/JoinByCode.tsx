import { useEffect, useRef, useState, type FormEvent } from 'react';
import { extractRoomCode } from '../../../shared/utils/tableCodes';
import { readRecentRooms, smartExtractRoomCode } from '../../utils/recentRooms';
import Button from '../ui/Button';
import Field from '../ui/Field';
import { StepHead, useWholeLines } from './SetupRows';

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
  /** The code that is being looked up, and whether it stands in the field or in the list. */
  const [asking, setAsking] = useState<{ code: string; listed: boolean } | null>(null);
  const [recent] = useState(() => readRecentRooms(3));
  const [mouse] = useState(() => window.matchMedia('(pointer: fine)').matches);
  const fieldRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useWholeLines(listRef);
  // With a mouse the cursor waits in the field; on a phone the keyboard only comes when the field is tapped.
  useEffect(() => {
    if (mouse) fieldRef.current?.focus({ preventScroll: true });
  }, [mouse]);

  const change = (raw: string) => {
    // Smart paste: a pasted invite link or message collapses to its CLUB-XXXXX code.
    const looksPasted = raw.includes('/') || /\s/.test(raw.trim()) || raw.length > 24;
    const extracted = looksPasted ? smartExtractRoomCode(raw) : null;
    setInput(extracted ?? raw.toUpperCase());
    setError(null);
  };

  const join = async (code: string, listed = false) => {
    setError(null);
    setAsking({ code, listed });
    const found = await onJoin(code);
    setAsking(null);
    if (found) return;
    setInput(code);
    setError('table');
    if (mouse) fieldRef.current?.focus();
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const code = smartExtractRoomCode(input) ?? extractRoomCode(input);
    if (code) void join(code);
    else setError('code');
  };

  return (
    <form className="lc-step" data-qa="join-by-code" onSubmit={submit}>
      <StepHead title="Mit Code beitreten" backLabel="Zurück zur Auswahl" onBack={onBack} focusTitle={!mouse} />
      <div className="lc-set-list" ref={listRef}>
        <Field
          ref={fieldRef}
          id="lobby-join"
          label="Code oder Link"
          value={input}
          onChange={change}
          placeholder="CLUB-XXXXX"
          autoCapitalize="characters"
          spellCheck={false}
          enterKeyHint="go"
          error={
            error && (
              <span data-qa="join-error">
                {error === 'table' ? (
                  'Der Code passt zu keinem Tisch. Prüfe ihn oder frag noch einmal nach dem Link.'
                ) : (
                  <>Das ist noch kein Code. Er sieht so aus: <span className="lc-num lc-nowrap">CLUB-XXXXX</span></>
                )}
              </span>
            )
          }
        />
        {recent.length > 0 && (
          <div className="lc-recent">
            <h2 className="ui-subheading" id="join-recent">
              Zuletzt gespielt
            </h2>
            <ul aria-labelledby="join-recent">
              {recent.map((r) => {
                const label = r.label.replace(/\s*\/\s*/, '/');
                return (
                  <li className="ui-row" key={r.code}>
                    <span className="ui-row-text">
                      <span className="ui-row-name num">{r.code}</span>
                      <span className="ui-row-note num">{label}</span>
                    </span>
                    <Button size="s" className="lc-recent-row" aria-label={`Beitreten: ${r.code}, ${label}`} disabled={!!asking && asking.code !== r.code} loading={asking?.listed && asking.code === r.code} onClick={() => void join(r.code, true)}>
                      Beitreten
                    </Button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
      <div className="lc-step-foot">
        <Button kind="main" size="l" wide type="submit" data-qa="casual-join" disabled={asking?.listed} loading={!!asking && !asking.listed}>
          {asking && !asking.listed ? 'Tisch wird gesucht' : 'Beitreten'}
        </Button>
      </div>
    </form>
  );
}
