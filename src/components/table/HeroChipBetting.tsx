import {
  useCallback,
  useEffect, useEffectEvent,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { animate, motion, useMotionValue, useTransform } from 'framer-motion';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import type { PublicSeatState } from '../../../shared/types/protocol';
import { COMMIT_GLIDE_MS, useBetDraft, type BetDraftApi, type PendingCommit, type StagePt } from '../../hooks/useBetDraft';
import { betResolutionText } from '../../utils/betRounding';
import type { ChipSkinId } from '../../../shared/cosmetics/loadout';
import { pointInBetZone } from '../../utils/betZone';
import { feel } from '../../utils/feel';
import { addChips, betSeed, pileColumns, type ChipColumn, type ChipCount, type ChipDenomination } from '../../utils/chipBreakdown';
import { actionCase, fmtInt } from '../../../shared/utils/format';
import { EASE_GLIDE, betPileMax } from './ChipFlightLayer';
import GlidingChips from './GlidingChips';
import ChipStack, { ChipDisc, PileChipSkin } from './ChipStack';
import { BET_LINE, DROP_PLAQUE, HERO_STAGE_PILE, STAGE_H_CQW, type Pt, type SlotLayout } from './layout';

interface Props {
  seat: PublicSeatState;
  slot: SlotLayout;
  /** Stack to show (a won pot joins it when it lands). */
  stack: number;
  /** The own stack as a row of grab handles, for the chips that are still in it. */
  rowOf: (available: number) => ChipColumn[];
  /** Distance (px) between the columns: also the width of one grab handle. */
  columnPitch: number;
  /** Chips of the own street bet that already lie on the bet spot. */
  betChips: ChipCount;
  stageRef: RefObject<HTMLDivElement | null>;
  /** "− Betrag +" bar (HUD), placed directly above the staged pile. */
  stagingBar?: ReactNode;
}

/** Below this travel (px) a press is a click; from here on it is a drag. */
const DRAG_THRESHOLD_PX = 6;
/** On touch the floating chips ride above the finger so they stay visible. */
const TOUCH_LIFT_PX = 26;

type DragSource = { kind: 'column'; denom: ChipDenomination } | { kind: 'pile' };

interface Press {
  pointerId: number;
  source: DragSource;
  startX: number;
  startY: number;
  /** Stage-px centre of the pressed element (where the chips return to). */
  origin: { x: number; y: number };
  lift: number;
}

interface Drag {
  source: DragSource;
  amount: number;
  columns: ChipColumn[];
  /** Carries the whole staged pile (vs. one chip lifted off a column). */
  bundle: boolean;
  phase: 'drag' | 'return';
  over: boolean;
  /** Returning chips land on the staged pile (below-minimum drop). */
  toPile: boolean;
}

const pct = (n: number) => `${n}%`;
const at = (p: Pt): CSSProperties => ({ left: pct(p.x), top: pct(p.y) });
type VarStyle = CSSProperties & Record<`--${string}`, string | number>;

/** The staged pile and everything lifted from it: as high as the open felt allows. */
const STAGED_MAX = { columns: 2, perColumn: 6 };

type Glide = PendingCommit & { columns: ChipColumn[]; end: ChipColumn[] };

/**
 * Hero-only chip betting on the felt:
 * - the hero's own stack as one column per chip value; on the hero's turn a column is a grab handle
 *   (click = stage 1 chip, drag = carry 1 chip, or the whole staged pile once something is staged),
 * - the staged pile (draftBetAmount) with the "− Betrag +" bar above it, draggable as a bundle,
 * - the magnetic drop zone on the inner betting line (+ centre plaque with the exact action),
 * - the commit glide from the drop point / pile onto the hero's betting spot.
 * Not the hero's turn: everything is inert, exactly like any other stack.
 */
// ---- geometry: a point of the window on the stage, a stage anchor in px, a point over the bet zone ----
const stagePoint = (stage: HTMLElement | null, clientX: number, clientY: number) => {
  const r = stage?.getBoundingClientRect();
  if (!r) return { px: { x: 0, y: 0 }, pct: { x: 0, y: 0 } };
  const x = clientX - r.left;
  const y = clientY - r.top;
  return { px: { x, y }, pct: { x: (x / r.width) * 100, y: (y / r.height) * 100 } };
};
const anchorPx = (stage: HTMLElement | null, p: Pt) => {
  const r = stage?.getBoundingClientRect();
  return r ? { x: (p.x / 100) * r.width, y: (p.y / 100) * r.height } : { x: 0, y: 0 };
};
/** `beyond`: px around the line that still count. */
const overZone = (zone: HTMLElement | null, clientX: number, clientY: number, beyond = 0) => {
  const r = zone?.getBoundingClientRect();
  return !!r && pointInBetZone({ left: r.left - beyond, top: r.top - beyond, width: r.width + 2 * beyond, height: r.height + 2 * beyond }, clientX, clientY);
};
/** What is felt lets go of the zone this far outside it: chips held on the line do not rattle. */
const FELT_BEYOND_PX = 12;

export default function HeroChipBetting({ seat, slot, stack, rowOf, columnPitch, betChips, stageRef, stagingBar }: Props) {
  const ctl = useBetDraft();
  const reduce = useReducedMotion();
  const live = !!ctl?.enabled;

  const ctlRef = useRef<BetDraftApi | null>(ctl);
  ctlRef.current = ctl;
  const pileOf = useCallback((chips: ChipCount) => pileColumns(chips, STAGED_MAX, betSeed(seat.seatIndex)), [seat.seatIndex]);
  const zoneRef = useRef<HTMLDivElement>(null);
  const pressRef = useRef<Press | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const zoneFelt = useRef(false);
  const [drag, setDragState] = useState<Drag | null>(null);
  const gx = useMotionValue(0);
  const gy = useMotionValue(0);
  const setDrag = useCallback((d: Drag | null) => {
    dragRef.current = d;
    setDragState(d);
  }, []);

  // ---- commit glides (survive the server echo until they have landed) ----
  const [glides, setGlides] = useState<Glide[]>([]);
  const commitId = ctl?.commit?.id ?? 0;
  const addGlide = useEffectEvent(() => {
    const c = ctl?.commit;
    if (!c || glides.some((g) => g.id === c.id)) return;
    const spot = (chips: ChipCount) => pileColumns(chips, betPileMax(slot), betSeed(seat.seatIndex));
    setGlides((list) => [...list, { ...c, columns: spot(c.chips), end: spot(addChips(betChips, c.chips)) }]);
  });
  useEffect(() => addGlide(), [commitId]);
  const dropGlide = useCallback((id: number) => setGlides((list) => list.filter((g) => g.id !== id)), []);

  // ---- drag lifecycle ----
  const finishReturn = useCallback(
    (to: { x: number; y: number }) => {
      const d = dragRef.current;
      if (!d) return;
      if (reduce) {
        setDrag(null);
        return;
      }
      setDrag({ ...d, phase: 'return', over: false });
      const opts = { duration: COMMIT_GLIDE_MS / 1000, ease: EASE_GLIDE };
      animate(gx, to.x, opts);
      animate(gy, to.y, { ...opts, onComplete: () => setDrag(null) });
    },
    [gx, gy, reduce, setDrag],
  );

  const detach = useRef<() => void>(() => {});

  const onMove = useCallback(
    (e: PointerEvent) => {
      const press = pressRef.current;
      const c = ctlRef.current;
      if (!press || e.pointerId !== press.pointerId || !c) return;
      const lift = press.lift;
      const pt = stagePoint(stageRef.current, e.clientX, e.clientY - lift);
      let d = dragRef.current;
      if (!d) {
        if (Math.hypot(e.clientX - press.startX, e.clientY - press.startY) < DRAG_THRESHOLD_PX) return;
        const bundle = c.draft > 0;
        const amount = bundle ? c.draft : press.source.kind === 'column' ? press.source.denom : 0;
        if (amount <= 0) return;
        d = {
          source: press.source,
          amount,
          columns: pileOf(bundle || press.source.kind !== 'column' ? c.draftChips : { [press.source.denom]: 1 }),
          bundle,
          phase: 'drag',
          over: false,
          toPile: false,
        };
        document.body.classList.add('is-chip-dragging');
        feel('step');
        zoneFelt.current = false;
        setDrag(d);
      }
      if (d.phase !== 'drag') return;
      gx.set(pt.px.x);
      gy.set(pt.px.y);
      const over = overZone(zoneRef.current, e.clientX, e.clientY - lift);
      if (over !== d.over) setDrag({ ...d, over });
      const holds = overZone(zoneRef.current, e.clientX, e.clientY - lift, zoneFelt.current ? FELT_BEYOND_PX : 0);
      if (holds !== zoneFelt.current) feel(holds ? 'armed' : 'step');
      zoneFelt.current = holds;
    },
    [gx, gy, setDrag, pileOf, stageRef],
  );

  const onUp = useCallback(
    (e: PointerEvent) => {
      const press = pressRef.current;
      const c = ctlRef.current;
      if (!press || e.pointerId !== press.pointerId) return;
      pressRef.current = null;
      detach.current();
      document.body.classList.remove('is-chip-dragging');
      const d = dragRef.current;
      if (!c) {
        setDrag(null);
        return;
      }
      if (!d) {
        // Click (moved < 6px): stage one chip of this column.
        if (e.type === 'pointerup' && press.source.kind === 'column' && c.enabled) c.addChip(press.source.denom);
        return;
      }
      if (d.phase !== 'drag') return;
      const lift = press.lift;
      if (e.type === 'pointerup' && c.enabled && overZone(zoneRef.current, e.clientX, e.clientY - lift)) {
        const pt = stagePoint(stageRef.current, e.clientX, e.clientY - lift);
        const res = c.commitAmount(d.amount, { from: pt.pct, chips: d.source.kind === 'column' && !d.bundle ? { [d.source.denom]: 1 } : undefined });
        if (res.status === 'valid') {
          // Sent: the commit glide takes over from the drop point.
          setDrag(null);
          return;
        }
        // Below the minimum: the chips stay staged, they settle on the staged pile.
        dragRef.current = { ...d, toPile: true };
        finishReturn(anchorPx(stageRef.current, HERO_STAGE_PILE));
        return;
      }
      finishReturn(press.origin);
    },
    [finishReturn, setDrag, stageRef],
  );

  const onKey = useCallback(
    (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !pressRef.current) return;
      const press = pressRef.current;
      pressRef.current = null;
      detach.current();
      document.body.classList.remove('is-chip-dragging');
      if (dragRef.current?.phase === 'drag') finishReturn(press.origin);
    },
    [finishReturn],
  );

  useEffect(
    () => () => {
      detach.current();
      document.body.classList.remove('is-chip-dragging');
    },
    [],
  );

  // The turn ended mid-drag (timer, server state): drop everything back without betting.
  useEffect(() => {
    if (live || !pressRef.current) return;
    const press = pressRef.current;
    pressRef.current = null;
    detach.current();
    document.body.classList.remove('is-chip-dragging');
    if (dragRef.current?.phase === 'drag') finishReturn(press.origin);
  }, [live, finishReturn]);

  // Layout change (rotation, resize across a breakpoint): an open chip drag ends without betting.
  const gestureEpoch = ctl?.gestureEpoch ?? 0;
  useEffect(() => {
    if (!pressRef.current) return;
    pressRef.current = null;
    detach.current();
    document.body.classList.remove('is-chip-dragging');
    setDrag(null);
  }, [gestureEpoch, setDrag]);

  const onPress = (e: ReactPointerEvent<HTMLElement>, source: DragSource) => {
    if (!live || pressRef.current || dragRef.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const r = e.currentTarget.getBoundingClientRect();
    const origin = stagePoint(stageRef.current, r.left + r.width / 2, r.top + r.height / 2).px;
    pressRef.current = {
      pointerId: e.pointerId,
      source,
      startX: e.clientX,
      startY: e.clientY,
      origin,
      lift: e.pointerType === 'touch' ? TOUCH_LIFT_PX : 0,
    };
    gx.set(origin.x);
    gy.set(origin.y);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('keydown', onKey);
    detach.current = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('keydown', onKey);
      detach.current = () => {};
    };
  };

  // ---- amounts on the felt ----
  const staged = live ? ctl?.draft ?? 0 : 0;
  const pending = ctl?.commit ? ctl.commit.amount : 0;
  const lifted = drag && !drag.bundle && drag.phase === 'drag' ? drag.amount : 0;
  const cols = rowOf(Math.max(0, stack - staged - pending - lifted));
  const pileHidden = !!drag && (drag.bundle || drag.toPile);
  const res = drag ? ctl?.resolve(drag.amount) ?? null : null;
  const tone = res && (res.actionType === 'raise' || res.actionType === 'allin') && res.status === 'valid' ? 'raise' : 'calm';
  const plaque = res && ctl ? actionCase(betResolutionText(res, ctl.fmt).plaque) : '';
  const zoneOver = !!drag && drag.phase === 'drag' && drag.over;

  return (
    <>
      {/* Magnetic drop zone: the inner betting line */}
      <div
        ref={zoneRef}
        className={`kyoto-bet-zone ${zoneOver ? 'is-over' : ''} is-${tone}`}
        style={{ left: pct(BET_LINE.left), top: pct(BET_LINE.top), width: pct(BET_LINE.width), height: pct(BET_LINE.height) }}
        data-qa="bet-zone"
        data-over={zoneOver ? 'true' : 'false'}
        aria-hidden
      >
        <svg viewBox="0 0 1393 393" preserveAspectRatio="none">
          <rect className="kyoto-bet-zone-calm" x="0" y="0" width="1393" height="393" rx="196.5" vectorEffect="non-scaling-stroke" />
          <rect className="kyoto-bet-zone-raise" x="0" y="0" width="1393" height="393" rx="196.5" vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
      <div className="pt-at kyoto-z-plaque" style={at(DROP_PLAQUE)}>
        <div className={`kyoto-drop-plaque tabular-nums is-${tone} ${zoneOver ? 'is-on' : ''}`} data-qa="drop-plaque" aria-hidden={!zoneOver}>
          {plaque}
        </div>
      </div>

      {/* Hero stack: one grab handle per chip value */}
      {cols.length > 0 && (
        <div className="pt-at kyoto-z-stack" style={at(slot.stackChips)}>
          <div
            className={`kyoto-chip-cluster is-stack is-hero ${live ? 'is-live' : ''}`}
            style={{ '--pitch': `${columnPitch}px` } as VarStyle}
            data-chips="playerStack"
            data-skin={seat.chips}
            role={live ? 'group' : undefined}
            aria-label={live ? 'Deine Chips: klicken zum Setzen, ziehen zum Werfen' : undefined}
            aria-hidden={live ? undefined : true}
          >
            <PileChipSkin.Provider value={seat.chips}>
              {cols.map((col) => (
                <button
                  key={col.denomination}
                  type="button"
                  className="kyoto-hero-col"
                  style={{ '--ox': col.offsetX } as VarStyle}
                  data-qa="hero-chip-col"
                  data-denom={col.denomination}
                  disabled={!live}
                  tabIndex={live ? 0 : -1}
                  aria-label={`Chip ${fmtInt(col.denomination)} setzen`}
                  onPointerDown={(e) => onPress(e, { kind: 'column', denom: col.denomination })}
                  onClick={(e) => {
                    // Keyboard activation only (pointer clicks are handled on pointerup).
                    if (e.detail === 0 && live) ctl?.addChip(col.denomination);
                  }}
                >
                  <span className="kyoto-chip-col">
                    <span className="kyoto-chip-ground" />
                    {Array.from({ length: col.count }, (_, j) => (
                      <ChipDisc key={j} visual={col.visual} i={j} jitter={col.jitters[j] ?? 0} />
                    ))}
                  </span>
                  <span className="kyoto-hero-col-val" aria-hidden>
                    {col.visual.label}
                  </span>
                </button>
              ))}
            </PileChipSkin.Provider>
          </div>
        </div>
      )}

      {/* Staged pile + "− Betrag +" bar directly above it */}
      <div className="pt-at kyoto-z-staged" style={at(HERO_STAGE_PILE)}>
        {staged > 0 && (
          <button
            type="button"
            className={`kyoto-staged-pile ${pileHidden ? 'is-lifted' : ''}`}
            data-qa="staged-pile"
            aria-label={`Gesetzte Chips ${ctl?.fmt(staged) ?? staged}. Enter wirft sie in die Mitte`}
            onPointerDown={(e) => onPress(e, { kind: 'pile' })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && ctl) {
                e.preventDefault();
                e.stopPropagation();
                ctl.commitAmount(staged, { from: null });
              }
            }}
          >
            <ChipStack variant="streetBet" columns={pileOf(ctl?.draftChips ?? {})} skin={seat.chips} className="is-staged" />
          </button>
        )}
        {stagingBar && <div className="kyoto-slot-stage-bar">{stagingBar}</div>}
      </div>

      {/* Floating chips under the pointer */}
      {drag && (
        <motion.div className="kyoto-drag-ghost" style={{ x: gx, y: gy }} data-qa="drag-ghost" data-phase={drag.phase}>
          <div className={`kyoto-drag-lift ${reduce ? '' : 'is-lifted'} ${drag.phase === 'return' ? 'is-landing' : ''}`}>
            <ChipStack variant="streetBet" columns={drag.columns} skin={seat.chips} />
          </div>
        </motion.div>
      )}

      {/* Committed chips gliding onto the betting spot */}
      {glides.map((g) => (
        <CommitGlide
          key={g.id}
          from={g.from ?? HERO_STAGE_PILE}
          to={slot.betChips}
          columns={g.columns}
          skin={seat.chips}
          end={g.end}
          settled={ctl?.commit?.id !== g.id}
          onDone={() => dropGlide(g.id)}
        />
      ))}
    </>
  );
}

/** Short overlap after landing so the arriving chips and the real bet pile (the same chips) hand over invisibly. */
const LAND_LINGER_MS = 80;

function CommitGlide({ from, to, columns, skin, end, settled, onDone }: { from: StagePt; to: Pt; columns: ChipColumn[]; skin: ChipSkinId | undefined; end: ChipColumn[]; settled: boolean; onDone: () => void }) {
  const reduce = useReducedMotion();
  const p = useMotionValue(reduce ? 1 : 0);
  const [landed, setLanded] = useState(reduce);
  const dx = to.x - from.x;
  const dy = (to.y - from.y) * (STAGE_H_CQW / 100);
  const x = useTransform(p, (v) => `${dx * v}cqw`);
  const y = useTransform(p, (v) => `${dy * v}cqw`);

  const glide = useEffectEvent(() => {
    if (reduce) return undefined;
    const c = animate(p, 1, { duration: COMMIT_GLIDE_MS / 1000, ease: EASE_GLIDE, onComplete: () => setLanded(true) });
    return () => c.stop();
  });
  useEffect(() => glide(), []);

  useEffect(() => {
    if (!landed || !settled) return;
    const t = window.setTimeout(onDone, LAND_LINGER_MS);
    return () => window.clearTimeout(t);
  }, [landed, settled, onDone]);

  return (
    <motion.div className="kyoto-flight" data-qa="commit-glide" style={{ left: pct(from.x), top: pct(from.y), x, y }}>
      <GlidingChips variant="streetBet" columns={columns} skin={skin} p={p} end={end} />
    </motion.div>
  );
}
