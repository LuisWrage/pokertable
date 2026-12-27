import { useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { soundEngine } from '../../audio/soundEngine';
import { cardBackSrc } from '../../../shared/config/assets';
import { stoolSrc } from '../../../shared/cosmetics/loadout';
import { useLoadout } from '../../cosmetics/loadoutStore';
import { prefersReducedMotion } from '../../hooks/useReducedMotion';
import { useTableArt } from '../../hooks/useTableArt';
import { fmtInt } from '../../../shared/utils/format';
import CardFace from '../common/CardFace';
import ChipStack from '../table/ChipStack';
import { cssCurve, DUR, EASE } from '../ui/motion';
import { chipSignature, reseat, stoolSlots, type StageScene } from './stageScene';

interface Props {
  scene: StageScene;
  /** The table itself: the lobby puts it into the free place of its layout (useTablePlace). */
  tableRef?: RefObject<HTMLDivElement | null>;
  /** The own place at the bottom: the name, and the chips one sits down with. */
  name: string;
  stack: number;
  /** Phones get no mouse parallax. */
  parallax: boolean;
  /** The layout leaves no room for a table: it steps out, the floor stays. */
  cramped?: boolean;
}

const MAX_SHIFT_PX = 4;
const TICK_GAP_MS = 55;
/** From here on a name takes narrower letters, as at the table. */
const LONG_NAME = 9;

/** Floppy as he stands beside the own place, small and whole (scripts/build-floppy.py). At the table he moves. */
const FLOPPY_SRC = '/assets/croupier/floppy-rest.webp';

type VarStyle = CSSProperties & Record<`--${string}`, string | number>;

/** The picture of the table. Another cloth fades in over the one that lies there, once its picture has arrived. */
function Cloth({ src, onError }: { src: string; onError: () => void }) {
  const [laid, setLaid] = useState(src);
  return (laid === src ? [src] : [laid, src]).map((cloth) => (
    <img
      key={cloth}
      className={`lc-table-img${cloth === laid ? '' : ' is-next'}`}
      src={cloth}
      onLoad={({ currentTarget }) => {
        if (cloth === laid) return;
        const fade = currentTarget.animate({ opacity: [0, 1] }, { duration: (prefersReducedMotion() ? DUR.calm : DUR.enter) * 1000, easing: cssCurve(EASE.out), fill: 'forwards' });
        fade.onfinish = () => setLaid(cloth);
      }}
      onError={onError}
      alt=""
      draggable={false}
    />
  ));
}

/**
 * The room of the lobby: the floor of the table and the real table on it, with free seats, two cards, the own chips
 * and Floppy beside them. Cloth, blinds, seats and chips follow what is chosen in the menu; in front of a view to read
 * the table steps out.
 */
export default function LobbyStageCanvas({ scene, tableRef, name, stack, parallax, cramped = false }: Props) {
  const table = useTableArt(scene.tableSkin);
  const { rim } = useLoadout();
  const planeRef = useRef<HTMLDivElement>(null);

  // Mouse parallax: the table drifts at most 4px against the floor. Written straight to the node (no re-render).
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

  // Free stools stand as at the table; the first one, at the bottom in the middle, is the own place.
  const slots = useMemo(() => stoolSlots(scene.seats), [scene.seats]);
  const [seating, setSeating] = useState(() => reseat(null, slots));
  if (seating.stools.length !== slots.length) setSeating(reseat(seating, slots));
  const away = new Set(seating.gone.map((s) => s.id));
  // In the order of their numbers: a stool that changes its place in the document would lose its movement.
  const stools = [...seating.stools, ...seating.gone].sort((a, b) => a.id - b.id);
  const signet = `${scene.signetName} · ${scene.signetBlinds}`;
  const own = name.trim() || 'Du';

  return (
    <div
      className={`lc-stage is-${scene.mode} is-${scene.focus}${scene.cards === 'hidden' ? ' is-locked' : ''}${cramped ? ' is-cramped' : ''}`}
      data-qa="lobby-stage"
      data-stage-mode={scene.mode}
      data-stage-signet={signet}
      data-stage-cards={scene.cards}
      data-stage-chips={signature}
      aria-hidden
    >
      <div className="lc-plane" ref={planeRef}>
        <div className="lc-table" ref={tableRef}>
          <Cloth src={table.art.full} onError={table.onError} />

          {/* The words on the cloth, set like the pot: what is played, and the blinds */}
          <p className="lc-signet" key={signet}>
            <span className="lc-signet-name">{scene.signetName}</span>
            <span className="lc-signet-blinds">{scene.signetBlinds}</span>
          </p>

          {stools.map(({ id, x, y }) => (
            <span key={id} className="lc-seat" style={{ '--x': x, '--y': y } as VarStyle}>
              <span className={`lc-stool${id === 0 ? ' is-own' : ' seat-empty'}${away.has(id) ? ' is-away' : ''}`}>
                {id === 0 && (
                  <>
                    <img className="lc-stool-img" src={stoolSrc(rim)} alt="" draggable={false} />
                    <span className="lc-stool-letter">{own[0]?.toUpperCase()}</span>
                    <span className="lc-stool-words">
                      <span className={`lc-stool-name${own.length >= LONG_NAME ? ' is-long' : ''}`}>{own}</span>
                      <span className="lc-stool-stack num">{fmtInt(stack)}</span>
                    </span>
                  </>
                )}
              </span>
            </span>
          ))}

          <div className="lc-felt-chips">
            <ChipStack variant="playerStack" columns={scene.chips} />
          </div>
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
          <span className="lc-floppy">
            <img src={FLOPPY_SRC} width={159} height={160} alt="" draggable={false} />
          </span>
        </div>
      </div>
    </div>
  );
}
