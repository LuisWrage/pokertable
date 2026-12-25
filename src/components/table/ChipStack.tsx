import { createContext, useContext, type CSSProperties, type ReactNode, type SyntheticEvent } from 'react';
import { chipAt, chipDiscVars, type ChipColumn, type ClayChipVisual } from '../../utils/chipBreakdown';
import { CHIP_SKIN_SRC, type ChipSkinId } from '../../../shared/cosmetics/loadout';

export type ChipVariant = 'playerStack' | 'streetBet' | 'centerPot';

/** The chip set of the pile around a chip (none: plain clay). Every pile names its own, the table has none in common. */
export const PileChipSkin = createContext<ChipSkinId | undefined>(undefined);

export interface ChipStackProps {
  /** The chips, bottom first, one column per value (chipBreakdown.ts). */
  columns: ChipColumn[];
  variant: ChipVariant;
  className?: string;
  /** Chip set of whoever the chips belong to; in the pot: of whoever put in the most (utils/chipLedger.ts). */
  skin?: ChipSkinId;
  /** Draws one column with its chips; default: it stands still. */
  renderColumn?: (col: ChipColumn, chips: ReactNode) => ReactNode;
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

/** One clay chip, the `i`-th from the cloth. */
export function ChipDisc({ visual, i, jitter }: { visual: ClayChipVisual; i: number; jitter: number }) {
  const skin = useContext(PileChipSkin);
  const style: VarStyle = { '--i': i, '--jx': jitter, ...chipDiscVars(visual) };
  return (
    <span className="kyoto-chip-disc" data-d={visual.denomination} style={style}>
      <img src={visual.webpSrc} alt="" decoding="sync" draggable={false} onError={(e) => onSpriteError(e, visual.svgFallbackSrc)} />
      {skin && <img className="kyoto-chip-skin" data-d={visual.denomination} src={CHIP_SKIN_SRC[skin]} alt="" decoding="sync" draggable={false} />}
    </span>
  );
}

/**
 * Real 2.5D stoneware chip pile. Centred on its zero-size parent anchor: per column a soft ground shadow, then each
 * chip lifted by one vertical step with a solid clay edge underneath (see .kyoto-chip-* in table.css).
 */
export default function ChipStack({ columns, variant, className, skin, renderColumn }: ChipStackProps) {
  if (columns.length === 0) return null;
  return (
    <PileChipSkin.Provider value={skin}>
      <div className={`kyoto-chip-cluster ${VARIANT_CLASS[variant]} ${className ?? ''}`} data-chips={variant} data-skin={skin} aria-hidden>
        {columns.map((col) => {
          const vars: VarStyle = { '--ox': col.offsetX, '--oy': col.offsetY };
          const chips = Array.from({ length: col.count }, (_, i) => <ChipDisc key={i} visual={chipAt(col, i)} i={i} jitter={col.jitters[i] ?? 0} />);
          return renderColumn ? (
            renderColumn(col, chips)
          ) : (
            <span className="kyoto-chip-col" style={vars} key={col.denomination}>
              <span className="kyoto-chip-ground" />
              {chips}
            </span>
          );
        })}
      </div>
    </PileChipSkin.Provider>
  );
}
