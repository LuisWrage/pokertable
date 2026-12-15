import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import type { PublicTableState } from '../../types/protocol';
import { fmtAmount } from '../common/format';
import { AmountText } from '../table/BetTag';

interface Props {
  state: PublicTableState;
  mySeatIndex: number | null;
  showBB: boolean;
  /** Hero is on the clock and the action dock is up: the board glides above the dock. */
  heroTurn: boolean;
}

/** Air between the dock and the board, and the board's resting distance to the bottom edge (px). */
const DOCK_GAP = 10;
const EDGE_BOTTOM = 20;
const ROW_GLIDE = { duration: 0.28, ease: [0.22, 1, 0.36, 1] } as const;
const COMPACT_QUERY = '(max-height: 760px), (max-width: 960px)';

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

interface Dock {
  /** Bottom edge for the board: 20px at rest, 10px above the action dock while the hero acts. */
  lift: number;
  /** Width of the visible action dock (0 when none). */
  width: number;
}

/** Follows the action dock while the hero is on the clock (ResizeObserver, independent of its entry slide). */
function useDock(heroTurn: boolean): Dock {
  const [dock, setDock] = useState<Dock>({ lift: EDGE_BOTTOM, width: 0 });
  useLayoutEffect(() => {
    if (!heroTurn) {
      setDock({ lift: EDGE_BOTTOM, width: 0 });
      return;
    }
    let ro: ResizeObserver | null = null;
    let raf = 0;
    const measure = (el: HTMLElement) => {
      // CSS bottom + layout height: transforms (the dock's entry slide) do not count.
      const base = parseFloat(getComputedStyle(el).bottom) || EDGE_BOTTOM;
      setDock({ lift: Math.max(EDGE_BOTTOM, Math.round(base + el.offsetHeight + DOCK_GAP)), width: el.offsetWidth });
    };
    const find = () => document.querySelector<HTMLElement>('.kyoto-action-dock');
    const attach = () => {
      const el = find();
      if (!el) {
        raf = window.requestAnimationFrame(attach);
        return;
      }
      measure(el);
      ro = new ResizeObserver(() => measure(el));
      ro.observe(el);
    };
    attach();
    const onResize = () => {
      const el = find();
      if (el) measure(el);
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, [heroTurn]);
  return dock;
}

const WIDTH = 216;
const COLLAPSED_H = 36;
const COLLAPSED_W = 188;
/** Title-only pill ("Ranking" + chevron) for tight phone / 1280 layouts left of the dock. */
const MINI_W = 112;
/** Air kept around every stool (names and rims stay readable). */
const SEAT_MARGIN = 8;
/** Expanded board height for n rows: padding 20 + head 22 + gap 6 + rows (max 146 scroll height) + 2 border. */
const expandedHeight = (rows: number) => 20 + 22 + 6 + Math.min(146, rows * 26) + 2;

interface Spot {
  collapsed: boolean;
  /** Title-only pill. */
  mini?: boolean;
  bottom: number;
  right: number;
}

/**
 * Collision-free spot: the first candidate whose box does not lie over a stool (live seat elements).
 * Resting: full list, else one line. Hero's turn: full list above the dock, else one line above the dock,
 * else one line left of the dock on the bottom edge.
 */
function useSpot(heroTurn: boolean, dock: Dock, rows: number): Spot {
  const [spot, setSpot] = useState<Spot>({ collapsed: false, bottom: EDGE_BOTTOM, right: 22 });
  useLayoutEffect(() => {
    const check = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const edge = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hud-edge-x')) || 22;
      const candidates: Spot[] = heroTurn
        ? [
            { collapsed: false, bottom: dock.lift, right: edge },
            { collapsed: true, bottom: dock.lift, right: edge },
            { collapsed: true, bottom: EDGE_BOTTOM, right: edge + dock.width + DOCK_GAP },
            { collapsed: true, mini: true, bottom: EDGE_BOTTOM, right: edge + dock.width + DOCK_GAP },
          ]
        : [
            { collapsed: false, bottom: EDGE_BOTTOM, right: edge },
            { collapsed: true, bottom: EDGE_BOTTOM, right: edge },
          ];
      // Stools are round: test the box against each stool circle (+8px air), not its square bounding box.
      // The hero's stool counts with its full sticker orbit, so the ring never opens under the board.
      const seats = [...document.querySelectorAll('.kyoto-stage .kyoto-seat, .kyoto-stage .kyoto-empty')]
        .map((el) => {
          const r = el.getBoundingClientRect();
          const hit = el.classList.contains('is-hero') ? el.parentElement?.querySelector('.kyoto-orbit-hit') : null;
          const orbit = hit ? hit.getBoundingClientRect().width / 2 - 20 : 0;
          return { r, radius: Math.max(r.width / 2, orbit) };
        })
        .filter(({ r }) => r.width > 0)
        .map(({ r, radius }) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2, r: radius + SEAT_MARGIN }));
      const free = (c: Spot) => {
        const box = {
          left: w - c.right - (c.mini ? MINI_W : c.collapsed ? COLLAPSED_W : WIDTH),
          right: w - c.right,
          top: h - c.bottom - (c.collapsed ? COLLAPSED_H : expandedHeight(rows)),
          bottom: h - c.bottom,
        };
        return !seats.some((s) => {
          const dx = s.x - Math.max(box.left, Math.min(s.x, box.right));
          const dy = s.y - Math.max(box.top, Math.min(s.y, box.bottom));
          return dx * dx + dy * dy < s.r * s.r;
        });
      };
      const pick = candidates.find(free) ?? candidates[candidates.length - 1]!;
      setSpot((cur) =>
        cur.collapsed === pick.collapsed && !!cur.mini === !!pick.mini && cur.bottom === pick.bottom && cur.right === pick.right ? cur : pick,
      );
    };
    check();
    const t = window.setTimeout(check, 420); // seats settle after their entry motion
    window.addEventListener('resize', check);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('resize', check);
    };
  }, [heroTurn, dock.lift, dock.width, rows]);
  return spot;
}

/**
 * Live chip ranking, bottom right: every seated player by stack (ties by seat order), amounts follow the
 * Chips / BB toggle, rows glide to their new rank after a pot. Collapsible to a one-line preview.
 */
export default function ChipLeaderboard({ state, mySeatIndex, showBB, heroTurn }: Props) {
  const reduce = useReducedMotion();
  const compact = useMedia(COMPACT_QUERY);
  const dock = useDock(heroTurn);
  // Manual choice wins; without one the board folds itself away on compact screens while the hero acts.
  const [pinned, setPinned] = useState<'open' | 'closed' | null>(null);
  const prevTurn = useRef(heroTurn);
  useEffect(() => {
    if (heroTurn && !prevTurn.current && pinned === 'open') setPinned(null);
    prevTurn.current = heroTurn;
  }, [heroTurn, pinned]);
  const spot = useSpot(heroTurn, dock, state.seats.filter((x) => x && x.playerId).length);
  // Auto one-line view: compact screens while the hero acts, or whenever the full list would cover a stool.
  const autoCollapsed = (compact && heroTurn) || spot.collapsed;
  const open = pinned ? pinned === 'open' : !autoCollapsed;

  // Publish the board's height so the idle pre-action toggles can stack above it on phones (--kyoto-lb-h).
  const boxRef = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const root = document.documentElement;
    const put = () => root.style.setProperty('--kyoto-lb-h', `${el.offsetHeight}px`);
    put();
    const ro = new ResizeObserver(put);
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty('--kyoto-lb-h');
    };
  });

  const rows = useMemo(
    () =>
      state.seats
        .filter((s): s is NonNullable<typeof s> => !!s && !!s.playerId)
        .sort((a, b) => b.stack - a.stack || a.seatIndex - b.seatIndex),
    [state.seats],
  );
  if (rows.length === 0) return null;

  const bb = state.config.bigBlind;
  const fmt = (v: number) => fmtAmount(v, bb, showBB);
  const leader = rows[0]!;

  return (
    <section
      ref={boxRef}
      className={`kyoto-leaderboard ${open ? 'is-open' : 'is-collapsed'} ${!open && spot.mini ? 'is-mini' : ''} ${heroTurn ? 'is-lifted' : ''}`}
      style={{ bottom: `${spot.bottom}px`, right: `${spot.right}px` }}
      aria-label="Ranking nach Chips"
      data-qa="leaderboard"
    >
      <button
        type="button"
        className="kyoto-leaderboard-head"
        aria-expanded={open}
        onClick={() => setPinned(open ? 'closed' : 'open')}
      >
        <span className="kyoto-leaderboard-title">Ranking</span>
        {!open && !spot.mini && (
          <span className="kyoto-leaderboard-preview">
            <span className="kyoto-leaderboard-sep" aria-hidden="true">·</span>
            <span className="kyoto-leaderboard-rank tabular-nums is-first">1.</span>
            <span className="kyoto-leaderboard-preview-name">{leader.name}</span>
            <span className="kyoto-leaderboard-amount tabular-nums">
              <AmountText text={fmt(leader.stack)} />
            </span>
          </span>
        )}
        <span className="kyoto-ui-icon kyoto-ui-icon--chevron-down kyoto-leaderboard-chevron" aria-hidden="true" />
      </button>
      {open && (
        <ol className="kyoto-leaderboard-list kyoto-scroll">
          {rows.map((s, i) => (
            <motion.li
              key={s.playerId}
              layout={reduce ? false : 'position'}
              transition={ROW_GLIDE}
              className={`kyoto-leaderboard-row ${s.seatIndex === mySeatIndex ? 'is-hero' : ''}`}
            >
              <span className={`kyoto-leaderboard-rank tabular-nums ${i === 0 ? 'is-first' : ''}`}>{i + 1}</span>
              <span className="kyoto-leaderboard-name">
                {s.name}
                {s.isBot && <span className="kyoto-bot-tag">Bot</span>}
              </span>
              <span className={`kyoto-leaderboard-amount tabular-nums ${s.stack <= 0 ? 'is-zero' : ''}`}>
                <AmountText text={fmt(s.stack)} />
              </span>
            </motion.li>
          ))}
        </ol>
      )}
    </section>
  );
}
