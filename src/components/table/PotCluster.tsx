import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import ChipStack from './ChipStack';
import { AmountText } from './BetTag';
import type { CenterLayout } from './layout';

interface Props {
  center: CenterLayout;
  /** Whole pot including street bets still in front of the players. */
  potTotal: number;
  /** Chips already collected into the middle: potTotal - sum of street bets. */
  collected: number;
  /** Changes whenever a new street / hand starts (collected chips then wait for the flight). */
  streetKey: string;
  /** How long a rising pile waits for the bet chips to arrive after a street change. */
  holdMs: number;
  sideCount: number;
  sideTitle: string;
  text: string;
}

/** Architectural pot plate (hairline, 2px corners) plus the collected-pot clay chips. */
export default function PotCluster({ center, potTotal, collected, streetKey, holdMs, sideCount, sideTitle, text }: Props) {
  const [shown, setShown] = useState(collected);
  const shownRef = useRef(collected);
  const keyRef = useRef(streetKey);
  useEffect(() => {
    const streetChanged = keyRef.current !== streetKey;
    keyRef.current = streetKey;
    const apply = () => {
      shownRef.current = collected;
      setShown(collected);
    };
    if (streetChanged && collected > shownRef.current) {
      const id = window.setTimeout(apply, holdMs);
      return () => window.clearTimeout(id);
    }
    apply();
    return undefined;
  }, [collected, streetKey, holdMs]);

  if (potTotal <= 0) return null;
  return (
    <>
      <div className="pt-at kyoto-z-pot" style={{ left: `${center.potChips.x}%`, top: `${center.potChips.y}%` }}>
        {shown > 0 && <ChipStack amount={shown} variant="centerPot" />}
      </div>
      <div className="pt-at kyoto-z-pot" style={{ left: `${center.potPlaque.x}%`, top: `${center.potPlaque.y}%` }}>
        <motion.div
          className="kyoto-pot-plate"
          data-qa="pot"
          title={sideTitle || undefined}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.2 }}
        >
          <span className="kyoto-pot-label">Pot</span>
          <span className="kyoto-pot-value tabular-nums">
            <AmountText text={text} />
          </span>
          {sideCount > 0 && <span className="kyoto-pot-side">+{sideCount} Side</span>}
        </motion.div>
      </div>
    </>
  );
}
