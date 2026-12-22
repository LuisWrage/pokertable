import type { CSSProperties, ReactNode } from 'react';
import { motion, useTransform, type MotionValue } from 'framer-motion';
import { placeIn, type ChipColumn } from '../../utils/chipBreakdown';
import ChipStack, { type ChipStackProps } from './ChipStack';

interface Glide {
  /** 0 -> 1: every colour travels from its column in `start` to its column in `end`. */
  p: MotionValue<number>;
  start?: ChipColumn[];
  end?: ChipColumn[];
  /** Chips lie there already: the ground shadow of the moving pile fades before it would darken theirs. */
  joins?: boolean;
}

function GlideColumn({ col, p, start, end, joins, children }: Glide & { col: ChipColumn; children: ReactNode }) {
  const a = placeIn(col, start);
  const b = placeIn(col, end);
  const x = useTransform(p, (v) => `calc(${(a.x + (b.x - a.x) * v - col.offsetX).toFixed(3)} * var(--s))`);
  const y = useTransform(p, (v) => `calc(${(a.y + (b.y - a.y) * v - col.offsetY).toFixed(3)} * var(--s))`);
  const shade = useTransform(p, (v) => (joins ? Math.max(0, Math.min(1, (0.98 - v) / 0.2)) : 1));
  const vars = { '--ox': col.offsetX, '--oy': col.offsetY } as CSSProperties;
  return (
    <motion.span className="kyoto-chip-col" style={{ ...vars, x, y }}>
      <motion.span className="kyoto-chip-ground" style={{ opacity: shade }} />
      {children}
    </motion.span>
  );
}

/** A chip pile on its way: the same pile as ChipStack, its columns regroup while it flies. */
export default function GlidingChips({ p, start, end, joins, ...pile }: Glide & Omit<ChipStackProps, 'renderColumn'>) {
  return (
    <ChipStack
      {...pile}
      renderColumn={(col, chips) => (
        <GlideColumn key={col.denomination} col={col} p={p} start={start} end={end} joins={joins}>
          {chips}
        </GlideColumn>
      )}
    />
  );
}
