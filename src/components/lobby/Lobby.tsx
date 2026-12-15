import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import presets from '../../config/lobby-presets.json';
import { preloadClubAssets } from '../../utils/assetPreloader';
import { soundEngine } from '../../audio/soundEngine';
import { generateRoomCode, roomUrl, extractRoomCode } from '../../hooks/useRoute';
import { saveCreateParams } from '../../hooks/useRoomConnection';
import { useRasterAsset } from '../../hooks/useRasterAsset';
import { readRecentRooms, recordRecentRoom, smartExtractRoomCode, type RecentRoom } from '../../utils/recentRooms';
import Emblem from '../common/Emblem';
import { copyText, fmtChips } from '../common/format';
import LobbyTablePreview from './LobbyTablePreview';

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

type Tab = 'create' | 'join';
type IconName = 'arrow-right' | 'check' | 'chevron-down' | 'clock' | 'copy' | 'lock' | 'sliders' | 'users';

/** 1.4px hairline icons from /assets/ui/icons, tinted with currentColor via CSS mask. */
function UiIcon({ name, className }: { name: IconName; className?: string }) {
  return <span className={`kyoto-ui-icon kyoto-ui-icon--${name} ${className ?? ''}`} aria-hidden />;
}

function BrandEmblem() {
  const url = useRasterAsset('emblem');
  if (url) return <img className="kyoto-lobby-emblem" src={url} alt="Poker Club Kamon" draggable={false} />;
  return <Emblem size={44} />;
}

export default function Lobby({ navigate }: Props) {
  const [tab, setTab] = useState<Tab>('create');
  const [stake, setStake] = useState<StakePreset>(DEFAULT_STAKE);
  const [seats, setSeats] = useState(DEFAULT_SEATS);
  const [stack, setStack] = useState(DEFAULT_STAKE.defaultStack);
  const [timer, setTimer] = useState(DEFAULT_TIMER);
  const [password, setPassword] = useState('');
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
  const stackValid = Number.isFinite(stack) && stack >= bb * 10;
  const link = useMemo(() => (created ? roomUrl(created) : ''), [created]);
  const stackBB = Math.round(stack / Math.max(1, bb));

  const pickStake = (p: StakePreset) => {
    setStake(p);
    setStack(p.defaultStack);
  };

  const create = (e: FormEvent) => {
    e.preventDefault();
    soundEngine.unlock();
    if (!stackValid) {
      setAdvancedOpen(true);
      return;
    }
    const code = generateRoomCode();
    saveCreateParams(code, { sb, bb, stack, timer, seats, ...(password.trim() ? { pw: password.trim() } : {}) });
    recordRecentRoom(code, `${stake.label} · CASUAL`);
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
    <div className="kyoto-lobby" onPointerDown={() => soundEngine.unlock()}>
      {/* LEFT 64 %: live cropped Kyoto tabletop */}
      <section className="kyoto-lobby-stage" aria-label="Salon-Vorschau">
        <div className="kyoto-lobby-brand">
          <BrandEmblem />
          <div>
            <h1 className="kyoto-lobby-title">POKER CLUB</h1>
            <p className="kyoto-lobby-subtitle">KYOTO · PRIVATE SALON</p>
          </div>
        </div>
        <LobbyTablePreview stakeId={stake.id} seats={seats} />
      </section>

      {/* RIGHT 36 %: full-height control panel */}
      <aside className="kyoto-lobby-panel">
        <div className="kyoto-lobby-tabs" role="tablist" aria-label="Lobby">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'create'}
            className={`kyoto-lobby-tab${tab === 'create' ? ' is-active' : ''}`}
            onClick={() => switchTab('create')}
          >
            NEUER TISCH
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'join'}
            className={`kyoto-lobby-tab${tab === 'join' ? ' is-active' : ''}`}
            onClick={() => switchTab('join')}
          >
            BEITRETEN
          </button>
        </div>

        {tab === 'create' && created && (
          <div className="kyoto-lobby-pane" role="tabpanel">
            <div className="kyoto-field-group">
              <div className="kyoto-field-label">
                <span>DEIN TISCH IST BEREIT</span>
                <span className="tabular-nums">
                  {stake.label} · {seats} PLÄTZE
                </span>
              </div>
              <p className="kyoto-lobby-note">Schick den Link an deine Runde. Wer ihn öffnet, sitzt direkt am Tisch.</p>
            </div>
            <div className="kyoto-field-group">
              <div className="kyoto-field-label">
                <span>EINLADUNGSLINK</span>
                <span className="tabular-nums">{created}</span>
              </div>
              <div className="kyoto-invite-row">
                <input className="kyoto-input" readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Einladungslink" />
                <button type="button" className="kyoto-square-btn" onClick={() => void copy()} aria-label={copied ? 'Kopiert' : 'Link kopieren'}>
                  <UiIcon name={copied ? 'check' : 'copy'} />
                </button>
              </div>
              <p className="kyoto-lobby-note kyoto-lobby-note--status" aria-live="polite">
                {copied ? 'Link kopiert' : ' '}
              </p>
            </div>
            <button type="button" className="kyoto-text-btn" onClick={() => setCreated(null)}>
              Anderen Tisch einrichten
            </button>
            <button type="button" className="kyoto-lobby-cta" onClick={() => navigate(`/room/${created}`)}>
              TISCH BETRETEN
            </button>
          </div>
        )}

        {tab === 'create' && !created && (
          <form className="kyoto-lobby-pane" role="tabpanel" onSubmit={create}>
            <div className="kyoto-mode-grid">
              <button type="button" className="kyoto-mode-btn is-active" aria-pressed="true">
                [ CASUAL ]
              </button>
              <button
                type="button"
                className="kyoto-mode-btn is-locked"
                disabled
                title="Club-Coins & Competitive Salons folgen in Phase 2"
              >
                <UiIcon name="lock" />[ COMPETITIVE · PHASE 2 ]
              </button>
            </div>

            <div className="kyoto-field-group">
              <div className="kyoto-field-label">
                <span>EINSÄTZE (BLINDS)</span>
                <span className="tabular-nums">
                  START · {fmtChips(stack)} ({stackBB} BB)
                </span>
              </div>
              <div className="kyoto-stakes-grid" role="radiogroup" aria-label="Blinds">
                {STAKES.map((p) => (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={p.id === stake.id}
                    key={p.id}
                    className={`kyoto-stake-tile${p.id === stake.id ? ' is-active' : ''}`}
                    onClick={() => pickStake(p)}
                  >
                    <span>{p.label}</span>
                    <span className="kyoto-stake-dot" style={{ background: p.chipAccentColor }} />
                  </button>
                ))}
              </div>
            </div>

            <div className="kyoto-field-group">
              <div className="kyoto-field-label">
                <span>PLÄTZE</span>
                <span className="kyoto-field-readout">
                  <UiIcon name="users" />
                  {seats} SPIELER
                </span>
              </div>
              <div className="kyoto-segment-row" role="radiogroup" aria-label="Plätze">
                {SEAT_OPTIONS.map((n) => (
                  <button
                    type="button"
                    role="radio"
                    aria-checked={n === seats}
                    key={n}
                    className={`kyoto-segment-btn${n === seats ? ' is-active' : ''}`}
                    onClick={() => setSeats(n)}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>

            <div className={`kyoto-accordion${advancedOpen ? ' is-open' : ''}`}>
              <button
                type="button"
                className="kyoto-accordion-trigger"
                aria-expanded={advancedOpen}
                onClick={() => setAdvancedOpen((v) => !v)}
              >
                <span>Feineinstellungen</span>
                <UiIcon name="chevron-down" className="kyoto-accordion-chevron" />
              </button>
              <div className="kyoto-accordion-body">
                <div className="kyoto-inline-grid">
                  <div>
                    <label className="kyoto-sub-label" htmlFor="lobby-stack">
                      Start-Stack
                    </label>
                    <input
                      className={`kyoto-input${stackValid ? '' : ' is-invalid'}`}
                      id="lobby-stack"
                      type="number"
                      min={bb * 10}
                      step={bb}
                      value={stack}
                      onChange={(e) => setStack(Number(e.target.value))}
                    />
                  </div>
                  <div>
                    <label className="kyoto-sub-label" htmlFor="lobby-timer">
                      <UiIcon name="clock" />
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
                <div>
                  <label className="kyoto-sub-label" htmlFor="lobby-pw">
                    <UiIcon name="lock" />
                    Raum-Passwort (optional)
                  </label>
                  <input
                    className="kyoto-input"
                    id="lobby-pw"
                    type="text"
                    autoComplete="off"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Offen für alle mit Link"
                  />
                </div>
                {!stackValid && <p className="kyoto-lobby-error">Start-Stack braucht mindestens 10 Big Blinds ({fmtChips(bb * 10)}).</p>}
              </div>
            </div>

            <button type="submit" className="kyoto-lobby-cta">
              TISCH ERÖFFNEN
            </button>
          </form>
        )}

        {tab === 'join' && (
          <form className="kyoto-lobby-pane" role="tabpanel" onSubmit={join}>
            <div className="kyoto-field-group">
              <label className="kyoto-field-label" htmlFor="lobby-join">
                <span>RAUMCODE ODER EINLADUNGSLINK</span>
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
              <div className="kyoto-field-group">
                <div className="kyoto-field-label">
                  <span>ZULETZT GESPIELT</span>
                </div>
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
            )}

            <button type="submit" className="kyoto-lobby-cta">
              TISCH BEITRETEN
            </button>
          </form>
        )}
      </aside>
    </div>
  );
}
