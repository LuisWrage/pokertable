import { useEffect, useRef, useState } from 'react';
import { useRasterAsset } from '../../hooks/useRasterAsset';
import { KYOTO_CLAY_CHIPS } from '../../utils/chipBreakdown';
import type { ChipDenomination } from '../../utils/chipBreakdown';

/**
 * Left 64 % of the lobby: a cropped, real Kyoto tabletop built from the same raster assets as
 * the game (table, stools, card back, 4-colour Washi cards, clay chips). Purely decorative —
 * it re-renders live when the host picks seats or blinds in the side panel.
 */

interface Props {
  stakeId: string;
  seats: number;
}

/** Stool slots on the visible (left) part of the cropped oval, in % of the 16:9 scene. */
const STOOL_SLOTS: ReadonlyArray<{ id: string; x: number; y: number; showFor: readonly number[] }> = [
  { id: 'left', x: 6.8, y: 50.0, showFor: [2, 4, 6, 8, 9] },
  { id: 'top-left', x: 31.0, y: 12.2, showFor: [4, 6, 8, 9] },
  { id: 'bot-left', x: 31.0, y: 87.8, showFor: [4, 6, 8, 9] },
  { id: 'top-mid', x: 53.0, y: 11.2, showFor: [6, 8, 9] },
  { id: 'bot-mid', x: 53.0, y: 88.8, showFor: [6, 8, 9] },
  { id: 'left-upper', x: 13.8, y: 24.5, showFor: [8, 9] },
  { id: 'left-lower', x: 13.8, y: 75.5, showFor: [8, 9] },
];

const CHIP_CLUSTERS = [
  { x: 19.8, y: 50.0, scale: 1.0, mult: 1.0 },
  { x: 35.5, y: 28.5, scale: 0.92, mult: 0.8 },
  { x: 35.5, y: 71.5, scale: 0.92, mult: 1.2 },
  { x: 54.0, y: 28.5, scale: 0.92, mult: 0.6 },
  { x: 54.0, y: 71.5, scale: 0.92, mult: 1.0 },
] as const;

const DESIGN_SCENE_WIDTH = 1097;

const STAKE_COLUMNS: Record<string, ReadonlyArray<{ d: ChipDenomination; c: number }>> = {
  '5-10': [{ d: 100, c: 3 }, { d: 25, c: 4 }, { d: 5, c: 5 }],
  '10-20': [{ d: 500, c: 2 }, { d: 100, c: 4 }, { d: 5, c: 4 }],
  '25-50': [{ d: 500, c: 4 }, { d: 100, c: 5 }, { d: 25, c: 4 }],
  '50-100': [{ d: 1000, c: 4 }, { d: 500, c: 4 }, { d: 100, c: 5 }],
};

const COLUMN_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [-16, 2],
  [0, -4],
  [16, 3],
];

function columnsFor(stakeId: string, mult: number) {
  const base = STAKE_COLUMNS[stakeId] ?? STAKE_COLUMNS['5-10'] ?? [];
  return base.map((col) => ({ d: col.d, c: Math.max(2, Math.min(6, Math.round(col.c * mult))) }));
}

function ChipCluster({ stakeId, mult }: { stakeId: string; mult: number }) {
  return (
    <>
      {columnsFor(stakeId, mult).map((col, ci) => {
        const [ox, oy] = COLUMN_OFFSETS[ci] ?? [0, 0];
        const visual = KYOTO_CLAY_CHIPS[col.d];
        return (
          <span className="kyoto-lobby-chip-col" style={{ left: ox, top: oy }} key={col.d}>
            <span className="kyoto-lobby-chip-ground" />
            {Array.from({ length: col.c }, (_, i) => (
              <span
                key={i}
                className="kyoto-lobby-chip-disc"
                style={{
                  left: (((ci * 7 + i * 11) % 5) - 2) * 0.35,
                  top: -i * 2.5,
                  backgroundImage: `url('${visual.webpSrc}')`,
                  boxShadow: `0 2.2px 0 ${visual.edgeShadow}, 0 3px 4px rgba(0, 0, 0, 0.42)`,
                  animationDelay: `${i * 22}ms`,
                }}
              />
            ))}
          </span>
        );
      })}
    </>
  );
}

export default function LobbyTablePreview({ stakeId, seats }: Props) {
  const table = useRasterAsset('table');
  const stool = useRasterAsset('stool');
  const cardBack = useRasterAsset('cardBack');
  // Cards and chips are sized in px for the 1440 desktop scene (~1100px wide); scale them with the scene.
  const sceneRef = useRef<HTMLDivElement>(null);
  const [k, setK] = useState(1);
  useEffect(() => {
    const el = sceneRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => {
      const w = entry?.contentRect.width ?? DESIGN_SCENE_WIDTH;
      setK(Math.min(1.1, Math.max(0.42, w / DESIGN_SCENE_WIDTH)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const clusters = seats <= 2 ? CHIP_CLUSTERS.slice(0, 1) : seats <= 4 ? CHIP_CLUSTERS.slice(0, 3) : CHIP_CLUSTERS;

  return (
    <div className="kyoto-lobby-scene" aria-hidden ref={sceneRef} style={{ ['--lobby-k' as string]: k }}>
      {table ? <img className="kyoto-lobby-table-img" src={table} alt="" draggable={false} /> : <div className="kyoto-lobby-table-fallback" />}

      {stool &&
        STOOL_SLOTS.map((slot) => (
          <img
            key={slot.id}
            className={`kyoto-lobby-stool${slot.showFor.includes(seats) ? '' : ' is-hidden'}`}
            src={stool}
            alt=""
            draggable={false}
            style={{ left: `${slot.x}%`, top: `${slot.y}%` }}
          />
        ))}

      {clusters.map((cl, i) => (
        <div
          key={`${stakeId}-${i}`}
          className="kyoto-lobby-chips-anchor"
          style={{ left: `${cl.x}%`, top: `${cl.y}%`, transform: `translate(-50%, -50%) scale(${cl.scale * k})` }}
        >
          <ChipCluster stakeId={stakeId} mult={cl.mult} />
        </div>
      ))}

      <div className="kyoto-lobby-cards-open">
        <img src="/assets/cards/4color/AS.svg" alt="" draggable={false} />
        <img src="/assets/cards/4color/KD.svg" alt="" draggable={false} />
      </div>
      {cardBack && (
        <div className="kyoto-lobby-cards-back">
          <img src={cardBack} alt="" draggable={false} />
          <img src={cardBack} alt="" draggable={false} />
        </div>
      )}
    </div>
  );
}
