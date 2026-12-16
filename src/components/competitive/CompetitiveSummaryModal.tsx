import type { CompetitiveSummary } from '../../competitive/clientSession';
import { getRankForRp, getTier } from '../../competitive/tiers';
import { useNow } from '../../hooks/useNow';
import { Emblem, LineIcon } from './CompIcon';
import RankProgress from './RankProgress';
import { fmtClock, fmtInt, fmtSigned } from './format';

const REASON: Record<CompetitiveSummary['settlement']['reason'], string> = {
  leave: 'Tisch verlassen',
  broke: 'Stack aufgebraucht',
  afk_kick: 'Wegen Abwesenheit vom Tisch entfernt',
  disconnect: 'Verbindung nicht rechtzeitig zurück',
};

/** Session settlement shown back in the lobby: net chips, new bankroll, RP change, current rank, lock hint. */
export default function CompetitiveSummaryModal({ summary, onClose }: { summary: CompetitiveSummary; onClose: () => void }) {
  const s = summary.settlement;
  const tier = getTier(s.tierId);
  const rank = getRankForRp(summary.rpAfter, null);
  const now = useNow(summary.lockedUntil !== null);
  const lockLeft = summary.lockedUntil !== null ? summary.lockedUntil - now : 0;
  return (
    <div className="kc-modal-scrim" role="presentation">
      <div className="kc-modal" role="dialog" aria-modal="true" aria-labelledby="kc-summary-title" data-qa="competitive-summary">
        <h2 className="kc-modal-title" id="kc-summary-title">
          Session-Abrechnung
        </h2>
        <p className="kc-modal-sub">
          {tier.name} <span className="kc-num">{fmtInt(tier.smallBlind)} / {fmtInt(tier.bigBlind)}</span> · {REASON[s.reason]}
        </p>
        <dl className="kc-summary-grid">
          <div>
            <dt>Netto-Chips</dt>
            <dd className={`kc-num ${s.netChips > 0 ? 'is-pos' : s.netChips < 0 ? 'is-neg' : ''}`}>{fmtSigned(s.netChips)}</dd>
          </div>
          <div>
            <dt>Bankroll neu</dt>
            <dd className="kc-num">{fmtInt(summary.bankrollAfter)}</dd>
          </div>
          <div>
            <dt>RP-Änderung</dt>
            <dd className={`kc-num ${s.rpDelta > 0 ? 'is-pos' : s.rpDelta < 0 ? 'is-neg' : ''}`}>{fmtSigned(s.rpDelta)} RP</dd>
          </div>
          <div>
            <dt>Aktive Hände</dt>
            <dd className="kc-num">
              {s.activeHandsPlayed} / {s.requiredActiveHands}
            </dd>
          </div>
        </dl>
        {s.penaltyApplied && (
          <p className="kc-modal-note is-warn">
            Vorzeitiger Abbruch: {s.escrowForfeited > 0 ? <>+{fmtInt(s.escrowForfeited)} RP Escrow verfallen, </> : null}
            <span className="kc-num">−{fmtInt(s.rpDeduction)} RP</span> Strafe
            {-s.rpDelta < s.rpDeduction ? ' (dein RP-Stand fällt nicht unter 0).' : '.'}
            {s.severity === 'ranking_warning' && ' Wiederholte Abbrüche wirken sich direkt auf dein Season-Ranking aus.'}
          </p>
        )}
        <div className="kc-card kc-summary-rank">
          <Emblem src={rank.iconPath} size={36} alt={rank.name} />
          <div className="kc-summary-rank-body">
            <span className="kc-label">Aktueller Rang</span>
            <span className="kc-rank-name">
              {rank.name} <span className="kc-num kc-rp">{fmtInt(summary.rpAfter)} RP</span>
            </span>
            <RankProgress rp={summary.rpAfter} />
          </div>
        </div>
        {lockLeft > 0 && (
          <p className="kc-lock-note">
            <LineIcon name="lock" size={16} />
            <span>
              Competitive pausiert · noch <span className="kc-num">{fmtClock(lockLeft)}</span> — Casual bleibt frei spielbar
            </span>
          </p>
        )}
        <button type="button" className="kc-primary" onClick={onClose} autoFocus>
          Weiter
        </button>
      </div>
    </div>
  );
}
