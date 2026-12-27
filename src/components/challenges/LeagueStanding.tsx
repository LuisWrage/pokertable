import type { ReactNode } from 'react';
import { getRankForRp, MEISTER_TOP_N, rankProgress } from '../../../shared/competitive/tiers';
import { fmtInt } from '../../../shared/utils/format';
import LeagueWay from '../competitive/LeagueWay';
import Qty from '../lobby/Qty';
import LeagueSeal from './LeagueSeal';

interface Props {
  rp: number;
  position: number | null;
  /** Smaller, behind the name of the league. */
  beside?: ReactNode;
  /** The large number of the view, below the name of the league. */
  children: ReactNode;
  className?: string;
}

/** The own league: its rim with the sign inside, the large number, and the way to the rim that comes next. */
export default function LeagueStanding({ rp, position, beside, children, className }: Props) {
  const rank = getRankForRp(rp, position);
  const { next, missingRp } = rankProgress(rp);
  const goal = next?.id ?? (rank.id === 'meister' ? null : 'meister');
  return (
    <div className={`${className ? `${className} ` : ''}league`}>
      <LeagueSeal league={rank.id} className="league-now" />
      <div className="league-text">
        <h2 className="league-name">
          {rank.name}
          {beside}
        </h2>
        {children}
      </div>
      <div className="league-way">
        <LeagueWay rp={rp} />
        <p className="league-next">
          {next ? (
            <>
              Noch <Qty value={fmtInt(missingRp)} unit="RP" /> bis {next.name}
            </>
          ) : goal ? (
            `Unter den besten ${MEISTER_TOP_N} wirst du Meister`
          ) : (
            `Du stehst unter den besten ${MEISTER_TOP_N}`
          )}
        </p>
      </div>
      {goal && <LeagueSeal league={goal} className="league-goal" />}
    </div>
  );
}
