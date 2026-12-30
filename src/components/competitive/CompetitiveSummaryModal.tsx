import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { soundEngine } from '../../audio/soundEngine';
import type { CompetitiveSummary } from '../../competitive/clientSession';
import {
  SUMMARY_REVEAL_MS,
  summaryCountNumber,
  summaryCountProgress,
  summaryFinalFrame,
  summaryFrameAt,
  summaryRpText,
  type SummaryFrame,
} from '../../competitive/summaryProgression';
import { rimOf } from '../../../shared/challenges/keepsakes';
import { betterRank, getRankForRp, getTier, MEISTER_TOP_N } from '../../../shared/competitive/tiers';
import { RIM_SRC } from '../../../shared/cosmetics/loadout';
import { useDialog } from '../../hooks/useDialog';
import { useNow } from '../../hooks/useNow';
import { prefersReducedMotion } from '../../hooks/useReducedMotion';
import { feel } from '../../utils/feel';
import Qty from '../lobby/Qty';
import { Emblem, LineIcon } from './CompIcon';
import { fmtClock, fmtInt, fmtSigned } from '../../../shared/utils/format';

type Settlement = CompetitiveSummary['settlement'];

function contextLabel(s: Settlement): string {
  if (s.reason === 'afk_kick') return 'Wegen Abwesenheit entfernt';
  if (s.reason === 'disconnect') return 'Verbindung nicht rechtzeitig zurück';
  if (s.reason === 'broke') return 'Stack aufgebraucht';
  return s.penaltyApplied ? 'Zu früh gegangen' : 'Tisch verlassen';
}

const TICK_EVERY_MS = 105;

/**
 * Drives the four-phase reveal (see summaryProgression.ts) with requestAnimationFrame. `skip()` jumps to the end.
 * Starts on the previous RP total; with reduced motion the final state is shown at once.
 */
function useSummaryFrames(rpBefore: number, rpAfter: number, position: number | null): { frame: SummaryFrame; skip: () => boolean } {
  const [frame, setFrame] = useState<SummaryFrame>(() => summaryFrameAt(0, rpBefore, rpAfter, position));
  const raf = useRef(0);
  const finished = useRef(false);

  useEffect(() => {
    finished.current = false;
    if (prefersReducedMotion()) {
      finished.current = true;
      setFrame(summaryFinalFrame(rpBefore, rpAfter, position));
      return;
    }
    const start = performance.now();
    let lastTick = -TICK_EVERY_MS;
    const step = (now: number) => {
      if (finished.current) return;
      const elapsed = now - start;
      const next = summaryFrameAt(elapsed, rpBefore, rpAfter, position);
      setFrame(next);
      // Quiet chip ticks that climb in pitch while a gain counts up (the sound engine honours the global mute).
      if (next.counting && rpAfter > rpBefore && elapsed - lastTick >= TICK_EVERY_MS) {
        lastTick = elapsed;
        soundEngine.play('chipTick', { rate: 0.9 + summaryCountProgress(elapsed) * 0.42 });
      }
      if (elapsed < SUMMARY_REVEAL_MS) raf.current = requestAnimationFrame(step);
      else finished.current = true;
    };
    raf.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf.current);
  }, [rpBefore, rpAfter, position]);

  /** Fast-forwards a running reveal. Returns false when it had already finished. */
  const skip = (): boolean => {
    if (finished.current) return false;
    finished.current = true;
    cancelAnimationFrame(raf.current);
    setFrame(summaryFinalFrame(rpBefore, rpAfter, position));
    return true;
  };
  return { frame, skip };
}

/**
 * Session settlement back in the lobby as a full-bleed post-match screen: no frame, no glow. The league emblem stands
 * above the effective RP change in monumental type on the darkened room; below it one progress line, three figures side
 * by side like a broadcast strip and the way on: on a phone held upright on a sheet docked to the foot, else open.
 * The big number is always what really happened to the RP balance (rpAfter - rpBefore). When the RP floor of 0
 * swallowed (part of) a penalty, the caption says so instead of showing a deduction that never landed.
 * A click anywhere on the screen fast-forwards the reveal.
 */
export default function CompetitiveSummaryModal({ summary, position, onClose }: { summary: CompetitiveSummary; position: number | null; onClose: () => void }) {
  const s = summary.settlement;
  const tier = getTier(s.tierId);
  const now = useNow(summary.lockedUntil !== null);
  const lockLeft = summary.lockedUntil !== null ? summary.lockedUntil - now : 0;
  const { frame, skip } = useSummaryFrames(summary.rpBefore, summary.rpAfter, position);

  const effective = summary.rpAfter - summary.rpBefore;
  const floorHit = s.penaltyApplied && s.rpDeduction > 0 && summary.rpAfter === 0 && -effective < s.rpDeduction;
  const tone = effective > 0 ? 'is-pos' : effective < 0 ? 'is-neg' : 'is-zero';
  let caption: string | null = null;
  if (floorHit) caption = `Die Strafe wäre ${fmtInt(s.rpDeduction)} RP. Unter 0 fällst du nie.`;
  else if (s.penaltyApplied && s.rpDeduction > 0) caption = 'Das ist die Strafe dafür.';
  else if (summary.challengeRp) caption = `${fmtSigned(effective - summary.challengeRp)} RP vom Tisch, ${fmtSigned(summary.challengeRp)} RP aus Challenges.`;
  else if (s.commitmentFulfilled && s.escrowRp > 0 && s.escrowRp < effective) caption = `Davon kommen ${fmtInt(s.escrowRp)} RP aus den Pflicht-Händen.`;
  const forfeited = s.penaltyApplied && s.escrowForfeited > 0 ? `${fmtInt(s.escrowForfeited)} RP aus dieser Runde sind verfallen. ` : null;

  const rank = frame.rank;
  const missing = frame.nextRank ? Math.max(0, frame.nextRank.minRp - summary.rpAfter) : 0;
  const percent = Math.round(frame.fraction * 1000) / 10;
  // A higher league brings its rim. RP and what they bring belong to an account.
  const leagueOf = (rp: number, place: number | null) => (rp > 0 ? getRankForRp(rp, place) : null);
  const [before, after] = [leagueOf(summary.rpBefore, null), leagueOf(summary.rpAfter, position)];
  const climbed = s.account && after && betterRank(before?.id ?? null, after.id) !== (before?.id ?? null) ? after : null;

  // A gain is felt when its number stands, a higher league with its rim. A loss is only seen.
  const counted = frame.phase === 'bar' || frame.phase === 'reveal';
  const moment = effective <= 0 || !counted ? null : climbed && frame.revealNext ? 'win' : 'place';
  useEffect(() => {
    if (moment) feel(moment);
  }, [moment]);

  // Keyboard: the screen itself holds the focus (no ring around the button on arrival). Enter / Space / Escape first
  // fast-forward a running reveal, then continue.
  const rootRef = useRef<HTMLDivElement>(null);
  const goOn = () => {
    if (!skip()) onClose();
  };
  useDialog(rootRef, true, goOn);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    goOn();
  };

  return (
    <div
      className="lc-result"
      role="dialog"
      aria-modal="true"
      aria-labelledby="kc-summary-title"
      data-qa="competitive-summary"
      data-phase={frame.phase}
      ref={rootRef}
      tabIndex={-1}
      onKeyDown={onKey}
      onClick={skip}
    >
      <div className="lc-result-column">
        <h2 className="lc-visually-hidden" id="kc-summary-title">
          Session-Abrechnung
        </h2>
        <p className="lc-result-context">
          {contextLabel(s)}, {tier.name}{' '}
          <span className="lc-num">
            {fmtInt(tier.smallBlind)}/{fmtInt(tier.bigBlind)}
          </span>
        </p>

        <div className="lc-result-hero">
          {/* Keyed by league: a promotion swaps the emblem with one crisp scale pop. No light behind it. */}
          <span className="lc-result-emblem" key={rank.id}>
            <Emblem src={rank.iconPath} size={56} alt={rank.name} />
          </span>
          <p className={`lc-result-rp ${tone}`} aria-label={summaryRpText(effective)}>
            <span className="lc-num lc-result-rp-value" data-qa="summary-rp">
              {summaryCountNumber(frame.shownDelta, effective)}
            </span>
            <span className="lc-result-rp-unit">RP</span>
          </p>
          {caption && <p className="lc-result-caption">{caption}</p>}
        </div>

        <div className="lc-result-sheet">
          <div className="lc-result-league">
            <p className="lc-result-league-line">
              <span className="lc-result-league-name">{rank.name}</span>
              <Qty value={fmtInt(Math.round(frame.barRp))} unit="RP" qa="summary-total" />
            </p>
            <div className="lc-result-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)}>
              <span className="lc-result-fill" style={{ '--frac': percent / 100, background: rank.accentColor } as CSSProperties} />
            </div>
            <p className={`lc-result-next${frame.revealNext ? ' is-shown' : ''}`} aria-hidden={!frame.revealNext}>
              {frame.revealNext &&
                (frame.nextRank ? (
                  <span data-qa="summary-next">
                    Noch <span className="lc-num">{fmtInt(missing)}</span> RP bis {frame.nextRank.name}
                  </span>
                ) : (
                  <span data-qa="summary-next">{rank.id === 'meister' ? 'Das ist die höchste Liga.' : `Meister wirst du unter den besten ${MEISTER_TOP_N}.`}</span>
                ))}
            </p>
            {climbed && (
              <p className={`lc-result-next lc-result-rim${frame.revealNext ? ' is-shown' : ''}`} aria-hidden={!frame.revealNext} data-qa="summary-rim">
                <img src={RIM_SRC[rimOf(climbed.id)]} alt="" draggable={false} />
                <span>Der {climbed.name}-Rand gehört dir. Er liegt im Atelier.</span>
              </p>
            )}
          </div>

          <dl className="lc-result-strip">
            <div>
              <dt>Netto-Chips</dt>
              <dd className={`lc-num ${s.netChips > 0 ? 'is-pos' : s.netChips < 0 ? 'is-neg' : ''}`}>{fmtSigned(s.netChips)}</dd>
            </div>
            <div>
              <dt>Deine Chips</dt>
              <dd className="lc-num">{fmtInt(summary.bankrollAfter)}</dd>
            </div>
            <div>
              <dt>Pflicht-Hände</dt>
              <dd className="lc-result-hands">
                <span className="lc-num">{s.activeHandsPlayed}</span>
                <span className="lc-num lc-result-hands-of">/{s.requiredActiveHands}</span>
              </dd>
            </div>
          </dl>

          {(forfeited || s.severity === 'ranking_warning') && (
            <p className="lc-result-note">
              {forfeited}
              {s.severity === 'ranking_warning' && 'Du bist in 24 Stunden schon öfter zu früh gegangen, deshalb ist die Strafe höher.'}
            </p>
          )}
          {lockLeft > 0 && (
            <p className="lc-result-note is-lock">
              <LineIcon name="lock" size={13} />
              <span>
                Du bist noch <span className="lc-num tabular-nums">{fmtClock(lockLeft)}</span> für Competitive gesperrt. Casual geht weiter.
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
          >
            Weiter
          </button>
        </div>
      </div>
    </div>
  );
}
