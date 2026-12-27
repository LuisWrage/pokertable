import { getRankForRp, MEISTER_TOP_N, rankProgress } from '../../../shared/competitive/tiers';
import { fmtInt } from '../../../shared/utils/format';
import Qty from '../lobby/Qty';
import Progress from '../ui/Progress';
import { Emblem } from './CompIcon';

/** The own league in two lines: emblem, name and RP, and the way to the next league. */
export default function SeasonStanding({ rp, position }: { rp: number; position: number | null }) {
  const rank = getRankForRp(rp, position);
  const { current, next, missingRp } = rankProgress(rp);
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
      {next && (
        <Progress className="lc-season-way" value={rp - current.minRp} max={next.minRp - current.minRp} label={`Weg zu ${next.name}`}>
          {null}
        </Progress>
      )}
    </div>
  );
}
