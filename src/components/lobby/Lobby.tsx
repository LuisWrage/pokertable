import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import { preloadClubAssets } from '../../utils/assetPreloader';
import { soundEngine } from '../../audio/soundEngine';
import { generateRoomCode, roomUrl, extractRoomCode } from '../../hooks/useRoute';
import { saveCreateParams } from '../../hooks/useRoomConnection';
import { useRasterAsset } from '../../hooks/useRasterAsset';
import Emblem from '../common/Emblem';
import { copyText, fmtChips } from '../common/format';

interface Props {
  navigate: (path: string) => void;
}

const BLIND_PRESETS: Array<{ sb: number; bb: number }> = [
  { sb: 5, bb: 10 },
  { sb: 10, bb: 20 },
  { sb: 25, bb: 50 },
  { sb: 50, bb: 100 },
];
const TIMER_OPTIONS = [15, 25, 40, 60];

export default function Lobby({ navigate }: Props) {
  const floor = useRasterAsset('floor');
  const [progress, setProgress] = useState<{ loaded: number; total: number }>({ loaded: 0, total: 0 });
  const [sb, setSb] = useState(5);
  const [bb, setBb] = useState(10);
  const [stack, setStack] = useState(1000);
  const [timer, setTimer] = useState(25);
  const [seats, setSeats] = useState(6);
  const [password, setPassword] = useState('');
  const [created, setCreated] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [joinInput, setJoinInput] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);

  useEffect(() => {
    void preloadClubAssets((loaded, total) => setProgress({ loaded, total }));
  }, []);

  const valid = sb > 0 && bb >= sb && stack >= bb * 10 && seats >= 2 && seats <= 9;
  const link = useMemo(() => (created ? roomUrl(created) : ''), [created]);

  const create = (e: FormEvent) => {
    e.preventDefault();
    soundEngine.unlock();
    if (!valid) return;
    const code = generateRoomCode();
    saveCreateParams(code, { sb, bb, stack, timer, seats, ...(password.trim() ? { pw: password.trim() } : {}) });
    setCreated(code);
    setCopied(false);
  };

  const copy = async () => {
    soundEngine.unlock();
    const ok = await copyText(link);
    setCopied(ok);
    if (ok) window.setTimeout(() => setCopied(false), 2200);
  };

  const join = (e: FormEvent) => {
    e.preventDefault();
    soundEngine.unlock();
    const code = extractRoomCode(joinInput);
    if (!code) {
      setJoinError('Bitte einen gültigen Einladungslink oder Code (CLUB-XXXXX) eingeben.');
      return;
    }
    navigate(`/room/${code}`);
  };

  return (
    <div className="hud-lobby" style={floor ? { backgroundImage: `url(${floor})` } : undefined} onPointerDown={() => soundEngine.unlock()}>
      <div className="hud-lobby-vignette" />
      <motion.main
        className="hud-lobby-card"
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      >
        <header className="hud-lobby-head">
          <Emblem size={104} />
          <div>
            <h1 className="hud-lobby-title">Poker Club</h1>
            <p className="hud-lobby-sub">Privater Salon für Freundesrunden</p>
            <div className="hud-mode-row">
              <span className="hud-engraved">Casual Tisch</span>
              <span className="hud-mode-hint">Competitive Club-Coins — demnächst</span>
            </div>
          </div>
        </header>

        {created ? (
          <section className="hud-lobby-section">
            <h2>Dein Tisch ist bereit</h2>
            <p className="hud-note">Schick den Link an deine Runde. Wer ihn öffnet, sitzt direkt am Tisch.</p>
            <div className="hud-invite-row">
              <input className="hud-field tabular-nums" readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Einladungslink" />
              <button className="hud-btn hud-btn--brass" onClick={() => void copy()}>
                {copied ? 'Kopiert' : 'Link kopieren'}
              </button>
            </div>
            <div className="hud-btn-row">
              <button className="hud-btn hud-btn--call" onClick={() => navigate(`/room/${created}`)}>
                Tisch betreten
              </button>
              <button className="hud-btn hud-btn--quiet" onClick={() => setCreated(null)}>
                Anderen Tisch einrichten
              </button>
            </div>
          </section>
        ) : (
          <form className="hud-lobby-section" onSubmit={create}>
            <h2>Tisch einrichten</h2>
            <div className="hud-key-row" role="group" aria-label="Blinds">
              {BLIND_PRESETS.map((p) => (
                <button
                  type="button"
                  key={`${p.sb}-${p.bb}`}
                  className={`hud-key hud-key--lg tabular-nums ${p.sb === sb && p.bb === bb ? 'is-on' : ''}`}
                  onClick={() => {
                    setSb(p.sb);
                    setBb(p.bb);
                    setStack(p.bb * 100);
                  }}
                >
                  {p.sb}/{p.bb}
                </button>
              ))}
            </div>
            <div className="hud-field-grid">
              <label className="hud-label">
                <span>Small Blind</span>
                <input className="hud-field tabular-nums" type="number" min={1} value={sb} onChange={(e) => setSb(Number(e.target.value))} />
              </label>
              <label className="hud-label">
                <span>Big Blind</span>
                <input className="hud-field tabular-nums" type="number" min={1} value={bb} onChange={(e) => setBb(Number(e.target.value))} />
              </label>
              <label className="hud-label">
                <span>Start-Stack</span>
                <input className="hud-field tabular-nums" type="number" min={bb * 10} step={bb} value={stack} onChange={(e) => setStack(Number(e.target.value))} />
              </label>
              <label className="hud-label">
                <span>Turn-Timer</span>
                <select className="hud-field" value={timer} onChange={(e) => setTimer(Number(e.target.value))}>
                  {TIMER_OPTIONS.map((t) => (
                    <option key={t} value={t}>
                      {t} Sekunden
                    </option>
                  ))}
                </select>
              </label>
              <label className="hud-label">
                <span>Plätze</span>
                <select className="hud-field" value={seats} onChange={(e) => setSeats(Number(e.target.value))}>
                  {[2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
                    <option key={n} value={n}>
                      {n} Spieler
                    </option>
                  ))}
                </select>
              </label>
              <label className="hud-label">
                <span>Passwort (optional)</span>
                <input className="hud-field" type="text" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="offen für alle" />
              </label>
            </div>
            <p className="hud-note">
              {fmtChips(stack)} Chips = {(stack / Math.max(1, bb)).toFixed(0)} BB Start-Stack
            </p>
            <button type="submit" className="hud-btn hud-btn--call hud-btn--wide" disabled={!valid}>
              Tisch erstellen
            </button>
          </form>
        )}

        <form className="hud-lobby-section" onSubmit={join}>
          <h2>Einem Tisch beitreten</h2>
          <div className="hud-invite-row">
            <input
              className="hud-field"
              value={joinInput}
              onChange={(e) => {
                setJoinInput(e.target.value);
                setJoinError(null);
              }}
              placeholder="Einladungslink oder CLUB-8K4P9"
              aria-label="Einladungslink oder Code"
            />
            <button type="submit" className="hud-btn hud-btn--brass">
              Beitreten
            </button>
          </div>
          {joinError && <p className="hud-error">{joinError}</p>}
        </form>

        {progress.total > 0 && progress.loaded < progress.total && (
          <p className="hud-note hud-preload">Salon wird vorbereitet … {progress.loaded}/{progress.total}</p>
        )}
      </motion.main>
    </div>
  );
}
