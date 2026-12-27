import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FIELD_STEP_MS, seasonFieldAt } from '../../../shared/competitive/seasonField';
import { seasonAt } from '../../../shared/competitive/season';
import { buildSeasonLeaderboard, type LeaderboardRow } from '../../../shared/competitive/seasonLeaderboard';
import type { CompetitiveProfile } from '../../competitive/profileStore';
import { prefersReducedMotion } from '../../hooks/useReducedMotion';
import type { OpenPlayer } from '../../social/openPlayer';
import { rimOf } from '../../../shared/challenges/keepsakes';
import type { CardCode } from '../../../shared/types/protocol';
import { stoolSrc } from '../../../shared/cosmetics/loadout';
import { fmtInt, fmtSignedTenth } from '../../../shared/utils/format';
import { useSuitColors } from '../../cosmetics/suitColors';
import LeagueStanding from '../challenges/LeagueStanding';
import { cardSrc } from '../common/game';
import Qty from '../lobby/Qty';
import PlayerName from '../social/PlayerName';
import Avatar from '../ui/Avatar';
import Button from '../ui/Button';
import Icon from '../ui/Icon';
import Tag from '../ui/Tag';

/** Places gained or lost since yesterday. Nothing for a player who kept their place. */
function Move({ by }: { by: number | null }) {
  if (!by) return null;
  const n = Math.abs(by);
  const label = `${n} ${n === 1 ? 'Platz' : 'Plätze'} ${by > 0 ? 'gewonnen' : 'verloren'} seit gestern`;
  return (
    <span className={`lc-move num ${by > 0 ? 'is-up' : 'is-down'}`} title={label} aria-label={label}>
      <Icon name={by > 0 ? 'chevron-up' : 'chevron-down'} size={16} />
      {n}
    </span>
  );
}

/** The first three hold the highest cards. */
const TOP_CARDS: readonly CardCode[] = ['AS', 'KH', 'QC'];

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
 * Rangliste of the season: the own league and place, the first three with ace, king and queen, then everybody else line
 * by line. The own line is a stone of ivory: it stays at the edge of the list while its place is out of sight.
 */
export default function SeasonLeaderboard({ profile, name, onOpenPlayer, ownNumbers = false }: Props) {
  const colors = useSuitColors();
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
  const top = rows.slice(0, TOP_CARDS.length);
  const others = rows.slice(TOP_CARDS.length);
  const ownBelow = others.some((r) => r.isYou);

  // Open on the player's own row, not on the top of a table they may be far down in.
  const list = useRef<HTMLDivElement>(null);
  /** Marks the place of the own row: the row itself moves along with the edge of the list. */
  const ownPlace = useRef<HTMLSpanElement>(null);
  const [atTop, setAtTop] = useState(true);
  const [pinned, setPinned] = useState(false);
  // Scroll only the list itself (scrollIntoView would also move the fixed lobby behind it).
  const ownTop = useCallback(() => {
    const place = ownPlace.current;
    const box = list.current;
    if (!place || !box) return 0;
    const row = place.nextElementSibling!.getBoundingClientRect().height;
    // Whole rows only: the list never opens on half a player.
    const above = Math.round((place.offsetTop - box.offsetTop - (box.clientHeight - row) / 2) / row);
    return Math.max(0, above * row);
  }, []);
  const look = useCallback(() => {
    const box = list.current;
    if (!box) return;
    setAtTop(box.scrollTop < 24);
    const place = ownPlace.current;
    if (place) setPinned(place.offsetTop - box.offsetTop > box.scrollTop + box.clientHeight - place.nextElementSibling!.clientHeight);
  }, []);
  useEffect(() => {
    if (list.current) list.current.scrollTop = ownTop();
    look();
  }, [ownTop, look]);
  const jump = () => {
    list.current?.scrollTo({ top: atTop ? ownTop() : 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  };

  const person = (r: LeaderboardRow) => (
    <PlayerName
      name={r.name}
      className="lc-player-name"
      onOpen={
        onOpenPlayer && (!r.isYou || ownNumbers)
          ? (from) => onOpenPlayer({ id: r.playerId, who: r.isYou ? 'me' : { season: r.name }, name: r.name, anchor: from.getBoundingClientRect() })
          : undefined
      }
    />
  );
  const row = (r: LeaderboardRow) => (
    <div key={r.playerId} role="row" className={`lc-row${r.isYou ? ' is-you' : ''}`}>
      <span role="cell" className="lc-col-pos">
        <span className="lc-place num">{r.position}</span>
        <Move by={r.moved} />
      </span>
      <Avatar name={r.name} rim={stoolSrc(rimOf(r.rank.id))} />
      <span role="cell" className="lc-player">
        {person(r)}
        {/* Without a profile name the row is already called "Du": the marker would only repeat it. */}
        {r.isYou && r.name !== 'Du' && <Tag>Du</Tag>}
      </span>
      <span role="cell" className="lc-league">
        {r.rank.name}
      </span>
      <span role="cell" className="lc-col-num lc-col-hands num">
        {fmtInt(r.hands)}
      </span>
      <span role="cell" className={`lc-col-num lc-col-bb num${r.netBb > 0 ? ' is-pos' : r.netBb < 0 ? ' is-neg' : ''}`}>
        {fmtSignedTenth(r.netBb)}
      </span>
      <span role="cell" className="lc-col-num lc-col-rp num">
        {fmtInt(r.rp)}
      </span>
    </div>
  );

  return (
    <section className="lc-sheet lc-board" data-qa="season-leaderboard" aria-label="Rangliste">
      <div className="lc-board-side">
        <header className="lc-sheet-head lc-board-head">
          <h1 className="lc-sheet-title">Rangliste</h1>
          <p className="lc-sheet-sub">
            {seasonAt(step * FIELD_STEP_MS).label}
            {!own && ` · ${rows.length} Spieler, du noch ohne Platz`}
          </p>
          {ownBelow && (
            <Button kind="text" className="lc-board-jump" data-qa="board-jump" icon={atTop ? 'arrow-down' : 'arrow-up'} onClick={jump}>
              {atTop ? 'Zu meinem Platz' : 'Zur Spitze'}
            </Button>
          )}
        </header>
        <LeagueStanding rp={profile.rp} position={own?.position ?? null} beside={own && <Qty value={fmtInt(profile.rp)} unit="RP" />}>
          {own ? <Qty size="xl" value={`Platz ${fmtInt(own.position)}`} unit={`von ${fmtInt(rows.length)}`} /> : <Qty size="xl" value={fmtInt(profile.rp)} unit="RP" />}
        </LeagueStanding>
        <ol className="lc-podium" aria-label="Die ersten drei">
          {top.map((r, i) => (
            <li key={r.playerId} className={r.isYou ? 'is-own on-ivory' : undefined}>
              <span className="lc-podium-picture">
                <img src={cardSrc(TOP_CARDS[i], colors)} width={60} height={84} alt="" draggable={false} />
                <Avatar name={r.name} rim={stoolSrc(rimOf(r.rank.id))} size={72} />
              </span>
              <span className="lc-podium-place">
                Platz {r.position}
                <Move by={r.moved} />
              </span>
              {person(r)}
              <Qty value={fmtInt(r.rp)} unit="RP" />
            </li>
          ))}
        </ol>
      </div>

      <div className="lc-rows" role="table" aria-label="Saison-Rangliste">
        <div className="lc-row lc-row--head" role="row">
          <span role="columnheader">Platz</span>
          <span role="columnheader" className="lc-player">
            Spieler
          </span>
          <span role="columnheader" className="lc-league">
            Liga
          </span>
          <span role="columnheader" className="lc-col-num lc-col-hands">
            Hände
          </span>
          <span role="columnheader" className="lc-col-num lc-col-bb">
            Ergebnis BB
          </span>
          <span role="columnheader" className="lc-col-num lc-col-rp">
            RP
          </span>
        </div>
        <div className="lc-board-scroll" role="rowgroup" ref={list} onScroll={look}>
          {others.map((r) =>
            r.isYou ? (
              <Fragment key={r.playerId}>
                <span ref={ownPlace} aria-hidden="true" />
                <div role="presentation" className={`lc-own-line${pinned ? ' is-pinned' : ''}`}>
                  <div role="presentation" className="lc-own-stone on-ivory">
                    {row(r)}
                  </div>
                </div>
              </Fragment>
            ) : (
              row(r)
            ),
          )}
        </div>
      </div>
    </section>
  );
}
