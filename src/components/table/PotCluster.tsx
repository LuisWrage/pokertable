import type { CSSProperties } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { numberEm } from '../../utils/potLine';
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
  /** Changes each time a street sweep lands: the number takes the bets in with one short pop. */
  pulseKey: number;
  /** "Pot" or "3 Pots" (utils/potLine.ts). */
  word: string;
  text: string;
  /** What each pot holds. */
  detail?: string;
  /** Bets lie left or right of the line: a long amount then takes the room of the word. */
  betsBeside: boolean;
}

/** The largest number on the cloth, below the chips collected in the middle. */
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
              className={`kyoto-pot-plate${text.length >= 7 ? ' is-long' : ''}${betsBeside && text.length >= 7 ? ' is-crowded' : ''}`}
              style={{ '--digits': numberEm(text) } as CSSProperties}
              data-qa="pot"
              title={detail}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
            >
              <span className="kyoto-pot-label">{word}</span>
              <span key={pulseKey} className={`kyoto-pot-value tabular-nums${pulseKey > 0 ? ' has-grown' : ''}`}>
                <AmountText text={text} />
              </span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </>
  );
}
