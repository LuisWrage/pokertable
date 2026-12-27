import { strikeConsequence } from '../../../shared/competitive/competitiveEngine';
import type { ExitTerms } from '../../competitive/exitTerms';
import type { CompetitiveTier } from '../../../shared/competitive/tiers';
import type { CompetitiveSeatState } from '../../../shared/types/protocol';
import { fmtInt } from '../../../shared/utils/format';
import Qty from '../lobby/Qty';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import Note from '../ui/Note';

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

const signed = (rp: number) => `${rp > 0 ? '+' : rp < 0 ? '−' : ''}${fmtInt(Math.abs(rp))}`;

/** What follows an early leave besides the RP, as a sentence of its own. */
const FOLLOWS = {
  warning_first: 'Beim nächsten Mal kommen 5 Minuten Pause dazu.',
  lock_5m: 'Außerdem macht Competitive für dich 5 Minuten Pause.',
  ranking_warning: 'Das ist anderthalbmal so viel wie sonst, weil du in den letzten 24 Stunden schon mehrmals früh gegangen bist.',
} as const;

/** The question before leaving a competitive table: exactly what it costs or pays right now. */
export default function CompetitiveExitModal({ tier, comp, terms, strikesInLast24h, leaving, onStay, onLeave }: Props) {
  const missing = Math.max(0, comp.requiredActiveHands - comp.activeHandsPlayed);
  const penalty = strikeConsequence(tier, strikesInLast24h + 1);
  const escrow = Math.max(0, terms.rp);

  return (
    <Dialog
      open
      title="Tisch verlassen?"
      qa="competitive-exit"
      // While the settlement runs there is nothing left to decide.
      onClose={leaving ? () => undefined : onStay}
      actions={
        <>
          <Button kind="main" disabled={leaving} onClick={onStay}>
            Am Tisch bleiben
          </Button>
          <Button kind="quiet" loading={leaving} data-qa="competitive-leave" onClick={onLeave}>
            {terms.penaltyFree ? 'Tisch verlassen' : 'Trotzdem verlassen'}
          </Button>
        </>
      }
    >
      {terms.penaltyFree ? (
        <>
          <p>
            {comp.commitmentFulfilled ? 'Deine Pflicht-Hände sind gespielt.' : terms.payout <= 0 && !terms.waitsForHand ? 'Dein Stack ist aufgebraucht.' : 'Am Tisch sind weniger als drei aktive Spieler.'} Du kannst gehen, ohne RP zu
            verlieren.
          </p>
          {terms.waitsForHand ? (
            <Note tone="info">Deine Hand läuft noch. Abgerechnet wird, sobald sie zu Ende ist.</Note>
          ) : (
            <p className="comp-exit-figures">
              <Qty value={signed(terms.rp)} unit="RP" tone={terms.rp > 0 ? 'good' : terms.rp < 0 ? 'bad' : undefined} size="l" />
              <Qty value={fmtInt(terms.payout)} unit="Chips zurück" size="l" />
            </p>
          )}
        </>
      ) : (
        <>
          <p className="comp-exit-figures">
            <Qty value={`−${fmtInt(penalty.rpDeduction)}`} unit="RP" tone="bad" size="xl" />
          </p>
          <p data-qa="exit-penalty-text">
            Dir {missing === 1 ? 'fehlt noch 1 Pflicht-Hand' : `fehlen noch ${missing} Pflicht-Hände`}. Wenn du jetzt gehst, verlierst du {fmtInt(penalty.rpDeduction)} RP. {FOLLOWS[penalty.severity]}
            {escrow > 0 && ` Deine ${signed(escrow)} RP aus dieser Runde verfallen.`}
          </p>
          {penalty.severity === 'ranking_warning' && <p>Wiederholte Abbrüche wirken sich direkt auf deinen Platz in der Rangliste aus.</p>}
          {terms.waitsForHand && <Note tone="info">Deine Hand läuft noch. Abgerechnet wird, sobald sie zu Ende ist.</Note>}
        </>
      )}
      {terms.leftInPot > 0 && (
        <Note tone="warn" icon="chips">
          <span data-qa="exit-left-in-pot">
            Deine Hand wird gefoldet, <span className="num">{fmtInt(terms.leftInPot)}</span> Chips bleiben im Pot.
          </span>
        </Note>
      )}
    </Dialog>
  );
}
