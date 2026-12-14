import type { CSSProperties } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  buildCenterPotChips,
  buildPlayerStackChips,
  buildStreetBetChips,
  type ChipStackLayout,
} from '../../utils/chipBreakdown';

export type ChipVariant = 'playerStack' | 'streetBet' | 'centerPot';

export interface ChipStackProps {
  amount: number;
  variant: ChipVariant;
  className?: string;
}

function layoutFor(amount: number, variant: ChipVariant): ChipStackLayout {
  if (variant === 'playerStack') return buildPlayerStackChips(amount);
  if (variant === 'streetBet') return buildStreetBetChips(amount);
  return buildCenterPotChips(amount);
}

const VARIANT_CLASS: Record<ChipVariant, string> = {
  playerStack: 'pt-chips--player',
  streetBet: 'pt-chips--bet',
  centerPot: 'pt-chips--pot',
};

type VarStyle = CSSProperties & Record<`--${string}`, string | number>;

/**
 * Physical 3D chip pile. Renders centred on its (zero-size) parent anchor: columns of
 * real chip art, each chip lifted by --pt-chip-step with a clay rim and a contact ellipse.
 */
export default function ChipStack({ amount, variant, className }: ChipStackProps) {
  const layout = layoutFor(amount, variant);
  const cols = layout.columns.length;
  if (cols === 0) return null;
  const rootStyle: VarStyle = { '--cols': cols };
  return (
    <div className={`pt-chips ${VARIANT_CLASS[variant]} ${className ?? ''}`} style={rootStyle} aria-hidden>
      <span className="pt-chips-ground" />
      {layout.columns.map((col, ci) => {
        const colStyle: VarStyle = { '--k': ci - (cols - 1) / 2 };
        return (
          <span className="pt-chip-col" style={colStyle} key={ci}>
            <AnimatePresence initial={false}>
              {Array.from({ length: col.visualCount }, (_, j) => {
                const chipStyle: VarStyle = {
                  '--j': j,
                  '--jx': `${col.jitterX[j] ?? 0}px`,
                  '--edge': col.spec.edgeColor,
                };
                return (
                  <motion.span
                    key={`${col.denom}-${j}`}
                    className="pt-chip"
                    style={chipStyle}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0, transition: { duration: 0.15 } }}
                    transition={{ duration: 0.18 }}
                  >
                    <img src={col.spec.assetPath} alt="" draggable={false} />
                  </motion.span>
                );
              })}
            </AnimatePresence>
          </span>
        );
      })}
    </div>
  );
}
