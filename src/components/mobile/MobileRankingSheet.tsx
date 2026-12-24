import type { PublicTableState } from '../../../shared/types/protocol';
import Drawer from '../common/Drawer';
import { fmtAmount } from '../../../shared/utils/format';
import { placeOf } from '../../utils/ranking';
import PlayerName from '../social/PlayerName';
import { useTablePlayers } from '../social/playerContext';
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
  const players = useTablePlayers();
  const rows = state.seats
    .filter((s): s is NonNullable<typeof s> => s !== null)
    .slice()
    .sort((a, b) => b.stack - a.stack);
  return (
    <Drawer open={open} title="Rangliste" onClose={onClose} sheet={sheet}>
      <ol className="m-ranking" data-qa="ranking-sheet">
        {rows.map((s, i) => (
          <li key={s.playerId} className={s.seatIndex === mySeatIndex ? 'is-me' : ''}>
            <span className="m-ranking-pos tabular-nums">{placeOf(rows, i)}.</span>
            <PlayerName name={s.name} className="m-ranking-name" onOpen={players ? (from) => players.open(s, from) : undefined} />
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
