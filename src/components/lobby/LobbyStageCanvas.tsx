import { useEffect, useMemo, useRef, type CSSProperties } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { soundEngine } from '../../audio/soundEngine';
import { useRasterAsset } from '../../hooks/useRasterAsset';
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

type VarStyle = CSSProperties & Record<`--${string}`, string | number>;

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * The whole lobby is this room: basalt floor, the real hinoki table, stools, two washi cards and a clay chip pile in
 * front of the player's place. It is not decoration. The felt signet, the cards and the chips follow the selection in
 * the dock below (tier, buy-in, blinds), and the room steps back when Rangliste or Shop are in front.
 */
export default function LobbyStageCanvas({ scene, dockHeight, topHeight, parallax, cramped = false }: Props) {
  const table = useRasterAsset('table');
  const stool = useRasterAsset('stool');
  const cardBack = useRasterAsset('cardBack');
  const planeRef = useRef<HTMLDivElement>(null);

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
  const signet = `${scene.signetName} · ${scene.signetBlinds}`;
  const rootStyle: VarStyle = {
    '--dock-h': `${Math.max(0, Math.round(dockHeight))}px`,
    '--top-h': `${Math.max(0, Math.round(topHeight))}px`,
    '--tint': scene.tint ?? '#D9CDB8',
  };

  return (
    <div
      className={`lc-stage is-${scene.mode} is-${scene.focus}${scene.cards === 'hidden' ? ' is-locked' : ''}${cramped ? ' is-cramped' : ''}`}
      style={rootStyle}
      data-qa="lobby-stage"
      data-stage-mode={scene.mode}
      data-stage-signet={signet}
      data-stage-cards={scene.cards}
      data-stage-chips={signature}
      aria-hidden
    >
      <div className="lc-room">
        <div className="lc-floor" />
        <div className="lc-plane" ref={planeRef}>
          <div className="lc-table">
            {table ? <img className="lc-table-img" src={table} alt="" draggable={false} /> : <div className="lc-table-img lc-table-fallback" />}

            {stool &&
              Array.from({ length: MAX_STOOLS }, (_, i) => {
                const slot = slots[i];
                const style: CSSProperties = slot ? { left: `${slot.x}%`, top: `${slot.y}%` } : { left: '50%', top: '50%' };
                return <img key={i} className={`lc-stool${slot ? '' : ' is-away'}`} src={stool} alt="" draggable={false} style={style} />;
              })}

            <div className="lc-signet">
              <AnimatePresence initial={false}>
                <motion.span
                  key={signet}
                  className="lc-signet-text"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.32, ease: 'easeOut' }}
                >
                  {scene.signetName}
                  <span className="lc-signet-dot"> · </span>
                  <span className="lc-num">{scene.signetBlinds}</span>
                </motion.span>
              </AnimatePresence>
            </div>

            <div className="lc-felt-cards">
              {(['AS', 'KD'] as const).map((card, i) => (
                <span className={`lc-card lc-card--${i === 0 ? 'a' : 'b'}`} key={card}>
                  <span className="lc-card-flip">
                    <img className="lc-card-face" src={`/assets/cards/4color/${card}.svg`} alt="" draggable={false} />
                    {cardBack ? <img className="lc-card-back" src={cardBack} alt="" draggable={false} /> : <span className="lc-card-back lc-card-back--plain" />}
                  </span>
                </span>
              ))}
            </div>

            <div className="lc-felt-chips">
              <ChipStack amount={0} variant="playerStack" columns={scene.chips} />
            </div>
          </div>
        </div>
        <div className="lc-light" />
      </div>
      <div className="lc-melt" />
    </div>
  );
}
