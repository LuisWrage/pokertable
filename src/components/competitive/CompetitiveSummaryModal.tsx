import type { CompetitiveSummary } from '../../competitive/clientSession';
import { getRankForRp, getTier, rankProgress } from '../../competitive/tiers';
import { useNow } from '../../hooks/useNow';
import { Emblem, LineIcon } from './CompIcon';
import { fmtClock, fmtInt, fmtSigned } from './format';

type Settlement = CompetitiveSummary['settlement'];

function contextLabel(s: Settlement): string {
  if (s.reason === 'afk_kick') return 'Wegen Abwesenheit entfernt';
  if (s.reason === 'disconnect') return 'Verbindung nicht rechtzeitig zurück';
  if (s.reason === 'broke') return 'Stack aufgebraucht';
  return s.penaltyApplied ? 'Vorzeitiger Abbruch' : 'Session abgeschlossen';
}

/** "+14 RP", "−15 RP", "0 RP": no ± for a change that did not happen. */
function rpText(n: number): string {
  if (n === 0) return '0 RP';
  return `${n > 0 ? '+' : '−'}${fmtInt(Math.abs(n))} RP`;
}

/**
 * Session settlement shown back in the lobby, built like a quiet scorecard: the effective RP change with the
 * league emblem and progress first, then net chips, new bankroll and the commitment as hairline rows.
 * The big number is always what really happened to the RP balance (rpAfter - rpBefore). When the RP floor of 0
 * swallowed (part of) a penalty, the caption says so instead of listing a deduction that never landed.
 */
export default function CompetitiveSummaryModal({ summary, onClose }: { summary: CompetitiveSummary; onClose: () => void }) {
  const s = summary.settlement;
  const tier = getTier(s.tierId);
  const rank = getRankForRp(summary.rpAfter, null);
  const progress = rankProgress(summary.rpAfter);
  const now = useNow(summary.lockedUntil !== null);
  const lockLeft = summary.lockedUntil !== null ? summary.lockedUntil - now : 0;

  const effective = summary.rpAfter - summary.rpBefore;
  const floorHit = s.penaltyApplied && s.rpDeduction > 0 && summary.rpAfter === 0 && -effective < s.rpDeduction;
  const tone = effective > 0 ? 'is-pos' : effective < 0 ? 'is-neg' : 'is-zero';
  let caption: string | null = null;
  if (floorHit) caption = `Untergrenze erreicht · Strafe: −${fmtInt(s.rpDeduction)} RP`;
  else if (s.penaltyApplied && s.rpDeduction > 0) caption = 'Strafe für den vorzeitigen Abbruch';
  else if (s.commitmentFulfilled && s.escrowRp > 0) caption = `inklusive Escrow +${fmtInt(s.escrowRp)} RP`;
  const forfeited = s.penaltyApplied && s.escrowForfeited > 0 ? `+${fmtInt(s.escrowForfeited)} RP Escrow verfallen` : null;

  return (
    <div className="kc-modal-scrim" role="presentation">
      <div className="kc-modal kc-scorecard" role="dialog" aria-modal="true" aria-labelledby="kc-summary-title" data-qa="competitive-summary">
        <header className="kc-score-head">
          <p className="kc-score-context">
            {tier.name}{' '}
            <span className="kc-num">
              {fmtInt(tier.smallBlind)}/{fmtInt(tier.bigBlind)}
            </span>{' '}
            · {contextLabel(s)}
          </p>
          <h2 className="kc-modal-title" id="kc-summary-title">
            Session-Abrechnung
          </h2>
        </header>

        <div className="kc-score-focus">
          <Emblem src={rank.iconPath} size={38} alt={rank.name} />
          <div className="kc-score-focus-body">
            <p className="kc-score-rp">
              <span className={`kc-num kc-score-rp-value ${tone}`} data-qa="summary-rp">
                {rpText(effective)}
              </span>
              {caption && <span className="kc-score-rp-caption">{caption}</span>}
            </p>
            <p className="kc-score-league">
              {progress.next ? (
                <>
                  {rank.name} ·{' '}
                  <span className="kc-num">
                    {fmtInt(summary.rpAfter)} / {fmtInt(progress.next.minRp)} RP
                  </span>{' '}
                  bis {progress.next.name}
                </>
              ) : (
                <>
                  {rank.name} · <span className="kc-num">{fmtInt(summary.rpAfter)} RP</span> · höchste RP-Liga
                </>
              )}
            </p>
            <div
              className="kc-progress-track"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progress.fraction * 100)}
            >
              <span
                className="kc-progress-fill"
                style={{ width: `${Math.round(progress.fraction * 100)}%`, background: (progress.next ?? progress.current).accentColor }}
              />
            </div>
          </div>
        </div>

        <dl className="kc-score-rows">
          <div>
            <dt>Netto-Chips</dt>
            <dd className={`kc-num ${s.netChips > 0 ? 'is-pos' : s.netChips < 0 ? 'is-neg' : ''}`}>{fmtSigned(s.netChips)}</dd>
          </div>
          <div>
            <dt>Bankroll neu</dt>
            <dd className="kc-num">{fmtInt(summary.bankrollAfter)}</dd>
          </div>
          <div>
            <dt>Pflicht-Hände</dt>
            <dd className="kc-num">
              {s.activeHandsPlayed} / {s.requiredActiveHands}
            </dd>
          </div>
        </dl>

        {(forfeited || s.severity === 'ranking_warning') && (
          <p className="kc-score-note">
            {forfeited}
            {forfeited && s.severity === 'ranking_warning' ? ' · ' : ''}
            {s.severity === 'ranking_warning' && 'Wiederholte Abbrüche wirken sich direkt auf dein Season-Ranking aus.'}
          </p>
        )}
        {lockLeft > 0 && (
          <p className="kc-lock-note">
            <LineIcon name="lock" size={14} />
            <span>
              Competitive pausiert · noch <span className="kc-num">{fmtClock(lockLeft)}</span> — Casual bleibt frei spielbar
            </span>
          </p>
        )}
        <button type="button" className="kc-primary kc-score-continue" onClick={onClose} autoFocus>
          Weiter
        </button>
      </div>
    </div>
  );
}
