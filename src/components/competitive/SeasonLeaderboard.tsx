import { useEffect, useMemo, useRef } from 'react';
import { buildSeasonLeaderboard, SEASON_LABEL } from '../../competitive/seasonLeaderboard';
import type { CompetitiveProfile } from '../../competitive/profileStore';
import { getRankForRp, rankProgress } from '../../competitive/tiers';
import { Emblem, LineIcon } from './CompIcon';
import { fmtInt } from './format';

function fmtBb(n: number): string {
  const v = Math.round(n * 10) / 10;
  const s = Math.abs(v).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${s}`;
}

/**
 * Season board set like a printed ranking table: a large season title, the player's own standing with a 2px
 * progress line, then plain rows divided by hairlines. The own row carries a 2px washi line on the left, no box.
 */
export default function SeasonLeaderboard({ profile, name }: { profile: CompetitiveProfile; name: string }) {
  const rows = useMemo(
    () => buildSeasonLeaderboard({ playerId: profile.playerId, name: name || 'Du', rp: profile.rp, netBb: profile.netBbTotal }),
    [profile.playerId, profile.rp, profile.netBbTotal, name],
  );
  const own = rows.find((r) => r.isYou);
  const rank = getRankForRp(profile.rp, own?.position ?? null);
  const progress = rankProgress(profile.rp);

  // Open on the player's own row, not on the top of a table they may be far down in.
  const ownRow = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    ownRow.current?.scrollIntoView({ block: 'center' });
  }, []);

  return (
    <section className="lc-sheet lc-board" data-qa="season-leaderboard" aria-label="Rangliste">
      <header className="lc-sheet-head">
        <div className="lc-sheet-heading">
          <h2 className="lc-sheet-title">{SEASON_LABEL}</h2>
          <p className="lc-sheet-sub">
            <span className="lc-num">6</span>-Max Ranked · Platz <span className="lc-num">{own?.position ?? '–'}</span> von{' '}
            <span className="lc-num">{rows.length}</span>
          </p>
        </div>
        <div className="lc-standing">
          <Emblem src={rank.iconPath} size={28} alt={rank.name} />
          <div className="lc-standing-body">
            <p className="lc-standing-rank">
              {rank.name} · <span className="lc-num">{fmtInt(profile.rp)} RP</span>
            </p>
            <p className="lc-standing-next">
              {progress.next ? (
                <>
                  Noch <span className="lc-num">{fmtInt(progress.missingRp)} RP</span> bis {progress.next.name}
                </>
              ) : (
                'Höchste RP-Liga · Meister über die Top 25'
              )}
            </p>
            <div className="lc-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress.fraction * 100)}>
              <span className="lc-progress-fill" style={{ width: `${Math.round(progress.fraction * 100)}%`, background: (progress.next ?? progress.current).accentColor }} />
            </div>
          </div>
        </div>
      </header>

      <div className="lc-board-scroll">
        <table className="lc-rows">
          <thead>
            <tr>
              <th className="lc-col-pos">#</th>
              <th>Spieler</th>
              <th>Liga</th>
              <th className="lc-col-num lc-col-bb">Netto BB</th>
              <th className="lc-col-num">RP</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.playerId} className={r.isYou ? 'is-you' : undefined} ref={r.isYou ? ownRow : undefined}>
                <td className="lc-col-pos lc-num">
                  {r.position === 1 ? (
                    <span className="lc-crown" title="Platz 1">
                      <LineIcon name="crown-minimal" size={14} />
                    </span>
                  ) : (
                    r.position
                  )}
                </td>
                <td>
                  <span className="lc-player">
                    {r.name}
                    {r.isYou && <span className="lc-you">Du</span>}
                  </span>
                </td>
                <td>
                  <span className="lc-league">
                    <Emblem src={r.rank.iconPath} size={18} />
                    {r.rank.name}
                  </span>
                </td>
                <td className={`lc-col-num lc-col-bb lc-num ${r.netBb > 0 ? 'is-pos' : r.netBb < 0 ? 'is-neg' : ''}`}>{fmtBb(r.netBb)}</td>
                <td className="lc-col-num lc-num">{fmtInt(r.rp)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
