import { useMemo } from 'react';
import { buildSeasonLeaderboard, SEASON_LABEL } from '../../competitive/seasonLeaderboard';
import type { CompetitiveProfile } from '../../competitive/profileStore';
import { Emblem, LineIcon } from './CompIcon';
import RankProgress from './RankProgress';
import { fmtInt } from './format';

function fmtBb(n: number): string {
  const v = Math.round(n * 10) / 10;
  const s = Math.abs(v).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${s}`;
}

/** Season table in the style of the session ledger: #, player, league, net BB, RP; own row highlighted. */
export default function SeasonLeaderboard({ profile, name }: { profile: CompetitiveProfile; name: string }) {
  const rows = useMemo(
    () => buildSeasonLeaderboard({ playerId: profile.playerId, name: name || 'Du', rp: profile.rp, netBb: profile.netBbTotal }),
    [profile.playerId, profile.rp, profile.netBbTotal, name],
  );
  return (
    <div className="kc-season" data-qa="season-leaderboard">
      <div className="kc-season-head">
        <h3 className="kc-season-title">{SEASON_LABEL} · Kyoto Indigo</h3>
        <RankProgress rp={profile.rp} />
      </div>
      <div className="kc-card kc-card--flush">
        <table className="kc-table">
          <thead>
            <tr>
              <th className="kc-col-pos">#</th>
              <th>Spieler</th>
              <th>Liga</th>
              <th className="kc-col-num">Netto BB</th>
              <th className="kc-col-num">RP</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.playerId} className={r.isYou ? 'is-you' : undefined}>
                <td className="kc-col-pos kc-num">
                  {r.position === 1 ? (
                    <span className="kc-pos-crown" title="Platz 1">
                      <LineIcon name="crown-minimal" size={14} />
                    </span>
                  ) : (
                    r.position
                  )}
                </td>
                <td>
                  <span className="kc-player">
                    {r.name}
                    {r.isYou && <span className="kc-you">Du</span>}
                  </span>
                </td>
                <td>
                  <span className="kc-league">
                    <Emblem src={r.rank.iconPath} size={18} />
                    {r.rank.name}
                  </span>
                </td>
                <td className={`kc-col-num kc-num ${r.netBb > 0 ? 'is-pos' : r.netBb < 0 ? 'is-neg' : ''}`}>{fmtBb(r.netBb)}</td>
                <td className="kc-col-num kc-num">{fmtInt(r.rp)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
