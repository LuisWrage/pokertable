import { rankProgress } from '../../../shared/competitive/tiers';
import { fmtInt } from '../../../shared/utils/format';
import Progress from '../ui/Progress';

/** The way through one league: where it begins and where the next one starts stand at the ends of the bar. Above Diamant there is no way left. */
export default function LeagueWay({ rp, className }: { rp: number; className?: string }) {
  const { current, next } = rankProgress(rp);
  if (!next) return null;
  return (
    <div className={`${className ? `${className} ` : ''}rp-way num`}>
      <span>{fmtInt(current.minRp)}</span>
      <Progress value={rp - current.minRp} max={next.minRp - current.minRp} label={`Weg zu ${next.name}`}>
        {null}
      </Progress>
      <span>{fmtInt(next.minRp)}</span>
    </div>
  );
}
