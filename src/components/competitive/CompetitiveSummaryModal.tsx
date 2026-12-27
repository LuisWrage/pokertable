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
import { MEISTER_TOP_N, betterRank, getRankForRp, getTier } from '../../../shared/competitive/tiers';
import { useDialog } from '../../hooks/useDialog';
import { useNow } from '../../hooks/useNow';
import { prefersReducedMotion } from '../../hooks/useReducedMotion';
import LeagueSeal from '../challenges/LeagueSeal';
import Qty from '../lobby/Qty';
import Button from '../ui/Button';
import Note from '../ui/Note';
import { fmtClock, fmtInt, fmtSigned } from '../../../shared/utils/format';
import LeagueWay from './LeagueWay';

type Settlement = CompetitiveSummary['settlement'];

/** How the table ended. */
function ending(s: Settlement): string {
  if (s.reason === 'afk_kick') return 'Du warst zu lange weg und bist nicht mehr am Tisch.';
  if (s.reason === 'disconnect') return 'Deine Verbindung kam nicht rechtzeitig zurück.';
  if (s.reason === 'broke') return 'Dein Stack ist leer.';
  return s.penaltyApplied ? 'Du bist zu früh gegangen.' : 'Du hast den Tisch verlassen.';
}

/** Where the RP come from. When the floor of 0 RP swallowed (part of) a penalty, it says so. */
function origin({ settlement: s, rpBefore, rpAfter, challengeRp }: CompetitiveSummary): string | null {
  const effective = rpAfter - rpBefore;
  if (s.penaltyApplied && s.rpDeduction > 0) {
    const cost = `Das kostet ${fmtInt(s.rpDeduction)} RP`;
    return rpAfter === 0 && -effective < s.rpDeduction ? `${cost}, aber unter 0 RP geht es nicht.` : `${cost}.`;
  }
  if (challengeRp) return `${fmtSigned(effective - challengeRp)} RP vom Tisch, ${fmtSigned(challengeRp)} RP aus Challenges.`;
  if (s.commitmentFulfilled && s.escrowRp > 0 && s.escrowRp < effective) return `${fmtSigned(s.escrowRp)} RP davon kommen vom Tisch.`;
  return null;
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
 * Session settlement back in the lobby: the whole screen, on the floor of the club. The RP change is the one huge
 * number, below it one sentence on where it comes from. Then the own league as it stands in Challenges, three figures
 * side by side, one yellow button. A new league is the one moment with the rim of a chip and its six inlays.
 * The large number is always what really happened to the RP balance (rpAfter - rpBefore).
 * A click anywhere on the screen fast-forwards the reveal.
 */
export default function CompetitiveSummaryModal({ summary, position, onClose }: { summary: CompetitiveSummary; position: number | null; onClose: () => void }) {
  const s = summary.settlement;
  const tier = getTier(s.tierId);
  const now = useNow(summary.lockedUntil !== null);
  const lockLeft = summary.lockedUntil !== null ? summary.lockedUntil - now : 0;
  const { frame, skip } = useSummaryFrames(summary.rpBefore, summary.rpAfter, position);

  const effective = summary.rpAfter - summary.rpBefore;
  const { rank, nextRank } = frame;
  const missing = nextRank ? Math.max(0, nextRank.minRp - summary.rpAfter) : 0;
  // A higher league brings its rim. RP and what they bring belong to an account.
  const leagueOf = (rp: number, place: number | null) => (rp > 0 ? getRankForRp(rp, place) : null);
  const [before, after] = [leagueOf(summary.rpBefore, null), leagueOf(summary.rpAfter, position)];
  const climbed = s.account && after && betterRank(before?.id ?? null, after.id) !== (before?.id ?? null) ? after : null;
  const arrived = climbed?.id === rank.id;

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
      <main className="lc-result-column">
        <header className="lc-result-story">
          <h1 className="lc-result-context" id="kc-summary-title">
            {tier.name}{' '}
            <span className="lc-num">
              {fmtInt(tier.smallBlind)}/{fmtInt(tier.bigBlind)}
            </span>
          </h1>
          <p className="lc-result-rp" aria-label={summaryRpText(effective)} style={{ '--signs': summaryCountNumber(effective, effective).length } as CSSProperties}>
            <Qty
              value={summaryCountNumber(frame.shownDelta, effective)}
              unit="RP"
              tone={effective > 0 ? 'good' : effective < 0 ? 'bad' : undefined}
              size="xl"
              qa="summary-rp"
            />
          </p>
          <p className="lc-result-sentence">
            {ending(s)} {origin(summary)}
          </p>
        </header>

        <div className="lc-result-rest">
          <div className={`lc-result-league${climbed ? ' is-climb' : ''}`}>
            <div className="league">
              {/* Keyed by league: a promotion swaps the rim with one spring. */}
              <span className={`league-now lc-result-seal${arrived ? ' has-climbed' : ''}`} key={rank.id}>
                {arrived && <ChipRim />}
                <LeagueSeal league={rank.id} />
              </span>
              <div className="league-text">
                <h2 className={`league-name${arrived ? ' lc-result-new' : ''}`}>{arrived ? `Du bist jetzt in ${rank.name}` : rank.name}</h2>
                <Qty size="l" value={fmtInt(Math.round(frame.barRp))} unit="RP" qa="summary-total" />
              </div>
              <div className="league-way">
                {/* A new league has a bar of its own that begins at its start. */}
                <LeagueWay key={rank.id} rp={Math.round(frame.barRp)} />
                <p className={`league-next lc-result-next${frame.revealNext ? ' is-shown' : ''}`} aria-hidden={!frame.revealNext}>
                  {frame.revealNext && (
                    <span data-qa="summary-next">
                      {nextRank ? (
                        <>
                          Noch <Qty value={fmtInt(missing)} unit="RP" /> bis {nextRank.name}
                        </>
                      ) : rank.id === 'meister' ? (
                        `Du stehst unter den besten ${MEISTER_TOP_N}`
                      ) : (
                        `Unter den besten ${MEISTER_TOP_N} wirst du Meister`
                      )}
                    </span>
                  )}
                </p>
              </div>
              {nextRank && <LeagueSeal league={nextRank.id} className="league-goal" />}
            </div>
            {climbed && (
              <p className={`lc-result-climb${frame.revealNext ? ' is-shown' : ''}`} aria-hidden={!frame.revealNext} data-qa="summary-rim">
                Der {climbed.name}-Rand gehört dir. Du findest ihn im Atelier.
              </p>
            )}
          </div>

          <dl className="lc-result-strip">
            <div>
              <dt>Am Tisch</dt>
              <dd className="lc-num">{fmtSigned(s.netChips)}</dd>
            </div>
            <div>
              <dt>Deine Chips</dt>
              <dd className="lc-num">{fmtInt(summary.bankrollAfter)}</dd>
            </div>
            <div>
              <dt>Hände</dt>
              <dd>
                <span className="lc-num">{s.activeHandsPlayed}</span>
                <span className="lc-num lc-result-hands-of">/{s.requiredActiveHands}</span>
              </dd>
            </div>
          </dl>

          <div className="lc-result-notes">
            {s.penaltyApplied && s.escrowForfeited > 0 && (
              <Note tone="info">
                {fmtSigned(s.escrowForfeited)} RP aus dieser Runde sind verfallen.
              </Note>
            )}
            {s.severity === 'ranking_warning' && <Note tone="warn" icon="warning">Du bist in 24 Stunden mehrmals früh gegangen, deshalb kostet es anderthalbmal so viel.</Note>}
            {lockLeft > 0 && (
              <Note tone="warn" icon="lock">
                Competitive macht für dich noch <span className="num">{fmtClock(lockLeft)}</span> Pause. Casual kannst du sofort spielen.
              </Note>
            )}
          </div>
          <Button
            kind="main"
            size="l"
            wide
            className="lc-result-continue"
            data-qa="summary-continue"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
          >
            Weiter
          </Button>
        </div>
      </main>
    </div>
  );
}

/** Six inlays on a circle that counts 36 around. */
const INLAYS = '2.4 3.6';

/** The rim of a chip around the new league, as it grows around a winner's seat. */
function ChipRim() {
  return (
    <svg className="lc-result-chip" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <circle cx="50" cy="50" r="45" />
      <circle className="is-inlays" cx="50" cy="50" r="45" pathLength={36} strokeDasharray={INLAYS} />
    </svg>
  );
}
