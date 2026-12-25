import { useRef } from 'react';
import { strikeConsequence } from '../../../shared/competitive/competitiveEngine';
import type { ExitTerms } from '../../competitive/exitTerms';
import type { CompetitiveTier } from '../../../shared/competitive/tiers';
import type { CompetitiveSeatState } from '../../../shared/types/protocol';
import { useDialog } from '../../hooks/useDialog';
import { fmtInt } from '../../../shared/utils/format';

interface Props {
  tier: CompetitiveTier;
  comp: CompetitiveSeatState;
  terms: ExitTerms;
  /** Early leaves in the last 24 h before this one. */
  strikesInLast24h: number;
  leaving: boolean;
  onStay: () => void;
  onLeave: () => void;
}

/** Transparent exit dialog: exactly what leaving now costs or pays. */
export default function CompetitiveExitModal({ tier, comp, terms, strikesInLast24h, leaving, onStay, onLeave }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  // While the settlement runs there is nothing left to decide.
  const stay = leaving ? () => undefined : onStay;
  useDialog(panel, true, stay);
  const missing = Math.max(0, comp.requiredActiveHands - comp.activeHandsPlayed);
  const next = strikeConsequence(tier, strikesInLast24h + 1);
  const escrow = Math.max(0, terms.rp);
  const z = fmtInt(next.rpDeduction);
  const lostEscrow = escrow > 0 ? `verfallen deine +${fmtInt(escrow)} RP aus dieser Runde und ` : '';

  return (
    <div className="kc-modal-scrim" role="presentation" onClick={stay}>
      <div className="kc-modal" ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="kc-exit-title" data-qa="competitive-exit" onClick={(e) => e.stopPropagation()}>
        <h2 className="kc-modal-title" id="kc-exit-title">
          Tisch verlassen?
        </h2>
        {terms.penaltyFree ? (
          <>
            <p className="kc-modal-text">
              {comp.commitmentFulfilled ? 'Deine Pflicht-Hände sind gespielt.' : terms.payout <= 0 && !terms.waitsForHand ? 'Dein Stack ist aufgebraucht.' : 'Der Tisch hat weniger als drei aktive Spieler.'} Du kannst
              straffrei gehen.
            </p>
            <dl className="kc-summary-grid is-two">
              <div>
                <dt>Voraussichtlich</dt>
                <dd className={`kc-num ${terms.waitsForHand ? '' : terms.rp > 0 ? 'is-pos' : terms.rp < 0 ? 'is-neg' : ''}`}>
                  {terms.waitsForHand ? 'offen' : `${terms.rp > 0 ? '+' : terms.rp < 0 ? '−' : '±'}${fmtInt(Math.abs(terms.rp))} RP`}
                </dd>
              </div>
              <div>
                <dt>Zurück zu deinen Chips</dt>
                <dd className="kc-num">{terms.waitsForHand ? 'offen' : `${fmtInt(terms.payout)} Chips`}</dd>
              </div>
            </dl>
          </>
        ) : (
          <p className="kc-modal-text" data-qa="exit-penalty-text">
            Noch <span className="kc-num">{missing}</span> aktive Hände bis zum straffreien Ausstieg. Wenn du jetzt gehst, {lostEscrow}
            {next.severity === 'warning_first' && (
              <>
                dir werden <span className="kc-num is-neg">−{z} RP</span> abgezogen. Beim nächsten Abbruch folgt eine 5-Minuten-Pause.
              </>
            )}
            {next.severity === 'lock_5m' && (
              <>
                dir werden <span className="kc-num is-neg">−{z} RP</span> abgezogen und Competitive wird für 5 Minuten pausiert.
              </>
            )}
            {next.severity === 'ranking_warning' && (
              <>
                dir werden <span className="kc-num is-neg">−{z} RP</span> (1,5×) abgezogen. Wiederholte Abbrüche wirken sich direkt auf deinen
                Platz in der Rangliste aus.
              </>
            )}
          </p>
        )}
        {terms.leftInPot > 0 && (
          <p className="kc-modal-note is-warn" data-qa="exit-left-in-pot">
            Deine laufende Hand wird gefoldet: <span className="kc-num">{fmtInt(terms.leftInPot)}</span> Chips bleiben im Pot.
          </p>
        )}
        {terms.waitsForHand && <p className="kc-modal-note">Deine Hand läuft noch. Abgerechnet wird, sobald sie zu Ende ist.</p>}
        {leaving ? (
          <p className="kc-modal-note" role="status">
            Abrechnung läuft …
          </p>
        ) : (
          <div className="kc-modal-actions">
            <button type="button" className="kc-primary" onClick={onStay} autoFocus>
              Am Tisch bleiben
            </button>
            <button type="button" className={terms.penaltyFree ? 'kc-secondary' : 'kc-secondary is-alarm'} data-qa="competitive-leave" onClick={onLeave}>
              {terms.penaltyFree ? 'Tisch verlassen' : 'Trotzdem verlassen'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
