import { useEffect, useState } from 'react';

/**
 * Raster assets (public/assets/raster/*) may not exist yet. Each hook resolves to the first
 * loadable URL (WebP primary, PNG/JPG fallback) or `null` so components can render a
 * token-based CSS fallback instead of a broken image.
 */
export type RasterKey = 'table' | 'stool' | 'floor' | 'cardBack' | 'emblem';

const SOURCES: Record<RasterKey, readonly string[]> = {
  table: ['/assets/raster/table-topdown.webp', '/assets/raster/table-topdown.png'],
  stool: ['/assets/raster/stool-topdown.webp', '/assets/raster/stool-topdown.png'],
  floor: ['/assets/raster/floor-stone.webp', '/assets/raster/floor-wood.webp'],
  cardBack: ['/assets/raster/card-back.webp', '/assets/raster/card-back.png'],
  emblem: ['/assets/raster/club-emblem.webp', '/assets/raster/club-emblem.png'],
};

const cache = new Map<string, Promise<string | null>>();

function probe(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(true);
    img.onerror = () => resolve(false);
    img.src = url;
  });
}

export function resolveImage(urls: readonly string[]): Promise<string | null> {
  const key = urls.join('|');
  const hit = cache.get(key);
  if (hit) return hit;
  const p = (async () => {
    for (const u of urls) {
      if (await probe(u)) return u;
    }
    return null;
  })();
  cache.set(key, p);
  return p;
}

export function useResolvedImage(urls: readonly string[]): string | null {
  const [url, setUrl] = useState<string | null>(null);
  const key = urls.join('|');
  useEffect(() => {
    let alive = true;
    void resolveImage(urls).then((u) => {
      if (alive) setUrl(u);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return url;
}

export function useRasterAsset(key: RasterKey): string | null {
  return useResolvedImage(SOURCES[key]);
}
