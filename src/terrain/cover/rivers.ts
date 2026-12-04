import { valueNoise } from '../pyramid/noise';
import { COVER_TILE_M, hash, KIND, type CoverObject, type CoverWorld } from './forest';

/*
 * What stands along a river, close up: reeds in beds at the water's edge and in its shallows,
 * stones on the bank and in the water by it. A brook, a few metres wide, has its stones in its
 * bed, for all of it is by the bank. Worked out as the forest's things are (see forest.ts): tile
 * by tile, from the place alone, by whole-number hashes.
 */

/** The things of one tile along the rivers (none where the map does not tell how far a river's bank is). */
export function riverTile(world: CoverWorld, tx: number, ty: number): CoverObject[] {
  const out: CoverObject[] = [];
  const bankAt = world.bankAt;
  if (!bankAt) return out;
  const { cellM } = world;
  const x0 = tx * COVER_TILE_M;
  const y0 = ty * COVER_TILE_M;
  // (no bank near the tile, on the land or out on a broad river: nothing to lay, and nothing to ask about its every place)
  const mid = bankAt((x0 + COVER_TILE_M / 2) / cellM, (y0 + COVER_TILE_M / 2) / cellM);
  if (mid !== null && Math.abs(mid) > COVER_TILE_M * 0.8) return out;
  const seed = Math.floor(world.seed * 8);
  /** Go over a lattice of `step` metres: at each of its cells whose thing would stand in this tile, `at` is given the place (cells of the map), how far the bank is, m (below nothing: in the water), and three numbers of chance. */
  const lattice = (step: number, salt: number, at: (x: number, y: number, bank: number, a: number, b: number, c: number) => void) => {
    for (let j = Math.floor(y0 / step) - 1; j <= Math.floor((y0 + COVER_TILE_M) / step) + 1; j++)
      for (let i = Math.floor(x0 / step) - 1; i <= Math.floor((x0 + COVER_TILE_M) / step) + 1; i++) {
        const xm = (i + 0.5 + (hash(i, j, salt + seed) - 0.5) * 0.9) * step;
        const ym = (j + 0.5 + (hash(i, j, salt + seed + 1) - 0.5) * 0.9) * step;
        if (xm < x0 || xm >= x0 + COVER_TILE_M || ym < y0 || ym >= y0 + COVER_TILE_M) continue;
        const x = xm / cellM;
        const y = ym / cellM;
        const bank = bankAt(x, y);
        if (bank === null) continue;
        at(x, y, bank, hash(i, j, salt + seed + 2), hash(i, j, salt + seed + 3), hash(i, j, salt + seed + 4));
      }
  };
  const put = (name: string, x: number, y: number, size: number, turn: number) => out.push({ kind: KIND[name], x, y, size, turn: turn * Math.PI * 2 });

  // ---- reeds: in beds some tens of metres long, from the bank's edge out into the shallows; none on a bare stretch
  lattice(1.7, 2600, (x, y, bank, a, b, c) => {
    if (bank < -3.2 || bank > 0.9) return;
    const bed = valueNoise(x, y, world.W, cellM / 38, 141);
    if (bed < 0.56 || a > 0.3 + 2.2 * (bed - 0.56)) return;
    put(b < 0.5 ? 'reeds-01' : 'reeds-02', x, y, 0.7 + 0.5 * c, c * 5.7);
  });
  // ---- stones: on the bank and in the water by it, a larger one now and then
  lattice(6.5, 2700, (x, y, bank, a, b, c) => {
    if (bank < -4.5 || bank > 2.8 || a > 0.26) return;
    put(b < 0.5 ? 'stone-01' : 'stone-02', x, y, 0.22 + 0.5 * c * c, c * 8.3);
  });
  return out;
}
