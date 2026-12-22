import { createContext, useContext, type CSSProperties, type ReactNode, type SyntheticEvent } from 'react';
import { motion, useTransform, type MotionValue } from 'framer-motion';
import { chipAt, chipDiscVars, placeIn, type ChipColumn, type ClayChipVisual } from '../../utils/chipBreakdown';
import { CHIP_SKIN_SRC, type ChipSkinId } from '../../cosmetics/loadout';
import '../../styles/kyoto-cosmetics.css';

export type ChipVariant = 'playerStack' | 'streetBet' | 'centerPot';

/**
 * The chip set all chips of a table are drawn with, the pot included. One table has one kind of chips: the viewer's
 * own set dresses the whole table in their own view (like their floor), never one seat only.
 */
export const TableChipSkin = createContext<ChipSkinId | undefined>(undefined);

export interface ChipStackProps {
  /** The chips, bottom first, one column per value (chipBreakdown.ts). */
  columns: ChipColumn[];
  variant: ChipVariant;
  className?: string;
  /** Chip set; default: the one of the table. */
  skin?: ChipSkinId;
  /**
   * In flight (`p` 0 -> 1): every colour travels from its column in `start` to its column in `end`. `joins`: chips
   * lie there already, so the ground shadow of the moving pile fades before it would darken theirs.
   */
  glide?: { p: MotionValue<number>; start?: ChipColumn[]; end?: ChipColumn[]; joins?: boolean };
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
  const skin = useContext(TableChipSkin);
  const style: VarStyle = { '--i': i, '--jx': jitter, ...chipDiscVars(visual) };
  return (
    <span className="kyoto-chip-disc" data-d={visual.denomination} style={style}>
      <img src={visual.webpSrc} alt="" decoding="sync" draggable={false} onError={(e) => onSpriteError(e, visual.svgFallbackSrc)} />
      {skin && <img className="kyoto-chip-skin" data-d={visual.denomination} src={CHIP_SKIN_SRC[skin]} alt="" decoding="sync" draggable={false} />}
    </span>
  );
}

function GlideColumn({ col, glide, children }: { col: ChipColumn; glide: NonNullable<ChipStackProps['glide']>; children: ReactNode }) {
  const a = placeIn(col, glide.start);
  const b = placeIn(col, glide.end);
  const x = useTransform(glide.p, (v) => `calc(${(a.x + (b.x - a.x) * v - col.offsetX).toFixed(3)} * var(--s))`);
  const y = useTransform(glide.p, (v) => `calc(${(a.y + (b.y - a.y) * v - col.offsetY).toFixed(3)} * var(--s))`);
  const shade = useTransform(glide.p, (v) => (glide.joins ? Math.max(0, Math.min(1, (0.98 - v) / 0.2)) : 1));
  const vars: VarStyle = { '--ox': col.offsetX, '--oy': col.offsetY };
  return (
    <motion.span className="kyoto-chip-col" style={{ ...vars, x, y }}>
      <motion.span className="kyoto-chip-ground" style={{ opacity: shade }} />
      {children}
    </motion.span>
  );
}

/**
 * Real 2.5D stoneware chip pile. Centred on its zero-size parent anchor: per column a soft ground shadow, then each
 * chip lifted by one vertical step with a solid clay edge underneath (see .kyoto-chip-* in table.css).
 */
export default function ChipStack({ columns, variant, className, skin, glide }: ChipStackProps) {
  const table = useContext(TableChipSkin);
  if (columns.length === 0) return null;
  const worn = skin ?? table;
  return (
    <TableChipSkin.Provider value={worn}>
      <div className={`kyoto-chip-cluster ${VARIANT_CLASS[variant]} ${className ?? ''}`} data-chips={variant} data-skin={worn} aria-hidden>
        {columns.map((col) => {
          const vars: VarStyle = { '--ox': col.offsetX, '--oy': col.offsetY };
          const chips = Array.from({ length: col.count }, (_, i) => <ChipDisc key={i} visual={chipAt(col, i)} i={i} jitter={col.jitters[i] ?? 0} />);
          return glide ? (
            <GlideColumn key={col.denomination} col={col} glide={glide}>{chips}</GlideColumn>
          ) : (
            <span className="kyoto-chip-col" style={vars} key={col.denomination}>
              <span className="kyoto-chip-ground" />
              {chips}
            </span>
          );
        })}
      </div>
    </TableChipSkin.Provider>
  );
}
