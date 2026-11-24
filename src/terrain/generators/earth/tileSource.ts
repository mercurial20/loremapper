import type { GeneratorServices } from '../contract';
import { decodeTile, tileUrl, type Tile, type TileFetch } from '../../gen/tiles';

/** This many tiles are kept: a preview and the map made after it read the same places. */
const TILES_KEPT = 160;

/**
 * The Earth's heights over the net, tile by tile, each tile read once and kept for the maps that
 * follow. A tile that could not be had is undefined, and is asked for again the next time.
 */
export function tileSource(services: GeneratorServices): TileFetch {
  const kept = new Map<string, Promise<Tile | undefined>>();
  return (z, x, y) => {
    const key = `${z}/${x}/${y}`;
    const have = kept.get(key);
    if (have) return have;
    const tile = services
      .download(tileUrl(z, x, y))
      .then((file) => (file ? decodeTile(file) : undefined))
      .catch(() => undefined);
    kept.set(key, tile);
    if (kept.size > TILES_KEPT) kept.delete(kept.keys().next().value as string);
    void tile.then((got) => {
      if (!got) kept.delete(key);
    });
    return tile;
  };
}
