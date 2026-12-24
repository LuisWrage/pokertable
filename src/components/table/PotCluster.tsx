import { AnimatePresence, motion } from 'framer-motion';
import ChipStack from './ChipStack';
import { AmountText } from './BetTag';
import type { ChipColumn } from '../../utils/chipBreakdown';
import type { ChipSkinId } from '../../../shared/cosmetics/loadout';
import type { CenterLayout } from './layout';

interface Props {
  center: CenterLayout;
  /** Whole pot including street bets still in front of the players. */
  potTotal: number;
  /** Collected chips in the middle (lag behind until the street sweep has landed). */
  pile: ChipColumn[];
  /** Chip set of whoever put in the most. */
  skin: ChipSkinId | undefined;
  /** Changes each time a street sweep lands: the plate lights up once, softly. */
  pulseKey: number;
  /** "Pot" or "3 Pots" (utils/potLine.ts). */
  word: string;
  text: string;
  /** What each pot holds. */
  detail?: string;
  /** Bets lie left or right of the line: on a small table a long amount then takes the room of the word. */
  betsBeside: boolean;
}

/** Architectural pot plate (hairline, 2px corners) plus the collected-pot clay chips. */
export default function PotCluster({ center, potTotal, pile, skin, pulseKey, word, text, detail, betsBeside }: Props) {
  return (
    <>
      {/* The server clears the pot with the result; the chips lie there until they leave for the winner. */}
      <div className="pt-at kyoto-z-pot" style={{ left: `${center.potChips.x}%`, top: `${center.potChips.y}%` }}>
        <ChipStack variant="centerPot" columns={pile} skin={skin} />
      </div>
      <div className="pt-at kyoto-z-pot-amount kyoto-pot-zone" style={{ left: `${center.potPlaque.x}%`, top: `${center.potPlaque.y}%` }}>
        <AnimatePresence>
          {potTotal > 0 && (
            <motion.div
              className={`kyoto-pot-plate ${betsBeside && text.length >= 6 ? 'is-crowded' : ''}`}
              data-qa="pot"
              title={detail}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
            >
              {pulseKey > 0 && <span key={pulseKey} className="kyoto-pot-glint" aria-hidden />}
              <span className="kyoto-pot-label">{word}</span>
              <span className="kyoto-pot-value tabular-nums">
                <AmountText text={text} />
              </span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </>
  );
}
