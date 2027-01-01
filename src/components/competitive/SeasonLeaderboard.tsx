import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { FIELD_STEP_MS, seasonFieldAt } from '../../../shared/competitive/seasonField';
import { seasonAt } from '../../../shared/competitive/season';
import { buildSeasonLeaderboard } from '../../../shared/competitive/seasonLeaderboard';
import type { CompetitiveProfile } from '../../competitive/profileStore';
import { prefersReducedMotion } from '../../hooks/useReducedMotion';
import type { OpenPlayer } from '../../social/openPlayer';
import PlayerName from '../social/PlayerName';
import { Emblem, LineIcon } from './CompIcon';
import SeasonStanding from './SeasonStanding';
import { fmtInt, fmtSignedTenth } from '../../../shared/utils/format';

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

/** How many rows come one after the other when the board opens. */
const ARRIVING = 8;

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

interface Props {
  profile: CompetitiveProfile;
  name: string;
  /** A name leads to that player's window. Missing while nobody could answer for them. */
  onOpenPlayer?: (player: OpenPlayer) => void;
  /** Without an account there are no numbers behind the own row. */
  ownNumbers?: boolean;
}

/**
 * Season board set like a printed ranking table: a large season title and the player's own standing in front of the
 * stone, then plain rows divided by hairlines on the ground of the page. The own row lies on a plate.
 */
export default function SeasonLeaderboard({ profile, name, onOpenPlayer, ownNumbers = false }: Props) {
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
    const top = row.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
    const above = Math.round((top - (box.clientHeight - row.offsetHeight) / 2) / row.offsetHeight);
    return Math.max(0, above * row.offsetHeight);
  }, []);
  // The first row in view, while the rows are still arriving.
  const [arriving, setArriving] = useState<number | null>(null);
  useLayoutEffect(() => {
    const box = list.current;
    if (!box) return;
    box.scrollTop = ownTop();
    const height = (box.firstElementChild as HTMLElement | null)?.offsetHeight;
    setArriving(height ? Math.round(box.scrollTop / height) : 0);
  }, [ownTop]);
  const jump = () => {
    list.current?.scrollTo({ top: atTop ? ownTop() : 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  };

  return (
    <section className="lc-sheet lc-board" data-qa="season-leaderboard" aria-label="Rangliste">
      <header className="lc-sheet-head">
        <div className="lc-sheet-heading">
          <h2 className="lc-sheet-title">{seasonAt(step * FIELD_STEP_MS).label}</h2>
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
              <button type="button" className="lc-ghost is-small" data-qa="board-jump" onClick={jump}>
                {atTop ? 'Zu meinem Platz' : 'Zur Spitze'}
              </button>
            )}
          </div>
        </div>
        <SeasonStanding rp={profile.rp} position={own?.position ?? null} />
      </header>

      {/* Column heads stand outside the scroll area, so the rows can pass under a soft fade instead of a solid bar. */}
      <div className="lc-read lc-rows" role="table" aria-label="Saison-Rangliste">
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
          {rows.map((r, index) => {
            const at = arriving === null ? -1 : index - arriving;
            const comes = at >= 0 && at < ARRIVING;
            return (
              <div
                key={r.playerId}
                role="row"
                className={`lc-row${r.isYou ? ' is-you' : ''}${comes ? ' is-arriving' : ''}`}
                style={comes ? ({ '--i': at } as CSSProperties) : undefined}
                ref={r.isYou ? ownRow : undefined}
                // Once the last one is in, a field that moves on must not let them arrive again.
                onAnimationEnd={comes && (at === ARRIVING - 1 || index === rows.length - 1) ? () => setArriving(null) : undefined}
              >
                <span role="cell" className="lc-col-pos">
                  <span className="lc-num lc-place tabular-nums">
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
                  <PlayerName
                    name={r.name}
                    className="lc-player-name"
                    onOpen={
                      onOpenPlayer && (!r.isYou || ownNumbers)
                        ? (from) => onOpenPlayer({ id: r.playerId, who: r.isYou ? 'me' : { season: r.name }, name: r.name, anchor: from.getBoundingClientRect() })
                        : undefined
                    }
                  />
                  {/* Without a profile name the row is already called "Du": the marker would only repeat it. */}
                  {r.isYou && r.name !== 'Du' && <span className="lc-you">Du</span>}
                </span>
                <span role="cell" className="lc-league">
                  <Emblem src={r.rank.iconPath} size={18} />
                  {r.rank.name}
                </span>
                <span role="cell" className="lc-col-num lc-col-hands lc-num tabular-nums">
                  {fmtInt(r.hands)}
                </span>
                <span role="cell" className={`lc-col-num lc-col-bb lc-num tabular-nums ${r.netBb > 0 ? 'is-pos' : r.netBb < 0 ? 'is-neg' : ''}`}>
                  {fmtSignedTenth(r.netBb)}
                </span>
                <span role="cell" className="lc-col-num lc-num tabular-nums">
                  {fmtInt(r.rp)}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
