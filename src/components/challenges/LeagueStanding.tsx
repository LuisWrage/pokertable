import type { ReactNode } from 'react';
import { getRankForRp, MEISTER_TOP_N, rankProgress } from '../../../shared/competitive/tiers';
import { fmtInt } from '../../../shared/utils/format';
import Qty from '../lobby/Qty';
import Progress from '../ui/Progress';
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
  const { current, next, missingRp } = rankProgress(rp);
  const goal = next?.id ?? (rank.id === 'meister' ? null : 'meister');
  return (
    <div className={`${className ? `${className} ` : ''}league`}>
      <LeagueSeal league={rank.id} className="league-now" />
      <div className="league-text">
        <p className="league-name">
          {rank.name}
          {beside}
        </p>
        {children}
      </div>
      <div className="league-way">
        {next && <Progress value={rp - current.minRp} max={next.minRp - current.minRp} label={`Weg zu ${next.name}`} children={null} />}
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
