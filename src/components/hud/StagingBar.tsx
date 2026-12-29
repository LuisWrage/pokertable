import { AnimatePresence, motion } from 'framer-motion';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useBetDraft } from '../../hooks/useBetDraft';
import { feel } from '../../utils/feel';
import { AmountText } from '../table/BetTag';
import { DUR, EASE_GLIDE } from '../../config/motion';

/**
 * "− Betrag +" stepper for the staged chips (draftBetAmount). − / + move by the last clicked chip value,
 * × (or Escape) clears the pile. Stands above the staged pile on the felt, shown only while chips are staged on the hero's turn.
 */
export default function StagingBar() {
  const ctl = useBetDraft();
  const reduce = useReducedMotion();
  const show = !!ctl && ctl.enabled && ctl.draft > 0;
  return (
    <AnimatePresence>
      {show && ctl && (
        <motion.div
          key="bar"
          className="kyoto-stage-bar"
          role="group"
          aria-label="Gesetzte Chips"
          data-qa="stage-bar"
          initial={{ opacity: 0, y: reduce ? 0 : 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: reduce ? 0 : 3, transition: { duration: DUR.fast } }}
          transition={{ duration: DUR.base, ease: EASE_GLIDE }}
        >
          {ctl.pulseKey > 0 && <span key={ctl.pulseKey} className="kyoto-stage-bar-pulse" aria-hidden />}
          <button
            type="button"
            className="kyoto-stage-bar-btn"
            data-qa="stage-minus"
            aria-label={`Um ${ctl.fmt(ctl.stepDenom)} verringern`}
            onClick={() => ctl.stepBy(-1)}
          >
            −
          </button>
          <span className="kyoto-stage-bar-val tabular-nums" data-qa="stage-value" aria-live="polite">
            <AmountText text={ctl.fmt(ctl.draft)} />
            <span className="kyoto-stage-bar-step" aria-label={`Schrittweite ${ctl.fmt(ctl.stepDenom)}`}>
              ±{ctl.fmt(ctl.stepDenom)}
            </span>
          </span>
          <button
            type="button"
            className="kyoto-stage-bar-btn"
            data-qa="stage-plus"
            aria-label={`Um ${ctl.fmt(ctl.stepDenom)} erhöhen`}
            disabled={ctl.draft >= ctl.heroStack}
            onClick={() => ctl.stepBy(1)}
          >
            +
          </button>
          <button
            type="button"
            className="kyoto-stage-bar-btn kyoto-stage-bar-clear"
            data-qa="stage-clear"
            aria-label="Gesetzte Chips zurücknehmen (Esc)"
            title="Zurücknehmen (Esc)"
            onClick={() => {
              feel('step');
              ctl.clear();
            }}
          >
            ×
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
