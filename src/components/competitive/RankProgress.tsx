import { rankProgress } from '../../competitive/tiers';
import { fmtInt } from './format';

/** Thin progress bar to the next RP rank, with the RP still missing. */
export default function RankProgress({ rp }: { rp: number }) {
  const p = rankProgress(rp);
  return (
    <div className="kc-progress">
      <div className="kc-progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p.fraction * 100)}>
        <span className="kc-progress-fill" style={{ width: `${Math.round(p.fraction * 100)}%`, background: (p.next ?? p.current).accentColor }} />
      </div>
      <p className="kc-progress-label">
        {p.next ? (
          <>
            Noch <span className="kc-num">{fmtInt(p.missingRp)} RP</span> bis {p.next.name}
          </>
        ) : (
          'Höchste RP-Liga erreicht · Meister über die Top 25'
        )}
      </p>
    </div>
  );
}
