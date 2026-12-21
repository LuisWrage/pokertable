import { BADGE_SRC, CHIP_SKIN_SRC, DECK_BACK_SRC, STICKERS, THROW_ART } from '../cosmetics/loadout';
import { CARD_BACK_SOURCES } from '../config/assets';

export interface PreloadResult {
  loaded: number;
  total: number;
  resolvedPaths: Record<string, string>;
}

const CORE_RASTER_ASSETS: Array<{ key: string; webp: string; fallback: string }> = [
  { key: 'table',    webp: '/assets/raster/table-topdown.webp', fallback: '/assets/raster/table-topdown.png' },
  { key: 'stool',    webp: '/assets/raster/stool-topdown.webp', fallback: '/assets/raster/stool-topdown.png' },
  { key: 'floor',    webp: '/assets/raster/floor-stone.webp',   fallback: '/assets/raster/floor-wood.webp' },
  // Card backs (CARD_BACK_SRC + competitive variant): decoded before the table opens, so a 3D fold never flashes.
  ...CARD_BACK_SOURCES.map((src, i) => ({ key: i === 0 ? 'cardBack' : 'cardBackCompetitive', webp: src, fallback: src })),
  { key: 'emblem',   webp: '/assets/raster/club-emblem.webp',   fallback: '/assets/raster/club-emblem.svg' },
  // Equippable card backs: other players may wear any of them, so they decode before the table opens too.
  ...Object.entries(DECK_BACK_SRC).map(([id, src]) => ({ key: id, webp: src, fallback: src })),
];

function loadWithFallback(primary: string, fallback: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(primary);
    img.onerror = () => {
      const fb = new Image();
      fb.onload = () => resolve(fallback);
      fb.onerror = () => resolve(fallback);
      fb.src = fallback;
    };
    img.src = primary;
  });
}

/**
 * Call while user is in the Lobby so the poker table opens with zero flicker or pop-in.
 */
export async function preloadClubAssets(
  onProgress?: (loaded: number, total: number) => void
): Promise<PreloadResult> {
  const queue = [
    ...CORE_RASTER_ASSETS,
    ...STICKERS.map((e) => ({ key: `emoji:${e.id}`, webp: e.src, fallback: e.src })),
    // Throw motifs and badges other players may wear.
    ...Object.entries(THROW_ART).flatMap(([id, a]) => [
      { key: `throw:${id}`, webp: a.flight, fallback: a.flight },
      { key: `throw:${id}:impact`, webp: a.impact, fallback: a.impact },
    ]),
    ...Object.entries(BADGE_SRC).map(([id, src]) => ({ key: id, webp: src, fallback: src })),
    // Chip sets: tiny vector glazes, decoded early so a stack never flashes neutral first.
    ...Object.entries(CHIP_SKIN_SRC).map(([id, src]) => ({ key: id, webp: src, fallback: src })),
  ];

  let loaded = 0;
  const total = queue.length;
  const resolvedPaths: Record<string, string> = {};

  await Promise.all(
    queue.map(async (item) => {
      const winner = await loadWithFallback(item.webp, item.fallback);
      resolvedPaths[item.key] = winner;
      loaded += 1;
      onProgress?.(loaded, total);
    })
  );

  return { loaded, total, resolvedPaths };
}
