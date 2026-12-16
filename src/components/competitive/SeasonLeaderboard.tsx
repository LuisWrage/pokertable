import { useEffect, useMemo, useRef } from 'react';
import { buildSeasonLeaderboard, SEASON_LABEL } from '../../competitive/seasonLeaderboard';
import type { CompetitiveProfile } from '../../competitive/profileStore';
import { getRankForRp, rankProgress } from '../../competitive/tiers';
import { Emblem, LineIcon } from './CompIcon';
import Qty from '../lobby/Qty';
import { fmtInt } from './format';

function fmtBb(n: number): string {
  const v = Math.round(n * 10) / 10;
  const s = Math.abs(v).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${s}`;
}

/**
 * Season board set like a printed ranking table, floating without any sheet or card over the dimmed room: a large
 * season title, the player's own standing with a 2px progress line, then plain rows divided by hairlines. The own
 * row carries a 2px washi line on the left, no box.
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
  const ownRow = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = ownRow.current;
    const box = row?.parentElement;
    // Scroll only the list itself (scrollIntoView would also move the fixed lobby behind it).
    if (row && box) box.scrollTop = row.offsetTop - box.offsetTop - (box.clientHeight - row.offsetHeight) / 2;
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
              {rank.name} · <Qty value={fmtInt(profile.rp)} unit="RP" />
            </p>
            <p className="lc-standing-next">
              {progress.next ? (
                <>
                  Noch <Qty value={fmtInt(progress.missingRp)} unit="RP" /> bis {progress.next.name}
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

      {/* Column heads stand outside the scroll area, so the rows can pass under a soft fade instead of a solid bar. */}
      <div className="lc-rows" role="table" aria-label="Season-Rangliste">
        <div className="lc-row lc-row--head" role="row">
          <span role="columnheader">#</span>
          <span role="columnheader">Spieler</span>
          <span role="columnheader">Liga</span>
          <span role="columnheader" className="lc-col-num lc-col-bb">
            Netto BB
          </span>
          <span role="columnheader" className="lc-col-num">
            RP
          </span>
        </div>
        <div className="lc-board-scroll" role="rowgroup">
          {rows.map((r) => (
            <div key={r.playerId} role="row" className={`lc-row${r.isYou ? ' is-you' : ''}`} ref={r.isYou ? ownRow : undefined}>
              <span role="cell" className="lc-num lc-col-pos">
                {r.position === 1 ? (
                  <span className="lc-crown" title="Platz 1">
                    <LineIcon name="crown-minimal" size={14} />
                  </span>
                ) : (
                  r.position
                )}
              </span>
              <span role="cell" className="lc-player">
                <span className="lc-player-name">{r.name}</span>
                {/* Without a profile name the row is already called "Du": the marker would only repeat it. */}
                {r.isYou && r.name !== 'Du' && <span className="lc-you">Du</span>}
              </span>
              <span role="cell" className="lc-league">
                <Emblem src={r.rank.iconPath} size={18} />
                {r.rank.name}
              </span>
              <span role="cell" className={`lc-col-num lc-col-bb lc-num ${r.netBb > 0 ? 'is-pos' : r.netBb < 0 ? 'is-neg' : ''}`}>
                {fmtBb(r.netBb)}
              </span>
              <span role="cell" className="lc-col-num lc-num">
                {fmtInt(r.rp)}
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
