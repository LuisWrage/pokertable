import { getRankForRp, MEISTER_TOP_N, rankProgress } from '../../../shared/competitive/tiers';
import { fmtInt } from '../../../shared/utils/format';
import Qty from '../lobby/Qty';
import { Emblem } from './CompIcon';

/** The player's own league: emblem, RP, the way to the next league and a 2px progress line. */
export default function SeasonStanding({ rp, position }: { rp: number; position: number | null }) {
  const rank = getRankForRp(rp, position);
  const progress = rankProgress(rp);
  const percent = Math.round(progress.fraction * 100);
  return (
    <div className="lc-standing">
      <Emblem src={rank.iconPath} size={28} alt={rank.name} />
      <div className="lc-standing-body">
        <p className="lc-standing-rank">
          {rank.name} <Qty className="lc-standing-rp" value={fmtInt(rp)} unit="RP" />
        </p>
        <p className="lc-standing-next">
          {progress.next ? (
            <>
              Noch <span className="lc-num">{fmtInt(progress.missingRp)}</span> RP bis {progress.next.name}
            </>
          ) : rank.id === 'meister' ? (
            'Das ist die höchste Liga.'
          ) : (
            `Meister wirst du unter den besten ${MEISTER_TOP_N}.`
          )}
        </p>
        <div className="lc-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <span className="lc-progress-fill" style={{ width: `${percent}%`, background: rank.accentColor }} />
        </div>
      </div>
    </div>
  );
}
