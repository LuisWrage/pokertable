import { getRankForRp, MEISTER_TOP_N, rankProgress } from '../../../shared/competitive/tiers';
import { fmtInt } from '../../../shared/utils/format';
import Qty from '../lobby/Qty';
import { Emblem } from './CompIcon';
import LeagueWay from './LeagueWay';

/** The own league in two lines: emblem, name and RP, and the way to the next league. */
export default function SeasonStanding({ rp, position }: { rp: number; position: number | null }) {
  const rank = getRankForRp(rp, position);
  const { next, missingRp } = rankProgress(rp);
  return (
    <div className="lc-season" data-qa="season-standing">
      <Emblem src={rank.iconPath} size={40} />
      <p className="lc-season-name">
        <span className="ui-subheading">{rank.name}</span>
        <Qty value={fmtInt(rp)} unit="RP" />
      </p>
      <p className="lc-season-next">
        {next ? (
          <>
            Noch <Qty value={fmtInt(missingRp)} unit="RP" /> bis {next.name}
          </>
        ) : rank.id === 'meister' ? (
          `Unter den besten ${MEISTER_TOP_N}`
        ) : (
          `Die besten ${MEISTER_TOP_N} sind Meister`
        )}
      </p>
      <LeagueWay className="lc-season-way" rp={rp} />
    </div>
  );
}
