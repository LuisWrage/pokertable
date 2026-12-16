import { isPenaltyFreeExit, strikeConsequence } from '../../competitive/competitiveEngine';
import type { CompetitiveTier } from '../../competitive/tiers';
import type { CompetitiveSeatState } from '../../types/protocol';
import { fmtInt } from './format';

interface Props {
  tier: CompetitiveTier;
  comp: CompetitiveSeatState;
  /** Chips that would go back to the bankroll right now (stack incl. chips in the current hand). */
  stack: number;
  activePlayersCount: number;
  /** Early leaves in the last 24 h before this one. */
  strikesInLast24h: number;
  leaving: boolean;
  onStay: () => void;
  onLeave: () => void;
}

/** Transparent exit dialog: exactly what leaving now costs or pays. */
export default function CompetitiveExitModal({ tier, comp, stack, activePlayersCount, strikesInLast24h, leaving, onStay, onLeave }: Props) {
  const free = isPenaltyFreeExit({ commitmentFulfilled: comp.commitmentFulfilled, isBroke: stack <= 0, activePlayersCount });
  const missing = Math.max(0, comp.requiredActiveHands - comp.activeHandsPlayed);
  const next = strikeConsequence(tier, strikesInLast24h + 1);
  const escrow = Math.max(0, comp.escrowRp);
  const z = fmtInt(next.rpDeduction);
  const lostEscrow = escrow > 0 ? `verfallen deine +${fmtInt(escrow)} RP aus dieser Runde und ` : '';

  return (
    <div className="kc-modal-scrim" role="presentation" onClick={leaving ? undefined : onStay}>
      <div className="kc-modal" role="dialog" aria-modal="true" aria-labelledby="kc-exit-title" data-qa="competitive-exit" onClick={(e) => e.stopPropagation()}>
        <h2 className="kc-modal-title" id="kc-exit-title">
          Tisch verlassen?
        </h2>
        {free ? (
          <>
            <p className="kc-modal-text">
              {comp.commitmentFulfilled ? 'Deine Pflicht-Hände sind gespielt.' : stack <= 0 ? 'Dein Stack ist aufgebraucht.' : 'Der Tisch hat weniger als drei aktive Spieler.'} Du kannst
              straffrei gehen.
            </p>
            <dl className="kc-summary-grid is-two">
              <div>
                <dt>Voraussichtlich</dt>
                <dd className={`kc-num ${comp.escrowRp > 0 ? 'is-pos' : comp.escrowRp < 0 ? 'is-neg' : ''}`}>
                  {comp.escrowRp > 0 ? '+' : comp.escrowRp < 0 ? '−' : '±'}
                  {fmtInt(Math.abs(comp.escrowRp))} RP
                </dd>
              </div>
              <div>
                <dt>Zurück in die Bankroll</dt>
                <dd className="kc-num">{fmtInt(stack)} Chips</dd>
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
                dir werden <span className="kc-num is-neg">−{z} RP</span> (1,5×) abgezogen — wiederholte Abbrüche wirken sich direkt auf dein
                Season-Ranking aus.
              </>
            )}
          </p>
        )}
        {leaving ? (
          <p className="kc-modal-note" role="status">
            Abrechnung läuft …
          </p>
        ) : (
          <div className="kc-modal-actions">
            <button type="button" className="kc-primary" onClick={onStay} autoFocus>
              Am Tisch bleiben
            </button>
            <button type="button" className={free ? 'kc-secondary' : 'kc-secondary is-alarm'} data-qa="competitive-leave" onClick={onLeave}>
              {free ? 'Tisch verlassen' : 'Trotzdem verlassen'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
