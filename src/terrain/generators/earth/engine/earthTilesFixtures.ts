import { earth, earthAt } from './earth';
import type { Tile } from './tiles';

/*
 * The Earth's tiles for tests. The app reads a map's land from the Earth's own tiles over the net;
 * here the tiles are made from the library of the Earth itself (the Earth as the library holds it,
 * in cells of 4 km, read at any zoom), so the tests need no net and make the same maps every time.
 * (The library as the tests' setup has it at hand: see vitest.setup.ts.)
 */

const made = new Map<string, Tile>();

/** The tile x, y at zoom z, as the app's reader of tiles gives it. */
export const tileOfLibrary = async (z: number, x: number, y: number): Promise<Tile> => {
  const e = earth()!;
  const key = `${z}/${x}/${y}`;
  let t = made.get(key);
  if (!t) {
    t = new Float32Array(65536);
    const world = 256 * 2 ** z;
    for (let j = 0; j < 256; j++) {
      const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y * 256 + j + 0.5)) / world))) * 180) / Math.PI;
      for (let i = 0; i < 256; i++) t[j * 256 + i] = earthAt(e, lat, ((x * 256 + i + 0.5) / world) * 360 - 180);
    }
    made.set(key, t);
  }
  return t;
};
