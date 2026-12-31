import { useEffect, useLayoutEffect, useMemo, useRef, type CSSProperties, type RefObject } from 'react';
import { soundEngine } from '../../audio/soundEngine';
import { STOOL_SRC, cardBackSrc } from '../../../shared/config/assets';
import { DUR, EASE_GLIDE } from '../../config/motion';
import { prefersReducedMotion } from '../../hooks/useReducedMotion';
import { useTableArt } from '../../hooks/useTableArt';
import CardFace from '../common/CardFace';
import ChipStack from '../table/ChipStack';
import { chipSignature, stoolSlots, type StageScene } from './stageScene';

interface Props {
  scene: StageScene;
  /** Height of the bottom dock in px: the table centres itself in the room that is left above it. */
  dockHeight: number;
  /** Height of the top line (60 on desktop, two rows on a phone). */
  topHeight: number;
  /** Phones get no mouse parallax. */
  parallax: boolean;
  /** No room between top line and menu: the table steps out (the floor and the light stay). */
  cramped?: boolean;
}

const MAX_SHIFT_PX = 4;
const TICK_GAP_MS = 55;
/** Every stool the table can show; a scene lights up as many as it seats. */
const MAX_STOOLS = 9;
const GLIDE_ID = 'lc-table-glide';

type VarStyle = CSSProperties & Record<`--${string}`, string | number>;

/**
 * The table is placed by layout (`top`, `width`), which jumps. One transform carries it from where it is seen at that
 * moment to its new place, so a new menu height can interrupt a movement that is still running. Nothing moves before
 * the lobby has been painted once, nor when the window changes (turning the phone).
 */
function useGlidingTable(table: RefObject<HTMLDivElement | null>) {
  const last = useRef<{ x: number; y: number; w: number; view: string } | null>(null);
  const painted = useRef(false);

  useEffect(() => {
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        painted.current = true;
      });
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useLayoutEffect(() => {
    const el = table.current;
    if (!el) return;
    // The layout place of the centre (`translate: -50% -50%`), free of any transform.
    const next = { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, view: `${window.innerWidth}x${window.innerHeight}` };
    const was = last.current;
    last.current = next;
    if (!was || (was.x === next.x && was.y === next.y && was.w === next.w)) return;
    const running = el.getAnimations().find((a) => a.id === GLIDE_ID);
    const offset = running ? new DOMMatrix(getComputedStyle(el).transform) : new DOMMatrix();
    running?.cancel();
    if (!painted.current || was.view !== next.view || !was.w || !next.w || prefersReducedMotion()) return;
    const from = `translate(${was.x + offset.m41 - next.x}px, ${was.y + offset.m42 - next.y}px) scale(${(was.w * offset.m11) / next.w})`;
    el.animate([{ transform: from }, { transform: 'translate(0px, 0px) scale(1)' }], {
      id: GLIDE_ID,
      duration: DUR.sheet * 1000,
      easing: `cubic-bezier(${EASE_GLIDE.join(', ')})`,
    });
  });
}

/**
 * The whole lobby is this room: basalt floor, the real hinoki table, stools, two washi cards and a clay chip pile in
 * front of the player's place. It is not decoration. The blinds on the felt, the cards and the chips follow the selection in
 * the dock below (tier, buy-in, blinds), and the room steps back when Rangliste or Shop are in front.
 */
export default function LobbyStageCanvas({ scene, dockHeight, topHeight, parallax, cramped = false }: Props) {
  const table = useTableArt(scene.tableSkin);
  const planeRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLDivElement>(null);
  useGlidingTable(tableRef);

  // Mouse parallax: the table plane drifts at most 4px against the floor. Written straight to the node (no re-render).
  useEffect(() => {
    const plane = planeRef.current;
    if (!plane || !parallax || prefersReducedMotion()) return;
    let frame = 0;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const nx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      const ny = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        plane.style.setProperty('--px', `${(-nx * MAX_SHIFT_PX).toFixed(2)}px`);
        plane.style.setProperty('--py', `${(-ny * MAX_SHIFT_PX).toFixed(2)}px`);
      });
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', onMove);
      plane.style.removeProperty('--px');
      plane.style.removeProperty('--py');
    };
  }, [parallax]);

  // A quiet chip tick whenever chips land on or leave the pile (the sound engine honours the global mute).
  const signature = chipSignature(scene.chips);
  const lastSignature = useRef(signature);
  const lastTick = useRef(0);
  useEffect(() => {
    if (lastSignature.current === signature) return;
    lastSignature.current = signature;
    if (scene.focus !== 'table') return;
    const now = performance.now();
    if (now - lastTick.current < TICK_GAP_MS) return;
    lastTick.current = now;
    soundEngine.play('chipTick');
  }, [signature, scene.focus]);

  const slots = useMemo(() => stoolSlots(scene.seats), [scene.seats]);
  const rootStyle: VarStyle = {
    '--dock-h': `${Math.max(0, Math.round(dockHeight))}px`,
    '--top-h': `${Math.max(0, Math.round(topHeight))}px`,
    '--tint': scene.tint ?? '#D9CDB8',
  };
  const [small, big] = scene.blinds.split(' / ');
  const chipsStyle: VarStyle = { '--reach': Math.max(0, ...scene.chips.map((column) => column.offsetX)) };

  return (
    <div
      className={`lc-stage is-${scene.mode} is-${scene.focus}${scene.cards === 'hidden' ? ' is-locked' : ''}${cramped ? ' is-cramped' : ''}`}
      style={rootStyle}
      data-qa="lobby-stage"
      data-stage-mode={scene.mode}
      data-stage-blinds={scene.blinds}
      data-stage-cards={scene.cards}
      data-stage-chips={signature}
      aria-hidden
    >
      <div className="lc-room">
        <div className="lc-floor" />
        <div className="lc-shade" />
        <div className="lc-melt" />
        <div className="lc-hush" />
        <div className="lc-plane" ref={planeRef}>
          <div className="lc-table" ref={tableRef}>
            <span className="lc-light" />
            <span className="lc-table-ground" />
            <img className="lc-table-img" src={table.art.full} onError={table.onError} alt="" draggable={false} />

            {Array.from({ length: MAX_STOOLS }, (_, i) => {
              const slot = slots[i];
              const style: VarStyle = { '--x': slot?.x ?? 50, '--y': slot?.y ?? 50 };
              return <img key={i} className={`lc-stool${slot ? '' : ' is-away'}`} src={STOOL_SRC} alt="" draggable={false} style={style} />;
            })}

            <div className="lc-felt">
              <span className="lc-felt-word">Blinds</span>
              <span className="lc-felt-blinds tabular-nums" key={scene.blinds}>
                {small}
                <span className="lc-felt-slash">/</span>
                {big}
              </span>
              <div className="lc-felt-hand">
                <div className="lc-felt-cards">
                  {(['AS', 'KD'] as const).map((card, i) => (
                    <span className={`lc-card lc-card--${i === 0 ? 'a' : 'b'}`} key={card}>
                      <span className="lc-card-flip">
                        <CardFace code={card} className="lc-card-face" alt="" />
                        <img className="lc-card-back" src={cardBackSrc(scene.mode === 'competitive')} alt="" draggable={false} />
                      </span>
                    </span>
                  ))}
                </div>
                <div className="lc-felt-chips" style={chipsStyle}>
                  <ChipStack variant="playerStack" columns={scene.chips} />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
