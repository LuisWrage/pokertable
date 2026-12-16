import type { PublicTableState } from '../../types/protocol';
import Drawer from '../common/Drawer';
import { fmtAmount } from '../common/format';
import { AmountText } from '../table/BetTag';

interface Props {
  open: boolean;
  onClose: () => void;
  state: PublicTableState;
  mySeatIndex: number | null;
  showBB: boolean;
  /** Bottom sheet (portrait phone). False: the usual side drawer (action column layout). */
  sheet?: boolean;
}

/** Phone: the chip ranking as a bottom sheet, so no box ever blocks a corner of the table. */
export default function MobileRankingSheet({ open, onClose, state, mySeatIndex, showBB, sheet = true }: Props) {
  const rows = state.seats
    .filter((s): s is NonNullable<typeof s> => s !== null)
    .slice()
    .sort((a, b) => b.stack - a.stack);
  return (
    <Drawer open={open} title="Ranking" onClose={onClose} sheet={sheet}>
      <ol className="m-ranking" data-qa="ranking-sheet">
        {rows.map((s, i) => (
          <li key={s.playerId} className={s.seatIndex === mySeatIndex ? 'is-me' : ''}>
            <span className="m-ranking-pos tabular-nums">{i + 1}.</span>
            <span className="m-ranking-name">{s.name}</span>
            {s.isBot && !s.isSimulatedOpponent && <span className="m-ranking-tag">Bot</span>}
            <span className="m-ranking-stack tabular-nums">
              <AmountText text={fmtAmount(s.stack, state.config.bigBlind, showBB)} />
            </span>
          </li>
        ))}
        {rows.length === 0 && <li className="m-ranking-empty">Noch keine Spieler.</li>}
      </ol>
    </Drawer>
  );
}
