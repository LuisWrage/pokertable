import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { soundEngine } from '../../audio/soundEngine';
import type { CompetitiveSummary } from '../../competitive/clientSession';
import {
  SUMMARY_REVEAL_MS,
  summaryCountText,
  summaryFinalFrame,
  summaryFrameAt,
  summaryRpText,
  type SummaryFrame,
} from '../../competitive/summaryProgression';
import { getTier } from '../../competitive/tiers';
import { useNow } from '../../hooks/useNow';
import { Emblem, LineIcon } from './CompIcon';
import { fmtClock, fmtInt, fmtSigned } from './format';
import '../../styles/lobbyCraft.css';

type Settlement = CompetitiveSummary['settlement'];

function contextLabel(s: Settlement): string {
  if (s.reason === 'afk_kick') return 'Wegen Abwesenheit entfernt';
  if (s.reason === 'disconnect') return 'Verbindung nicht rechtzeitig zurück';
  if (s.reason === 'broke') return 'Stack aufgebraucht';
  return s.penaltyApplied ? 'Vorzeitiger Abbruch' : 'Tisch verlassen';
}

const TICK_EVERY_MS = 120;

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Drives the four-phase reveal (see summaryProgression.ts) with requestAnimationFrame. `skip()` jumps to the end.
 * Starts on the previous RP total; with reduced motion the final sheet is shown at once.
 */
function useSummaryFrames(rpBefore: number, rpAfter: number): { frame: SummaryFrame; skip: () => void } {
  const [frame, setFrame] = useState<SummaryFrame>(() => summaryFrameAt(0, rpBefore, rpAfter));
  const raf = useRef(0);
  const finished = useRef(false);

  useEffect(() => {
    finished.current = false;
    if (prefersReducedMotion()) {
      finished.current = true;
      setFrame(summaryFinalFrame(rpBefore, rpAfter));
      return;
    }
    const start = performance.now();
    let lastTick = 0;
    const step = (now: number) => {
      if (finished.current) return;
      const elapsed = now - start;
      const next = summaryFrameAt(elapsed, rpBefore, rpAfter);
      setFrame(next);
      // Quiet chip ticks while a gain counts up (the sound engine honours the global mute).
      if (next.counting && rpAfter > rpBefore && elapsed - lastTick >= TICK_EVERY_MS) {
        lastTick = elapsed;
        soundEngine.play('chipTick');
      }
      if (elapsed < SUMMARY_REVEAL_MS) raf.current = requestAnimationFrame(step);
      else finished.current = true;
    };
    raf.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf.current);
  }, [rpBefore, rpAfter]);

  const skip = () => {
    if (finished.current) return;
    finished.current = true;
    cancelAnimationFrame(raf.current);
    setFrame(summaryFinalFrame(rpBefore, rpAfter));
  };
  return { frame, skip };
}

type GlowStyle = CSSProperties & Record<'--league', string>;

/**
 * Session settlement back in the lobby, set as a sharp-edged result sheet: league emblem and the effective RP change
 * in large type, one progress line, then three bare hairline rows. No inner boxes.
 * The big number is always what really happened to the RP balance (rpAfter - rpBefore). When the RP floor of 0
 * swallowed (part of) a penalty, the caption says so instead of listing a deduction that never landed.
 * A click anywhere on the sheet fast-forwards the reveal.
 */
export default function CompetitiveSummaryModal({ summary, onClose }: { summary: CompetitiveSummary; onClose: () => void }) {
  const s = summary.settlement;
  const tier = getTier(s.tierId);
  const now = useNow(summary.lockedUntil !== null);
  const lockLeft = summary.lockedUntil !== null ? summary.lockedUntil - now : 0;
  const { frame, skip } = useSummaryFrames(summary.rpBefore, summary.rpAfter);

  const effective = summary.rpAfter - summary.rpBefore;
  const floorHit = s.penaltyApplied && s.rpDeduction > 0 && summary.rpAfter === 0 && -effective < s.rpDeduction;
  const tone = effective > 0 ? 'is-pos' : effective < 0 ? 'is-neg' : 'is-zero';
  let caption: string | null = null;
  if (floorHit) caption = `Untergrenze erreicht · Abbruch-Strafe −${fmtInt(s.rpDeduction)} RP`;
  else if (s.penaltyApplied && s.rpDeduction > 0) caption = 'Strafe für den vorzeitigen Abbruch';
  else if (s.commitmentFulfilled && s.escrowRp > 0) caption = `inklusive Escrow +${fmtInt(s.escrowRp)} RP`;
  const forfeited = s.penaltyApplied && s.escrowForfeited > 0 ? `+${fmtInt(s.escrowForfeited)} RP Escrow verfallen` : null;

  const rank = frame.rank;
  const missing = frame.nextRank ? Math.max(0, frame.nextRank.minRp - summary.rpAfter) : 0;
  const glow: GlowStyle = { '--league': rank.accentColor };
  const percent = Math.round(frame.fraction * 1000) / 10;

  return (
    <div className="kc-modal-scrim lc-result-scrim" role="presentation">
      <div
        className="lc-result"
        role="dialog"
        aria-modal="true"
        aria-labelledby="kc-summary-title"
        data-qa="competitive-summary"
        data-phase={frame.phase}
        onClick={skip}
      >
        <header className="lc-result-head">
          <p className="lc-result-context">
            {tier.name}{' '}
            <span className="lc-num">
              {fmtInt(tier.smallBlind)}/{fmtInt(tier.bigBlind)}
            </span>{' '}
            · {contextLabel(s)}
          </p>
          <h2 className="lc-result-title" id="kc-summary-title">
            Session-Abrechnung
          </h2>
        </header>

        <div className="lc-result-hero" style={glow}>
          <span className={`lc-result-emblem${frame.counting && effective > 0 ? ' is-pulsing' : ''}`}>
            <span className="lc-result-glow" aria-hidden />
            <span className="lc-result-emblem-pop" key={rank.id}>
              <Emblem src={rank.iconPath} size={48} alt={rank.name} />
            </span>
          </span>
          <p className="lc-result-rp">
            <span className={`lc-num lc-result-rp-value ${tone}`} data-qa="summary-rp" aria-label={summaryRpText(effective)}>
              {summaryCountText(frame.shownDelta, effective)}
            </span>
            {caption && <span className="lc-result-caption">{caption}</span>}
          </p>
        </div>

        <div className="lc-result-league">
          <p className="lc-result-league-line">
            <span>{rank.name}</span>
            <span className="lc-num">{fmtInt(Math.round(frame.barRp))} RP</span>
          </p>
          <div className="lc-result-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)}>
            <span className="lc-result-fill" style={{ width: `${percent}%`, background: rank.accentColor }} />
          </div>
          <p className={`lc-result-next${frame.revealNext ? ' is-shown' : ''}`} aria-hidden={!frame.revealNext}>
            {frame.revealNext &&
              (frame.nextRank ? (
                <span data-qa="summary-next">
                  Noch <span className="lc-num">{fmtInt(missing)} RP</span> bis {frame.nextRank.name}
                </span>
              ) : (
                <span data-qa="summary-next">Höchste RP-Liga erreicht</span>
              ))}
          </p>
        </div>

        <dl className="lc-result-rows">
          <div>
            <dt>Netto-Chips</dt>
            <dd className={`lc-num ${s.netChips > 0 ? 'is-pos' : s.netChips < 0 ? 'is-neg' : ''}`}>{fmtSigned(s.netChips)}</dd>
          </div>
          <div>
            <dt>Bankroll neu</dt>
            <dd className="lc-num">{fmtInt(summary.bankrollAfter)}</dd>
          </div>
          <div>
            <dt>Aktive Hände</dt>
            <dd className="lc-num">
              {s.activeHandsPlayed} / {s.requiredActiveHands}
            </dd>
          </div>
        </dl>

        {(forfeited || s.severity === 'ranking_warning') && (
          <p className="lc-result-note">
            {forfeited}
            {forfeited && s.severity === 'ranking_warning' ? ' · ' : ''}
            {s.severity === 'ranking_warning' && 'Wiederholte Abbrüche wirken sich direkt auf dein Season-Ranking aus.'}
          </p>
        )}
        {lockLeft > 0 && (
          <p className="lc-result-note is-lock">
            <LineIcon name="lock" size={13} />
            <span>
              Competitive pausiert · noch <span className="lc-num">{fmtClock(lockLeft)}</span> — Casual bleibt frei spielbar
            </span>
          </p>
        )}
        <button
          type="button"
          className="lc-cta lc-result-continue"
          data-qa="summary-continue"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          autoFocus
        >
          Weiter
        </button>
      </div>
    </div>
  );
}
