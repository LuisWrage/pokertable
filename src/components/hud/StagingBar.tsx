import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useBetDraft } from '../../hooks/useBetDraft';
import { AmountText } from '../table/BetTag';

interface Props {
  /** `table`: above the staged pile on the felt. `dock`: inside the action dock (compact landscape). */
  variant: 'table' | 'dock';
}

/**
 * "− Betrag +" stepper for the staged chips (draftBetAmount). − / + move by the last clicked chip value,
 * × (or Escape) clears the pile. Shown only while chips are staged on the hero's turn.
 */
export default function StagingBar({ variant }: Props) {
  const ctl = useBetDraft();
  const reduce = useReducedMotion();
  const show = !!ctl && ctl.enabled && ctl.draft > 0;
  return (
    <AnimatePresence>
      {show && ctl && (
        <motion.div
          key="bar"
          className={`kyoto-stage-bar kyoto-stage-bar--${variant}`}
          role="group"
          aria-label="Gesetzte Chips"
          data-qa={`stage-bar-${variant}`}
          initial={{ opacity: 0, y: reduce ? 0 : 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: reduce ? 0 : 3, transition: { duration: 0.14 } }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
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
            onClick={ctl.clear}
          >
            ×
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
