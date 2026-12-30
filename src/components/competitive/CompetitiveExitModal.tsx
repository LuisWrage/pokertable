import { useEffect, useRef } from 'react';
import { motion, useIsPresent } from 'framer-motion';
import { strikeConsequence } from '../../../shared/competitive/competitiveEngine';
import type { ExitTerms } from '../../competitive/exitTerms';
import type { CompetitiveTier } from '../../../shared/competitive/tiers';
import type { CompetitiveSeatState } from '../../../shared/types/protocol';
import { DIALOG, FADE } from '../../config/motion';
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
  // While it goes, the focus is back already and nothing on it answers any more.
  const present = useIsPresent();
  useDialog(panel, present, stay);
  // After useDialog, which has to remember where the focus came from: `autoFocus` would be there before it.
  const safe = useRef<HTMLButtonElement>(null);
  useEffect(() => safe.current?.focus({ preventScroll: true }), []);
  const missing = Math.max(0, comp.requiredActiveHands - comp.activeHandsPlayed);
  const next = strikeConsequence(tier, strikesInLast24h + 1);
  // An early leave forfeits what the round has won, and what it has lost comes on top of the penalty.
  const round = terms.waitsForHand ? 0 : terms.rp;
  const cost = next.rpDeduction + Math.max(0, -round);

  return (
    <motion.div className="kc-modal-scrim" role="presentation" onClick={stay} {...FADE} style={{ pointerEvents: present ? undefined : 'none' }}>
      <motion.div className="kc-modal" ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="kc-exit-title" data-qa="competitive-exit" onClick={(e) => e.stopPropagation()} {...DIALOG}>
        <h2 className="kc-modal-title" id="kc-exit-title">
          Tisch verlassen?
        </h2>
        {terms.penaltyFree ? (
          <>
            <p className="kc-modal-text">
              {comp.commitmentFulfilled ? 'Deine Pflicht-Hände sind gespielt.' : terms.payout <= 0 && !terms.waitsForHand ? 'Dein Stack ist aufgebraucht.' : 'Am Tisch sind weniger als drei aktive Spieler.'} Du kannst ohne
              Strafe gehen.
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
            {missing === 1 ? 'Dir fehlt' : 'Dir fehlen'} noch <span className="kc-num">{missing}</span> Pflicht-{missing === 1 ? 'Hand' : 'Hände'}. Gehst du jetzt, verlierst du{' '}
            <span className="kc-num is-neg">{fmtInt(cost)}</span> RP
            {round < 0 && (
              <>
                , <span className="kc-num">{fmtInt(next.rpDeduction)}</span> davon als Strafe
              </>
            )}
            .
            {round > 0 && (
              <>
                {' '}
                Deine <span className="kc-num">{fmtInt(round)}</span> RP aus dieser Runde verfallen.
              </>
            )}{' '}
            {
              {
                warning_first: 'Beim nächsten Mal in 24 Stunden bist du danach 5 Minuten für Competitive gesperrt.',
                lock_5m: 'Danach bist du 5 Minuten für Competitive gesperrt.',
                ranking_warning: 'Du bist in 24 Stunden schon öfter zu früh gegangen, deshalb ist die Strafe höher.',
              }[next.severity]
            }
          </p>
        )}
        {terms.leftInPot > 0 && (
          <p className="kc-modal-note is-warn" data-qa="exit-left-in-pot">
            Deine laufende Hand wird gefoldet. <span className="kc-num">{fmtInt(terms.leftInPot)}</span> Chips bleiben im Pot.
          </p>
        )}
        {terms.waitsForHand && <p className="kc-modal-note">Deine Hand läuft noch. Abgerechnet wird, sobald sie zu Ende ist.</p>}
        {leaving ? (
          <p className="kc-modal-note" role="status">
            Abrechnung läuft …
          </p>
        ) : (
          <div className="kc-modal-actions">
            <button ref={safe} type="button" className="kc-primary" onClick={onStay}>
              Am Tisch bleiben
            </button>
            <button type="button" className={terms.penaltyFree ? 'kc-secondary' : 'kc-secondary is-alarm'} data-qa="competitive-leave" onClick={onLeave}>
              {terms.penaltyFree ? 'Tisch verlassen' : 'Trotzdem verlassen'}
            </button>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
}
