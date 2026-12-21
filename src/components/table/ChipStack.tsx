import type { CSSProperties, SyntheticEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  buildCenterPotChips,
  buildPlayerStackChips,
  buildStreetBetChips,
  chipDiscVars,
  type ChipColumn,
} from '../../utils/chipBreakdown';
import { CHIP_SKIN_SRC, type ChipSkinId } from '../../cosmetics/loadout';
import '../../styles/kyoto-cosmetics.css';

export type ChipVariant = 'playerStack' | 'streetBet' | 'centerPot';

export interface ChipStackProps {
  amount: number;
  variant: ChipVariant;
  /** Seeds the deterministic jitter (player stack / street bet). */
  seatIndex?: number;
  className?: string;
  /** Render exactly these columns instead of breaking `amount` down (e.g. one all-in column in flight). */
  columns?: ChipColumn[];
  /** Street bet in a thin band (slot `betCompact`): at most 2 chips per column. */
  compact?: boolean;
  /** The owner's chip set: a glaze / inlay layer over every chip (value colours stay). Never on the shared pot. */
  skin?: ChipSkinId;
}

function columnsFor(amount: number, variant: ChipVariant, seatIndex: number, compact: boolean): ChipColumn[] {
  if (variant === 'playerStack') return buildPlayerStackChips(amount, seatIndex);
  if (variant === 'streetBet') return buildStreetBetChips(amount, seatIndex, compact ? 2 : 6);
  return buildCenterPotChips(amount);
}

const VARIANT_CLASS: Record<ChipVariant, string> = {
  playerStack: 'is-stack',
  streetBet: 'is-bet',
  centerPot: 'is-pot',
};

type VarStyle = CSSProperties & Record<`--${string}`, string | number>;

/** WebP sprite missing -> swap to the SVG fallback once. */
function onSpriteError(e: SyntheticEvent<HTMLImageElement>, fallback: string) {
  const img = e.currentTarget;
  if (img.dataset.fb === '1') return;
  img.dataset.fb = '1';
  img.src = fallback;
}

/**
 * Real 2.5D stoneware chip pile on the chipBreakdown API. Centred on its zero-size parent
 * anchor: per column a soft ground shadow, then each chip lifted by one vertical
 * step with a solid clay edge underneath (see .kyoto-chip-* in table.css).
 */
export default function ChipStack({ amount, variant, seatIndex = 0, className, columns: given, compact = false, skin }: ChipStackProps) {
  const columns = given ?? columnsFor(amount, variant, seatIndex, compact);
  if (columns.length === 0) return null;
  const skinSrc = skin ? CHIP_SKIN_SRC[skin] : undefined;
  return (
    <div
      className={`kyoto-chip-cluster ${VARIANT_CLASS[variant]} ${className ?? ''}`}
      data-chips={variant}
      data-skin={skinSrc ? skin : undefined}
      aria-hidden
    >
      {columns.map((col) => {
        const colStyle: VarStyle = { '--ox': col.offsetX, '--oy': col.offsetY };
        return (
          <span className="kyoto-chip-col" style={colStyle} key={col.denomination}>
            <span className="kyoto-chip-ground" />
            <AnimatePresence initial={false}>
              {Array.from({ length: col.count }, (_, i) => {
                const chipStyle: VarStyle = {
                  '--i': i,
                  '--jx': col.jitters[i] ?? 0,
                  ...chipDiscVars(col.visual),
                };
                return (
                  <motion.span
                    key={`${col.denomination}-${i}`}
                    className="kyoto-chip-disc"
                    style={chipStyle}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0, transition: { duration: 0.15 } }}
                    transition={{ duration: 0.18 }}
                  >
                    <img
                      src={col.visual.webpSrc}
                      alt=""
                      decoding="sync"
                      draggable={false}
                      onError={(e) => onSpriteError(e, col.visual.svgFallbackSrc)}
                    />
                    {skinSrc && (
                      <img className="kyoto-chip-skin" data-d={col.denomination} src={skinSrc} alt="" decoding="sync" draggable={false} />
                    )}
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
