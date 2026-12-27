import { AnimatePresence, motion } from 'framer-motion';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useBetDraft } from '../../hooks/useBetDraft';
import { AmountText } from '../table/BetTag';
import Icon from '../ui/Icon';
import { DUR, EASE } from '../ui/motion';

/**
 * "− amount +" above the chips staged on the cloth in the own turn. Minus and plus move by the last chip that was pressed,
 * the cross (or Escape) takes the pile back. `onlyClear`: only the cross, where the amount stands beside the table anyway.
 */
export default function StagingBar({ onlyClear = false }: { onlyClear?: boolean }) {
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
          exit={{ opacity: 0, transition: { duration: DUR.leave, ease: EASE.in } }}
          transition={{ duration: DUR.enter, ease: EASE.out }}
        >
          {ctl.pulseKey > 0 && <span key={ctl.pulseKey} className="kyoto-stage-bar-pulse" aria-hidden />}
          {!onlyClear && (
            <>
              <button
                type="button"
                className="kyoto-stage-bar-btn"
                data-qa="stage-minus"
                aria-label={`Um ${ctl.fmt(ctl.stepDenom)} verringern`}
                onClick={() => ctl.stepBy(-1)}
              >
                <Icon name="minus" size={16} />
              </button>
              <span className="kyoto-stage-bar-val num" data-qa="stage-value" aria-live="polite">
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
                <Icon name="plus" size={16} />
              </button>
            </>
          )}
          <button
            type="button"
            className="kyoto-stage-bar-btn"
            data-qa="stage-clear"
            aria-label="Gesetzte Chips zurücknehmen (Esc)"
            onClick={() => {
              ctl.clear();
              ctl.setRaiseOpen(false);
            }}
          >
            <Icon name="close" size={16} />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
