import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import type { PublicTableState } from '../../../shared/types/protocol';
import { fmtAmount } from '../../../shared/utils/format';
import { STICKER_HIT_PX, STICKER_RING_GAP_PX } from '../../utils/stickerMenu';
import { placeOf } from '../../utils/ranking';
import PlayerName from '../social/PlayerName';
import { useTablePlayers } from '../social/playerContext';
import { AmountText } from '../table/BetTag';
import Icon from '../ui/Icon';
import { DUR, EASE } from '../ui/motion';

interface Props {
  state: PublicTableState;
  mySeatIndex: number | null;
  showBB: boolean;
}

/** Resting distance to the left and bottom edge (--hud-edge-x, --hud-edge-bottom). */
const EDGE_LEFT = 22;
const EDGE_BOTTOM = 20;
const ROW_GLIDE = { duration: DUR.move, ease: EASE.glide } as const;
/** Narrow or flat viewports start with the one-line preview (a click opens the list). */
const COMPACT_QUERY = '(max-width: 960px), (max-height: 680px)';

function useMedia(query: string): boolean {
  const [match, setMatch] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatch(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return match;
}

/** Measures of .kyoto-leaderboard in hud.css. */
const WIDTH = 240;
const HEAD = 40;
const ROW = 24;
const PAD_BOTTOM = 4;
/** Air kept around every stool (names and rims stay readable). */
const SEAT_MARGIN = 8;
/** The hand strength left of the own stool ("Straight Flush König hoch"): how wide it gets, and half its height with air. */
const HAND_LINE = { width: 220, half: 18 };
/** Up to MAX_ROWS players all stand in the open list. More of them scroll, in a window of MIN_ROWS to MAX_ROWS whole rows. */
const MAX_ROWS = 6;
const MIN_ROWS = 5;
const expandedHeight = (rows: number) => HEAD + rows * ROW + PAD_BOTTOM;

/** True when the box reaches onto the table: its rail is a pill, two half circles joined by straight sides. */
function touchesTable(box: { left: number; right: number; top: number; bottom: number }): boolean {
  const t = document.querySelector('.kyoto-stage .kyoto-table-img')?.getBoundingClientRect();
  if (!t?.width) return false;
  const r = t.height / 2;
  const y = t.top + r;
  const dx = Math.max(0, t.left + r - box.right, box.left - (t.right - r));
  const dy = Math.max(0, box.top - y, y - box.bottom);
  return Math.hypot(dx, dy) < r;
}

/**
 * How many rows show bottom left without lying over the table, a stool or the own hand strength (live elements, the hero
 * with its sticker orbit). 0 means the board rests as the one-line preview in the same spot.
 */
function useRowsThatFit(players: number): number {
  const [fits, setFits] = useState(Math.min(players, MAX_ROWS));
  useLayoutEffect(() => {
    const check = () => {
      const h = window.innerHeight;
      const stage = document.querySelector('.kyoto-stage');
      const zoom = (stage && Number(getComputedStyle(stage).getPropertyValue('--hud-zoom'))) || 1;
      const bottom = h - EDGE_BOTTOM * zoom;
      const boxOf = (rows: number) => ({ left: EDGE_LEFT * zoom, right: (EDGE_LEFT + WIDTH) * zoom, top: bottom - expandedHeight(rows) * zoom, bottom });
      // Stools are round: test the box against each stool circle (+8px air), not its square bounding box.
      const seats = [...document.querySelectorAll('.kyoto-stage .kyoto-seat, .kyoto-stage .kyoto-empty')]
        .map((el) => {
          const r = el.getBoundingClientRect();
          // Hero: seat circle + the sticker menu's reach (ring outside the circle, see utils/stickerMenu.ts).
          const orbit = el.classList.contains('is-hero') ? r.width / 2 + STICKER_RING_GAP_PX + STICKER_HIT_PX : 0;
          return { r, radius: Math.max(r.width / 2, orbit), own: orbit > 0 };
        })
        .filter(({ r }) => r.width > 0)
        .map(({ r, radius, own }) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2, r: radius + SEAT_MARGIN, line: own ? r.left - HAND_LINE.width * zoom : null }));
      const isFree = (box: ReturnType<typeof boxOf>) =>
        !touchesTable(box) &&
        !seats.some((st) => {
          if (st.line !== null && box.right > st.line && box.top < st.y + HAND_LINE.half * zoom) return true;
          const dx = st.x - Math.max(box.left, Math.min(st.x, box.right));
          const dy = st.y - Math.max(box.top, Math.min(st.y, box.bottom));
          return dx * dx + dy * dy < st.r * st.r;
        });
      let rows = Math.min(players, MAX_ROWS);
      const fewest = players > MAX_ROWS ? MIN_ROWS : rows;
      while (rows > 0 && !isFree(boxOf(rows))) rows = rows > fewest ? rows - 1 : 0;
      setFits(rows);
    };
    check();
    const t = window.setTimeout(check, 420); // seats settle after their entry motion
    window.addEventListener('resize', check);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('resize', check);
    };
  }, [players]);
  return fits;
}

/** Which edges the list goes on behind, and whether the own row, which always stays in sight, rests at that edge. */
interface Edges { up: boolean; down: boolean; own: 'up' | 'down' | null }

/** The row at an edge fades only where the list goes on behind it; the own row at the edge stays whole, the one next to it fades. */
function useScrollEdges(open: boolean, rowCount: number, ownRow: number) {
  const ref = useRef<HTMLOListElement | null>(null);
  const [edges, setEdges] = useState<Edges>({ up: false, down: false, own: null });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!open || !el) return;
    const read = () => {
      const up = el.scrollTop > 2;
      const end = el.scrollTop + el.clientHeight;
      const down = end < el.scrollHeight - 2;
      const mine = el.querySelector<HTMLElement>('.is-hero');
      const top = mine ? mine.offsetTop - el.offsetTop : 0;
      const own = !mine ? null : up && top < el.scrollTop + ROW / 2 ? 'up' : down && top > end - ROW * 1.25 ? 'down' : null;
      setEdges((cur) => (cur.up === up && cur.down === down && cur.own === own ? cur : { up, down, own }));
    };
    read();
    el.addEventListener('scroll', read, { passive: true });
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', read);
      ro.disconnect();
    };
  }, [open, rowCount, ownRow]);
  return { ref, edges };
}

/**
 * Bottom left: who has how much, the most first (ties by seat order), in chips or big blinds. Rows glide to their new
 * place after a pot. Where the list has no room, and on a press, it is one line with the leader.
 */
export default function ChipLeaderboard({ state, mySeatIndex, showBB }: Props) {
  const reduce = useReducedMotion();
  const players = useTablePlayers();
  const compact = useMedia(COMPACT_QUERY);
  const rowCount = state.seats.filter((x) => x && x.playerId).length;
  const fits = useRowsThatFit(rowCount);
  // Manual choice wins; without one the board shows the full list where it fits and the preview otherwise.
  const [pinned, setPinned] = useState<'open' | 'closed' | null>(null);
  const open = pinned ? pinned === 'open' : !compact && fits > 0;

  const rows = useMemo(
    () =>
      state.seats
        .filter((s): s is NonNullable<typeof s> => !!s && !!s.playerId)
        .sort((a, b) => b.stack - a.stack || a.seatIndex - b.seatIndex),
    [state.seats],
  );
  const { ref: listRef, edges } = useScrollEdges(open, rowCount, rows.findIndex((s) => s.seatIndex === mySeatIndex));
  if (rows.length === 0) return null;

  const bb = state.config.bigBlind;
  const fmt = (v: number) => fmtAmount(v, bb, showBB);
  const leader = rows[0];

  return (
    <section
      className={`kyoto-leaderboard ${open ? 'is-open' : 'is-collapsed'}`}
      aria-label="Stand am Tisch"
      data-qa="leaderboard"
    >
      <button
        type="button"
        className="kyoto-leaderboard-head"
        aria-expanded={open}
        onClick={() => setPinned(open ? 'closed' : 'open')}
      >
        <span className="kyoto-leaderboard-title">Stand am Tisch</span>
        {!open && (
          <span className="kyoto-leaderboard-preview">
            <span className="kyoto-leaderboard-preview-name">{leader.name}</span>
            <span className="kyoto-leaderboard-amount num">
              <AmountText text={fmt(leader.stack)} />
            </span>
          </span>
        )}
        <Icon name={open ? 'chevron-down' : 'chevron-up'} size={16} />
      </button>
      {open && (
        <ol
          ref={listRef}
          // More rows than fit: the list scrolls with the arrow keys too.
          tabIndex={edges.up || edges.down ? 0 : undefined}
          className={`kyoto-leaderboard-list kyoto-scroll${edges.up ? ' fade-up' : ''}${edges.down ? ' fade-down' : ''}${edges.own ? ` own-${edges.own}` : ''}`}
          style={{ maxHeight: (fits || MAX_ROWS) * ROW }}
        >
          {rows.map((s, i) => (
            <motion.li
              key={s.playerId}
              layout={reduce ? false : 'position'}
              transition={ROW_GLIDE}
              className={`kyoto-leaderboard-row ${s.seatIndex === mySeatIndex ? 'is-hero on-ivory' : ''}`}
            >
              <span className="kyoto-leaderboard-rank">{placeOf(rows, i)}</span>
              <PlayerName name={s.name} className="kyoto-leaderboard-name" onOpen={players ? (from) => players.open(s, from) : undefined} />
              <span className={`kyoto-leaderboard-amount num ${s.stack <= 0 ? 'is-zero' : ''}`}>
                <AmountText text={fmt(s.stack)} />
              </span>
            </motion.li>
          ))}
        </ol>
      )}
    </section>
  );
}
