import { watchCasual } from '../../utils/publicCasual';
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import presets from '../../config/lobby-presets.json';
import { soundEngine } from '../../audio/soundEngine';
import { extractRoomCode, generateInviteKey, generateRoomCode, roomUrl, splitInviteCode } from '../../hooks/useRoute';
import { isUnknownTable, openOwnTable } from '../../room/ownTable';
import { saveCreateParams, type CreateParams } from '../../room/roomSession';
import { randomCode } from '../../utils/randomCode';
import { readRecentRooms, recordRecentRoom, smartExtractRoomCode, type RecentRoom } from '../../utils/recentRooms';
import { copyText } from '../../utils/copyText';
import { fmtChips } from '../../utils/format';
import type { CasualPreview } from './stageScene';

interface Props {
  navigate: (path: string) => void;
  active: boolean;
  /** Live blinds / stack / seats for the table above. */
  onPreview: (preview: CasualPreview) => void;
}

interface StakePreset {
  id: string;
  label: string;
  smallBlind: number;
  bigBlind: number;
  defaultStack: number;
  chipAccentColor: string;
}

const STAKES: readonly StakePreset[] = presets.stakePresets;
const SEAT_OPTIONS: readonly number[] = presets.seatOptions;
const TIMER_OPTIONS: readonly number[] = presets.timerOptionsSec;
const DEFAULT_STAKE = STAKES[0] as StakePreset;
const DEFAULT_TIMER = 25;
const DEFAULT_SEATS = 6;
const DEFAULT_STACK_BB = 100;
const MIN_STACK_BB = 10;
const MAX_STACK_BB = 1000;
const MAX_PASSWORD = 64;

const blindsLabel = (p: StakePreset) => `${p.smallBlind}/${p.bigBlind}`;

/**
 * Casual in the same edge-anchored console as Competitive: one vertical hairline divides "Neuen Tisch eröffnen"
 * from "Mit Code beitreten". Same rules, validation and room hand-off as before: only the shell changed.
 */
export default function CasualDock({ navigate, active, onPreview }: Props) {
  const [setupOpen, setSetupOpen] = useState(false);
  const [finding, setFinding] = useState(false);
  const [watchError, setWatchError] = useState('');
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => { pending.current?.abort(); pending.current = null; }, [active]);
  useEffect(() => { if (!active) setFinding(false); }, [active]);
  async function watch() {
    if (pending.current) return;
    soundEngine.unlock();
    const controller = new AbortController();
    pending.current = controller;
    setFinding(true);
    setWatchError('');
    try {
      const code = await watchCasual(undefined, controller.signal);
      if (!controller.signal.aborted) navigate('/room/' + code);
    } catch (e) {
      if (!controller.signal.aborted) setWatchError(e instanceof Error ? e.message : 'Bitte erneut versuchen.');
    } finally {
      if (pending.current === controller) { pending.current = null; setFinding(false); }
    }
  }
  const [stake, setStake] = useState<StakePreset>(DEFAULT_STAKE);
  const [seats, setSeats] = useState(DEFAULT_SEATS);
  // Start stack is chosen in big blinds, so it follows the blinds automatically (default 100 × BB).
  const [stackBB, setStackBB] = useState(DEFAULT_STACK_BB);
  const [timer, setTimer] = useState(DEFAULT_TIMER);
  const [password, setPassword] = useState('');
  const [isPublic, setIsPublic] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const [copied, setCopied] = useState(false);
  const [joinInput, setJoinInput] = useState('');
  /** `code`: not a code at all. `table`: nobody opened a table with it. */
  const [joinError, setJoinError] = useState<'code' | 'table' | null>(null);
  const [asking, setAsking] = useState(false);
  const joinActionsRef = useRef<HTMLDivElement>(null);
  // The error opens above the action: bring both back into view, so the retry is never below the visible menu.
  useEffect(() => {
    if (joinError) joinActionsRef.current?.scrollIntoView({ block: 'nearest' });
  }, [joinError]);
  const [recent, setRecent] = useState<RecentRoom[]>(() => readRecentRooms(2));

  const { smallBlind: sb, bigBlind: bb } = stake;
  const stackValid = Number.isInteger(stackBB) && stackBB >= MIN_STACK_BB && stackBB <= MAX_STACK_BB;
  const stack = stackBB * bb;
  const link = useMemo(() => (created ? roomUrl(created) : ''), [created]);

  useEffect(() => {
    if (active) onPreview({ smallBlind: sb, bigBlind: bb, stackBB, seats });
  }, [active, sb, bb, stackBB, seats, onPreview]);

  useEffect(() => {
    if (active) setRecent(readRecentRooms(2));
  }, [active]);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    soundEngine.unlock();
    if (!stackValid || opening) return;
    const code = generateRoomCode();
    const inviteKey = isPublic ? generateInviteKey() : undefined;
    const rules: CreateParams = {
      creator: randomCode(16),
      sb,
      bb,
      stack,
      timer,
      seats,
      visibility: isPublic ? 'public' : 'private',
      ...(inviteKey ? { inviteKey } : {}),
      ...(!isPublic && password.trim() ? { pw: password.trim() } : {}),
    };
    saveCreateParams(code, rules);
    setOpening(true);
    await openOwnTable(code, rules);
    setOpening(false);
    const inviteCode = inviteKey ? `${code}-${inviteKey}` : code;
    recordRecentRoom(inviteCode, `${blindsLabel(stake)} · ${seats} Plätze`);
    setRecent(readRecentRooms(2));
    setCreated(inviteCode);
    setCopied(false);
  };

  const copy = async () => {
    soundEngine.unlock();
    const ok = await copyText(link);
    setCopied(ok);
    if (ok) window.setTimeout(() => setCopied(false), 2200);
  };

  const onJoinInput = (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    // Smart paste: a pasted invite link or message collapses to its CLUB-XXXXX code.
    const looksPasted = raw.includes('/') || /\s/.test(raw.trim()) || raw.length > 24;
    const extracted = looksPasted ? smartExtractRoomCode(raw) : null;
    setJoinInput(extracted ?? raw.toUpperCase());
    setJoinError(null);
  };

  const join = async (e: FormEvent) => {
    e.preventDefault();
    soundEngine.unlock();
    if (asking) return;
    const code = smartExtractRoomCode(joinInput) ?? extractRoomCode(joinInput);
    if (!code) {
      setJoinError('code');
      return;
    }
    setAsking(true);
    const unknown = await isUnknownTable(splitInviteCode(code).roomCode);
    setAsking(false);
    if (unknown) {
      setJoinError('table');
      return;
    }
    recordRecentRoom(code);
    navigate(`/room/${code}`);
  };

  if (!setupOpen) return (
    <section className="lc-dock lc-dock--casual" data-qa="casual-lobby" aria-label="Casual">
      <div className="lc-split casual-paths">
        <div className="lc-pane lc-pane--create">
          <h2 className="lc-pane-title">Eigener Tisch</h2>
          <p className="lc-pane-note">Privat mit Freunden oder offen für alle. Auch zum Beitreten per Code.</p>
          <button type="button" className="lc-ghost" data-qa="casual-create-open" disabled={finding}
            onClick={() => setSetupOpen(true)}>Tisch erstellen</button>
        </div>
        <div className="lc-pane lc-pane--join">
          <h2 className="lc-pane-title">Öffentliche Runde</h2>
          <p className="lc-pane-note">Erst zuschauen, dann mit 100 BB einsteigen.</p>
          {watchError && <p className="lc-error" role="alert">{watchError}</p>}
          <button type="button" className="lc-cta" data-qa="casual-public" disabled={finding}
            onClick={() => void watch()}>{finding ? 'Tisch wird gesucht …' : 'Öffentlicher Runde beitreten'}</button>
        </div>
      </div>
    </section>
  );
  return (
    <section className="lc-dock lc-dock--casual" data-qa="casual-lobby" aria-label="Casual">
      <button type="button" className="lc-text-btn casual-back" onClick={() => setSetupOpen(false)}>‹ Zurück zur Auswahl</button>
      <div className="lc-split">
        {created ? (
          <div className="lc-pane lc-pane--create" data-qa="casual-created">
            <div className="lc-pane-head">
              <h2 className="lc-pane-title">Dein Tisch ist bereit</h2>
              <p className="lc-pane-note">
                Blinds <span className="lc-num">{blindsLabel(stake)}</span>, <span className="lc-num">{seats}</span> Plätze.{' '}
                {isPublic
                  ? 'Jeder kann dazukommen. Wer deinen Link nutzt, hat Vorrang, wenn der Tisch voll ist.'
                  : 'Nur wer den Link hat, kommt an den Tisch.'}
              </p>
            </div>
            <div className="lc-fields">
              <div className="lc-field lc-field--wide">
                <label className="lc-label" htmlFor="lobby-invite">
                  Einladungslink · <span className="lc-num">{created}</span>
                </label>
                <div className="lc-inline">
                  <input
                    className="lc-line-input lc-num"
                    id="lobby-invite"
                    readOnly
                    value={link}
                    onFocus={(e) => e.currentTarget.select()}
                  />
                  <button type="button" className="lc-text-btn" onClick={() => void copy()} aria-live="polite">
                    {copied ? 'Kopiert' : 'Link kopieren'}
                  </button>
                </div>
              </div>
            </div>
            <div className="lc-pane-actions">
              <button type="button" className="lc-text-btn" onClick={() => setCreated(null)}>
                Anderen Tisch einrichten
              </button>
              <button type="button" className="lc-cta" data-qa="casual-enter" onClick={() => navigate(`/room/${created}`)}>
                Tisch betreten
              </button>
            </div>
          </div>
        ) : (
          <form className="lc-pane lc-pane--create" onSubmit={(e) => void create(e)}>
            <div className="lc-pane-head">
              <h2 className="lc-pane-title">Tisch erstellen</h2>
            </div>
            <div className="lc-fields">
              <div className="lc-field lc-field--wide">
                <span className="lc-label" id="lobby-access-label">
                  Zugang
                </span>
                <div className="lc-options" role="radiogroup" aria-labelledby="lobby-access-label" aria-describedby="lobby-access-note">
                  {[false, true].map((open) => (
                    <button
                      type="button"
                      role="radio"
                      aria-checked={open === isPublic}
                      key={String(open)}
                      data-qa={open ? 'access-public' : 'access-private'}
                      className={`lc-option lc-option--word${open === isPublic ? ' is-active' : ''}`}
                      onClick={() => setIsPublic(open)}
                    >
                      {open ? 'Öffentlich' : 'Privat'}
                    </button>
                  ))}
                </div>
                <p className="lc-pane-note" id="lobby-access-note">
                  {isPublic ? 'Jeder kann dazukommen, eingeladene Gäste haben Vorrang.' : 'Nur wer den Link hat, kommt an den Tisch.'}
                </p>
              </div>

              <div className="lc-field">
                <span className="lc-label" id="lobby-blinds-label">
                  Blinds
                </span>
                <div className="lc-options" role="radiogroup" aria-labelledby="lobby-blinds-label">
                  {STAKES.map((p) => (
                    <button
                      type="button"
                      role="radio"
                      aria-checked={p.id === stake.id}
                      key={p.id}
                      className={`lc-option lc-num${p.id === stake.id ? ' is-active' : ''}`}
                      onClick={() => setStake(p)}
                    >
                      {blindsLabel(p)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="lc-field">
                <span className="lc-label" id="lobby-seats-label">
                  Plätze
                </span>
                <div className="lc-options lc-options--1ch" role="radiogroup" aria-labelledby="lobby-seats-label">
                  {SEAT_OPTIONS.map((n) => (
                    <button
                      type="button"
                      role="radio"
                      aria-checked={n === seats}
                      key={n}
                      className={`lc-option lc-num${n === seats ? ' is-active' : ''}`}
                      onClick={() => setSeats(n)}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <div className="lc-field">
                <label className="lc-label" htmlFor="lobby-stack">
                  Startstack · <span className="lc-num">{stackValid ? fmtChips(stack) : '–'}</span> Chips
                </label>
                <div className={`lc-inline lc-stack${stackValid ? '' : ' is-invalid'}`}>
                  <input
                    className="lc-line-input lc-line-input--num lc-num"
                    id="lobby-stack"
                    type="number"
                    inputMode="numeric"
                    min={MIN_STACK_BB}
                    max={MAX_STACK_BB}
                    step={10}
                    value={Number.isFinite(stackBB) ? stackBB : ''}
                    onChange={(e) => setStackBB(Math.floor(Number(e.target.value)))}
                  />
                  <span className="lc-unit">× BB</span>
                </div>
              </div>

              {moreOpen && (
                <>
                  <div className="lc-field" id="lobby-more-options">
                    <span className="lc-label" id="lobby-timer-label">
                      Zug-Timer in Sekunden
                    </span>
                    <div className="lc-options lc-options--2ch" role="radiogroup" aria-labelledby="lobby-timer-label">
                      {TIMER_OPTIONS.map((t) => (
                        <button
                          type="button"
                          role="radio"
                          aria-checked={t === timer}
                          key={t}
                          className={`lc-option lc-num${t === timer ? ' is-active' : ''}`}
                          onClick={() => setTimer(t)}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  </div>
                  {!isPublic && <div className="lc-field lc-field--grow">
                    <label className="lc-label" htmlFor="lobby-pw">
                      Passwort · optional
                    </label>
                    <input
                      className="lc-line-input"
                      id="lobby-pw"
                      type="text"
                      autoComplete="off"
                      maxLength={MAX_PASSWORD}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Offen für alle mit Link"
                    />
                  </div>}
                </>
              )}
            </div>
            {!stackValid && (
              <p className="lc-error">
                Der Startstack muss zwischen {MIN_STACK_BB} und {fmtChips(MAX_STACK_BB)} Big Blinds liegen.
              </p>
            )}
            <div className="lc-pane-actions">
              <button
                type="button"
                className="lc-text-btn"
                aria-expanded={moreOpen}
                aria-controls="lobby-more-options"
                onClick={() => setMoreOpen((v) => !v)}
              >
                {moreOpen ? 'Weniger Optionen' : isPublic ? 'Zug-Timer' : 'Timer und Passwort'}
              </button>
              <button type="submit" className="lc-cta" data-qa="casual-create" disabled={opening}>
                {opening ? 'Wird eröffnet …' : 'Tisch eröffnen'}
              </button>
            </div>
          </form>
        )}

        <form className="lc-pane lc-pane--join" onSubmit={(e) => void join(e)}>
          <div className="lc-pane-head">
            <h2 className="lc-pane-title">Mit Code beitreten</h2>
          </div>
          <div className="lc-fields">
            <div className="lc-field lc-field--wide">
              <label className="lc-label" htmlFor="lobby-join">
                Raumcode oder Einladungslink
              </label>
              <input
                className={`lc-line-input lc-code-input lc-num${joinError ? ' is-invalid' : ''}`}
                id="lobby-join"
                value={joinInput}
                onChange={onJoinInput}
                placeholder="CLUB-XXXXX"
                autoComplete="off"
                spellCheck={false}
              />
            </div>
          </div>
          {joinError && (
            <p className="lc-error" role="alert" data-qa="join-error">
              {joinError === 'table' ? (
                'Diesen Tisch gibt es nicht. Prüf den Code oder frag nach einem neuen Link.'
              ) : (
                <>Bitte einen gültigen Einladungslink oder Code eingeben, zum Beispiel <span className="lc-num lc-nowrap">CLUB-XXXXX</span>.</>
              )}
            </p>
          )}
          {recent.length > 0 && (
            <p className="lc-recent">
              <span className="lc-recent-label">Zuletzt</span>
              {recent.map((r) => (
                <button
                  type="button"
                  key={r.code}
                  className="lc-text-btn lc-recent-item"
                  title={r.label}
                  onClick={() => {
                    setJoinInput(r.code);
                    setJoinError(null);
                  }}
                >
                  <span className="lc-num">{r.code}</span>
                </button>
              ))}
            </p>
          )}
          <div className="lc-pane-actions" ref={joinActionsRef}>
            <span />
            <button type="submit" className="lc-ghost" data-qa="casual-join" disabled={asking}>
              {asking ? 'Wird gesucht …' : 'Beitreten'}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
