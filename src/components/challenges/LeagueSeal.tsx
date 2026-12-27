import { rimOf } from '../../../shared/challenges/keepsakes';
import { getRank, type RankId } from '../../../shared/competitive/tiers';
import { stoolSrc } from '../../../shared/cosmetics/loadout';

/** A league as a thing: the rim it puts around a seat, its sign on the ivory inside. As large as its place (`--seal`). */
export default function LeagueSeal({ league, className }: { league: RankId; className?: string }) {
  return (
    <span className={`${className ? `${className} ` : ''}seal`} aria-hidden="true">
      <img src={stoolSrc(rimOf(league))} alt="" draggable={false} />
      <img className="seal-sign" src={getRank(league).iconPath} alt="" draggable={false} />
    </span>
  );
}
