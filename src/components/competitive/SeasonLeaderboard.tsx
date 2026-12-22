import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FIELD_STEP_MS, seasonFieldAt } from '../../competitive/seasonField';
import { buildSeasonLeaderboard, SEASON_LABEL } from '../../competitive/seasonLeaderboard';
import type { CompetitiveProfile } from '../../competitive/profileStore';
import { getRankForRp, rankProgress } from '../../competitive/tiers';
import { prefersReducedMotion } from '../../hooks/useReducedMotion';
import { Emblem, LineIcon } from './CompIcon';
import Qty from '../lobby/Qty';
import { fmtInt } from './format';

function fmtBb(n: number): string {
  const v = Math.round(n * 10) / 10;
  const s = Math.abs(v).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${s}`;
}

/** Places gained or lost since yesterday. Nothing for a player who kept their place. */
function Move({ by }: { by: number | null }) {
  if (!by) return null;
  const n = Math.abs(by);
  const label = `${n} ${n === 1 ? 'Platz' : 'Plätze'} ${by > 0 ? 'gewonnen' : 'verloren'} seit gestern`;
  return (
    <span className={`lc-move lc-num ${by > 0 ? 'is-up' : 'is-down'}`} title={label} aria-label={label}>
      {n}
    </span>
  );
}

/** The simulated field moves on in steps; the open board follows it. */
function useFieldStep(): number {
  const read = () => Math.floor(Date.now() / FIELD_STEP_MS);
  const [step, setStep] = useState(read);
  useEffect(() => {
    const t = window.setInterval(() => setStep(read()), 20_000);
    return () => window.clearInterval(t);
  }, []);
  return step;
}

/**
 * Season board set like a printed ranking table, floating without any sheet or card over the dimmed room: a large
 * season title, the player's own standing with a 2px progress line, then plain rows divided by hairlines. The own
 * row carries a 2px washi line on the left, no box.
 */
export default function SeasonLeaderboard({ profile, name }: { profile: CompetitiveProfile; name: string }) {
  const step = useFieldStep();
  const rows = useMemo(
    () =>
      buildSeasonLeaderboard(
        { playerId: profile.playerId, name: name || 'Du', rp: profile.rp, netBb: profile.netBbTotal, hands: profile.handsPlayed },
        seasonFieldAt(step * FIELD_STEP_MS),
      ),
    [profile.playerId, profile.rp, profile.netBbTotal, profile.handsPlayed, name, step],
  );
  const own = rows.find((r) => r.isYou);
  const rank = getRankForRp(profile.rp, own?.position ?? null);
  const progress = rankProgress(profile.rp);

  // Open on the player's own row, not on the top of a table they may be far down in.
  const list = useRef<HTMLDivElement>(null);
  const ownRow = useRef<HTMLDivElement>(null);
  const [atTop, setAtTop] = useState(true);
  // Scroll only the list itself (scrollIntoView would also move the fixed lobby behind it).
  const ownTop = useCallback(() => {
    const row = ownRow.current;
    const box = list.current;
    if (!row || !box) return 0;
    // Whole rows only: the list never opens on half a player.
    const above = Math.round((row.offsetTop - box.offsetTop - (box.clientHeight - row.offsetHeight) / 2) / row.offsetHeight);
    return Math.max(0, above * row.offsetHeight);
  }, []);
  useEffect(() => {
    if (list.current) list.current.scrollTop = ownTop();
  }, [ownTop]);
  const jump = () => {
    list.current?.scrollTo({ top: atTop ? ownTop() : 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  };

  return (
    <section className="lc-sheet lc-board" data-qa="season-leaderboard" aria-label="Rangliste">
      <header className="lc-sheet-head">
        <div className="lc-sheet-heading">
          <h2 className="lc-sheet-title">{SEASON_LABEL}</h2>
          <div className="lc-board-line">
            <p className="lc-sheet-sub">
              {own ? (
                <>
                  Platz <span className="lc-num">{own.position}</span> von <span className="lc-num">{rows.length}</span>
                </>
              ) : (
                <>
                  <span className="lc-num">{rows.length}</span> Spieler, du noch ohne Platz
                </>
              )}
            </p>
            {own && (
              <button type="button" className="lc-text-btn" data-qa="board-jump" onClick={jump}>
                {atTop ? 'Zu meinem Platz' : 'Zur Spitze'}
              </button>
            )}
          </div>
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
              <span className="lc-progress-fill" style={{ width: `${Math.round(progress.fraction * 100)}%`, background: rank.accentColor }} />
            </div>
          </div>
        </div>
      </header>

      {/* Column heads stand outside the scroll area, so the rows can pass under a soft fade instead of a solid bar. */}
      <div className="lc-rows" role="table" aria-label="Saison-Rangliste">
        <div className="lc-row lc-row--head" role="row">
          <span role="columnheader">#</span>
          <span role="columnheader">Spieler</span>
          <span role="columnheader">Liga</span>
          <span role="columnheader" className="lc-col-num lc-col-hands">
            Hände
          </span>
          <span role="columnheader" className="lc-col-num lc-col-bb">
            Netto BB
          </span>
          <span role="columnheader" className="lc-col-num">
            RP
          </span>
        </div>
        <div className="lc-board-scroll" role="rowgroup" ref={list} onScroll={(e) => setAtTop(e.currentTarget.scrollTop < 24)}>
          {rows.map((r) => (
            <div key={r.playerId} role="row" className={`lc-row${r.isYou ? ' is-you' : ''}`} ref={r.isYou ? ownRow : undefined}>
              <span role="cell" className="lc-col-pos">
                <span className="lc-num lc-place">
                  {r.position === 1 ? (
                    <span className="lc-crown" title="Platz 1">
                      <LineIcon name="crown-minimal" size={14} />
                    </span>
                  ) : (
                    r.position
                  )}
                </span>
                <Move by={r.moved} />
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
              <span role="cell" className="lc-col-num lc-col-hands lc-num">
                {fmtInt(r.hands)}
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
