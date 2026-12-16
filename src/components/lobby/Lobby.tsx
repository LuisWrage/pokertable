import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import presets from '../../config/lobby-presets.json';
import { useMobileLayout } from '../../hooks/useMobileLayout';
import '../../styles/kyoto-mobile.css';
import { preloadClubAssets } from '../../utils/assetPreloader';
import { soundEngine } from '../../audio/soundEngine';
import { generateRoomCode, roomUrl, extractRoomCode } from '../../hooks/useRoute';
import { saveCreateParams } from '../../hooks/useRoomConnection';
import { useRasterAsset } from '../../hooks/useRasterAsset';
import { readRecentRooms, recordRecentRoom, smartExtractRoomCode, type RecentRoom } from '../../utils/recentRooms';
import Emblem from '../common/Emblem';
import { copyText, fmtChips } from '../common/format';
import { KyotoSwitchRow } from '../ui/KyotoSwitch';
import LobbyTablePreview from './LobbyTablePreview';
import CompetitiveLobby from '../competitive/CompetitiveLobby';
import CompetitiveSummaryModal from '../competitive/CompetitiveSummaryModal';
import { clearSummary, readSummary, type CompetitiveSummary } from '../../competitive/clientSession';
import { useCompetitiveRecovery } from '../../hooks/useCompetitiveRecovery';
import '../../styles/kyoto-competitive.css';

interface Props {
  navigate: (path: string) => void;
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

const blindsLabel = (p: StakePreset) => `${p.smallBlind} / ${p.bigBlind}`;

type Tab = 'create' | 'join';
type Mode = 'casual' | 'competitive';
const MODE_KEY = 'kyoto_lobby_mode';

function readMode(): Mode {
  if (readSummary()) return 'competitive';
  try {
    return window.localStorage.getItem(MODE_KEY) === 'competitive' ? 'competitive' : 'casual';
  } catch {
    return 'casual';
  }
}
type IconName = 'arrow-right' | 'check' | 'copy';

/** 1.4px hairline icons from /assets/ui/icons, tinted with currentColor via CSS mask. */
function UiIcon({ name, className }: { name: IconName; className?: string }) {
  return <span className={`kyoto-ui-icon kyoto-ui-icon--${name} ${className ?? ''}`} aria-hidden />;
}

function BrandEmblem() {
  const url = useRasterAsset('emblem');
  if (url) return <img className="kyoto-lobby-emblem" src={url} alt="Poker Club Kamon" draggable={false} />;
  return <Emblem size={40} />;
}

export default function Lobby({ navigate }: Props) {
  const [mode, setModeState] = useState<Mode>(readMode);
  const [summary, setSummary] = useState<CompetitiveSummary | null>(() => readSummary());
  const setMode = (next: Mode) => {
    setModeState(next);
    try {
      window.localStorage.setItem(MODE_KEY, next);
    } catch {
      /* storage unavailable */
    }
  };
  useCompetitiveRecovery((s) => {
    setSummary(s);
    setModeState('competitive');
  });
  const [tab, setTab] = useState<Tab>('create');
  const mobile = useMobileLayout();
  const [stake, setStake] = useState<StakePreset>(DEFAULT_STAKE);
  const [seats, setSeats] = useState(DEFAULT_SEATS);
  // Start stack is chosen in big blinds, so it follows the blinds automatically (default 100 × BB).
  const [stackBB, setStackBB] = useState(DEFAULT_STACK_BB);
  const [timer, setTimer] = useState(DEFAULT_TIMER);
  const [password, setPassword] = useState('');
  const [fillBots, setFillBots] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [joinInput, setJoinInput] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [recent, setRecent] = useState<RecentRoom[]>(() => readRecentRooms(2));

  useEffect(() => {
    void preloadClubAssets(() => undefined);
  }, []);

  const { smallBlind: sb, bigBlind: bb } = stake;
  const stackValid = Number.isInteger(stackBB) && stackBB >= MIN_STACK_BB && stackBB <= MAX_STACK_BB;
  const stack = stackBB * bb;
  const link = useMemo(() => (created ? roomUrl(created) : ''), [created]);

  const create = (e: FormEvent) => {
    e.preventDefault();
    soundEngine.unlock();
    if (!stackValid) {
      setAdvancedOpen(true);
      return;
    }
    const code = generateRoomCode();
    saveCreateParams(code, {
      sb,
      bb,
      stack,
      timer,
      seats,
      ...(password.trim() ? { pw: password.trim() } : {}),
      ...(fillBots ? { bots: true } : {}),
    });
    recordRecentRoom(code, `${blindsLabel(stake)} · ${seats} Plätze`);
    setRecent(readRecentRooms(2));
    setCreated(code);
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

  const join = (e: FormEvent) => {
    e.preventDefault();
    soundEngine.unlock();
    const code = smartExtractRoomCode(joinInput) ?? extractRoomCode(joinInput);
    if (!code) {
      setJoinError('Bitte einen gültigen Einladungslink oder Code (CLUB-XXXXX) eingeben.');
      return;
    }
    recordRecentRoom(code);
    navigate(`/room/${code}`);
  };

  const switchTab = (next: Tab) => {
    setTab(next);
    if (next === 'join') setRecent(readRecentRooms(2));
  };

  return (
    <div
      className={`kyoto-lobby${mobile.isMobile ? ' is-mobile' : ''}${mode === 'competitive' ? ' is-competitive' : ''}`}
      onPointerDown={() => soundEngine.unlock()}
    >
      {/* Left 62 %: large, intimate tabletop; its right half runs under the panel. */}
      <section className="kyoto-lobby-stage" aria-label="Tisch-Vorschau">
        <div className="kyoto-lobby-brand">
          <BrandEmblem />
          <h1 className="kyoto-lobby-title">Poker Club</h1>
        </div>
        <LobbyTablePreview stakeId={stake.id} seats={seats} />
      </section>

      {/* Right 38 %: calm control panel */}
      <aside className="kyoto-lobby-panel">
        <div className="kc-mode-switch" role="tablist" aria-label="Spielmodus">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'casual'}
            className={`kc-mode-btn${mode === 'casual' ? ' is-active' : ''}`}
            data-qa="mode-casual"
            onClick={() => setMode('casual')}
          >
            Casual
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'competitive'}
            className={`kc-mode-btn${mode === 'competitive' ? ' is-active' : ''}`}
            data-qa="mode-competitive"
            onClick={() => setMode('competitive')}
          >
            Competitive
          </button>
        </div>

        {mode === 'competitive' && <CompetitiveLobby navigate={navigate} />}

        {mode === 'casual' && (
        <>
        <div className="kyoto-lobby-tabs" role="tablist" aria-label="Lobby">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'create'}
            className={`kyoto-lobby-tab${tab === 'create' ? ' is-active' : ''}`}
            onClick={() => switchTab('create')}
          >
            Neuer Tisch
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'join'}
            className={`kyoto-lobby-tab${tab === 'join' ? ' is-active' : ''}`}
            onClick={() => switchTab('join')}
          >
            Beitreten
          </button>
        </div>

        {tab === 'create' && created && (
          <div className="kyoto-lobby-pane" role="tabpanel">
            <div className="kyoto-lobby-body">
              <div className="kyoto-lobby-heading">
                <h2 className="kyoto-lobby-focus-title">Dein Tisch ist bereit</h2>
                <p className="kyoto-lobby-note">
                  Blinds <span className="kyoto-num">{blindsLabel(stake)}</span>, {seats} Plätze. Schick den Link an deine Runde –
                  wer ihn öffnet, sitzt direkt am Tisch.
                </p>
              </div>
              <div className="kyoto-field">
                <div className="kyoto-field-label">
                  <span>Einladungslink</span>
                  <span className="kyoto-field-meta tabular-nums">{created}</span>
                </div>
                <div className="kyoto-invite-row">
                  <input className="kyoto-input" readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Einladungslink" />
                  <button type="button" className="kyoto-square-btn" onClick={() => void copy()} aria-label={copied ? 'Kopiert' : 'Link kopieren'}>
                    <UiIcon name={copied ? 'check' : 'copy'} />
                  </button>
                </div>
                <p className="kyoto-lobby-status" aria-live="polite">
                  {copied ? 'Link kopiert' : ' '}
                </p>
              </div>
              <button type="button" className="kyoto-text-btn" onClick={() => setCreated(null)}>
                Anderen Tisch einrichten
              </button>
            </div>
            <button type="button" className="kyoto-lobby-cta" onClick={() => navigate(`/room/${created}`)}>
              Tisch betreten
            </button>
          </div>
        )}

        {tab === 'create' && !created && (
          <form className="kyoto-lobby-pane" role="tabpanel" onSubmit={create}>
            <div className="kyoto-lobby-body">
              <h2 className="kyoto-lobby-focus-title">Tisch eröffnen</h2>

              <div className="kyoto-field">
                <span className="kyoto-field-label" id="lobby-blinds-label">
                  Blinds
                </span>
                <div className="kyoto-stakes-grid" role="radiogroup" aria-labelledby="lobby-blinds-label">
                  {STAKES.map((p) => (
                    <button
                      type="button"
                      role="radio"
                      aria-checked={p.id === stake.id}
                      key={p.id}
                      className={`kyoto-stake-tile${p.id === stake.id ? ' is-active' : ''}`}
                      onClick={() => setStake(p)}
                    >
                      {blindsLabel(p)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="kyoto-field">
                <span className="kyoto-field-label" id="lobby-seats-label">
                  Plätze
                </span>
                <div className="kyoto-seat-row" role="radiogroup" aria-labelledby="lobby-seats-label">
                  {SEAT_OPTIONS.map((n) => (
                    <button
                      type="button"
                      role="radio"
                      aria-checked={n === seats}
                      key={n}
                      className={`kyoto-seat-btn${n === seats ? ' is-active' : ''}`}
                      onClick={() => setSeats(n)}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <div className={`kyoto-more${advancedOpen ? ' is-open' : ''}`}>
                <button
                  type="button"
                  className="kyoto-more-trigger"
                  aria-expanded={advancedOpen}
                  aria-controls="lobby-more-options"
                  onClick={() => setAdvancedOpen((v) => !v)}
                >
                  Weitere Optionen <span className="kyoto-more-chevron" aria-hidden>›</span>
                </button>
                {advancedOpen && (
                  <div className="kyoto-more-body" id="lobby-more-options">
                    <div className="kyoto-inline-grid">
                      <div className="kyoto-field kyoto-field--tight">
                        <label className="kyoto-field-label" htmlFor="lobby-stack">
                          <span>Start-Stack</span>
                          <span className="kyoto-field-meta">
                            <span className="kyoto-num">{stackValid ? fmtChips(stack) : '–'}</span> Chips
                          </span>
                        </label>
                        <div className={`kyoto-input-suffix${stackValid ? '' : ' is-invalid'}`}>
                          <input
                            className="kyoto-input kyoto-input--num"
                            id="lobby-stack"
                            type="number"
                            inputMode="numeric"
                            min={MIN_STACK_BB}
                            max={MAX_STACK_BB}
                            step={10}
                            value={Number.isFinite(stackBB) ? stackBB : ''}
                            onChange={(e) => setStackBB(Math.floor(Number(e.target.value)))}
                          />
                          <span className="kyoto-input-unit">× BB</span>
                        </div>
                      </div>
                      <div className="kyoto-field kyoto-field--tight">
                        <label className="kyoto-field-label" htmlFor="lobby-timer">
                          Zug-Timer
                        </label>
                        <select className="kyoto-input" id="lobby-timer" value={timer} onChange={(e) => setTimer(Number(e.target.value))}>
                          {TIMER_OPTIONS.map((t) => (
                            <option key={t} value={t}>
                              {t} Sekunden
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="kyoto-field kyoto-field--tight">
                      <label className="kyoto-field-label" htmlFor="lobby-pw">
                        <span>Passwort</span>
                        <span className="kyoto-field-meta">optional</span>
                      </label>
                      <input
                        className="kyoto-input"
                        id="lobby-pw"
                        type="text"
                        autoComplete="off"
                        maxLength={MAX_PASSWORD}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Offen für alle mit Link"
                      />
                    </div>
                    <KyotoSwitchRow checked={fillBots} onChange={setFillBots} id="lobby-bots" label="Leere Plätze mit Bots füllen" />
                    {!stackValid && (
                      <p className="kyoto-lobby-error">
                        Der Start-Stack muss zwischen {MIN_STACK_BB} und {fmtChips(MAX_STACK_BB)} Big Blinds liegen.
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>

            <button type="submit" className="kyoto-lobby-cta">
              Tisch eröffnen
            </button>
          </form>
        )}

        {tab === 'join' && (
          <form className="kyoto-lobby-pane" role="tabpanel" onSubmit={join}>
            <div className="kyoto-lobby-body">
              <h2 className="kyoto-lobby-focus-title">Tisch beitreten</h2>
              <div className="kyoto-field">
                <label className="kyoto-field-label" htmlFor="lobby-join">
                  Raumcode oder Einladungslink
                </label>
                <input
                  className={`kyoto-input kyoto-code-input${joinError ? ' is-invalid' : ''}`}
                  id="lobby-join"
                  value={joinInput}
                  onChange={onJoinInput}
                  placeholder="CLUB-8K4P9"
                  autoComplete="off"
                  spellCheck={false}
                />
                {joinError && <p className="kyoto-lobby-error">{joinError}</p>}
              </div>

              {recent.length > 0 && (
                <div className="kyoto-field">
                  <span className="kyoto-field-label">Zuletzt gespielt</span>
                  <div className="kyoto-recent-list">
                    {recent.map((r) => (
                      <button
                        type="button"
                        key={r.code}
                        className="kyoto-recent-item"
                        onClick={() => {
                          setJoinInput(r.code);
                          setJoinError(null);
                        }}
                      >
                        <span className="tabular-nums">{r.code}</span>
                        <span className="kyoto-recent-meta">
                          {r.label}
                          <UiIcon name="arrow-right" />
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <button type="submit" className="kyoto-lobby-cta">
              Tisch beitreten
            </button>
          </form>
        )}
        </>
        )}
      </aside>
      {summary && (
        <CompetitiveSummaryModal
          summary={summary}
          onClose={() => {
            clearSummary();
            setSummary(null);
          }}
        />
      )}
    </div>
  );
}
