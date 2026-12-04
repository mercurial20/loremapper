import { farmTile } from './farms';
import { riverTile } from './rivers';
import { COVER_TILE_M, forestTile, hash, KIND, type CoverObject, type CoverWorld } from './forest';

/*
 * What stands on the other grounds, close up: tufts of grass on a meadow, dry tufts and bare
 * bushes on a steppe, bushes and stones in a desert, reeds, hummocks and dead trees in a swamp,
 * drifts and a fir under snow, stones on rock. Worked out as the forest's things are (see
 * forest.ts): tile by tile, from the place alone, each kind on a lattice of its own, by
 * whole-number hashes: the same place holds the same things always.
 */

const GRASS = 0;
const DESERT = 3;
const SWAMP = 4;
const SNOW = 5;
const ROCK = 6;
const STEPPE = 7;

/** The things of one tile of the biomes other than forest (none where the map tells no biomes). */
export function biomeTile(world: CoverWorld, tx: number, ty: number): CoverObject[] {
  const out: CoverObject[] = [];
  const biomeAt = world.biomeAt;
  if (!biomeAt) return out;
  const { cellM } = world;
  const x0 = tx * COVER_TILE_M;
  const y0 = ty * COVER_TILE_M;
  const seed = Math.floor(world.seed * 8);
  /**
   * Go over a lattice of `step` metres: at each of its cells whose thing would stand in this tile
   * and on the biome, `at` is given the place (cells of the map), how much of the biome is there
   * and three numbers of chance.
   */
  const lattice = (biome: number, step: number, salt: number, at: (x: number, y: number, share: number, a: number, b: number, c: number) => void) => {
    const i0 = Math.floor(x0 / step) - 1;
    const i1 = Math.floor((x0 + COVER_TILE_M) / step) + 1;
    const j0 = Math.floor(y0 / step) - 1;
    const j1 = Math.floor((y0 + COVER_TILE_M) / step) + 1;
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const xm = (i + 0.5 + (hash(i, j, salt + seed) - 0.5) * 0.9) * step;
        const ym = (j + 0.5 + (hash(i, j, salt + seed + 1) - 0.5) * 0.9) * step;
        if (xm < x0 || xm >= x0 + COVER_TILE_M || ym < y0 || ym >= y0 + COVER_TILE_M) continue;
        const x = xm / cellM;
        const y = ym / cellM;
        const share = biomeAt(x, y, biome);
        // (where the biome holds the place: past the middle of its edge, a little this way or that)
        if (share < 0.42 + 0.16 * hash(i, j, salt + seed + 5)) continue;
        // (the forest has its own things; and nothing stands in water)
        if (world.forestAt(x, y) > 0.3 || !world.landAt(x, y)) continue;
        at(x, y, share, hash(i, j, salt + seed + 2), hash(i, j, salt + seed + 3), hash(i, j, salt + seed + 4));
      }
  };
  const put = (name: string, x: number, y: number, size: number, turn: number) => out.push({ kind: KIND[name], x, y, size, turn: turn * Math.PI * 2 });
  const pick = (b: number, ...names: string[]) => names[Math.min(names.length - 1, Math.floor(b * names.length))];

  // ---- a meadow: tufts of grass, a bush or a stone now and then
  lattice(GRASS, 3.4, 1000, (x, y, _s, a, b, c) => {
    if (a < 0.34) put(pick(b, 'tuft-01', 'tuft-02'), x, y, 0.7 + 0.6 * c, c * 4.3);
  });
  lattice(GRASS, 34, 1100, (x, y, _s, a, b, c) => {
    if (a < 0.3) put(pick(b, 'bush-02', 'bush-01', 'stone-01'), x, y, 0.8 + 0.4 * c, c * 6.1);
  });
  // ---- a steppe: dry tufts thick on the ground, bare bushes, a stone here and there
  lattice(STEPPE, 2.8, 1200, (x, y, _s, a, b, c) => {
    if (a < 0.42) put(pick(b, 'tuft-dry-01', 'tuft-dry-02', 'tuft-dry-01', 'tuft-01'), x, y, 0.7 + 0.6 * c, c * 3.9);
  });
  lattice(STEPPE, 17, 1300, (x, y, _s, a, b, c) => {
    if (a < 0.3) put(pick(b, 'bush-dry-01', 'bush-dry-02', 'stone-02'), x, y, 0.75 + 0.5 * c, c * 7.7);
  });
  // ---- a desert: bare bushes far apart, stones
  lattice(DESERT, 21, 1400, (x, y, _s, a, b, c) => {
    if (a < 0.34) put(pick(b, 'bush-dry-01', 'bush-dry-02', 'tuft-dry-02'), x, y, 0.7 + 0.5 * c, c * 5.3);
  });
  lattice(DESERT, 26, 1500, (x, y, _s, a, b, c) => {
    if (a < 0.36) put(pick(b, 'stone-02', 'stone-01'), x, y, 0.5 + 0.9 * c, c * 8.9);
  });
  // ---- a swamp: reeds and hummocks close together, a dead tree now and then
  lattice(SWAMP, 3.6, 1600, (x, y, _s, a, b, c) => {
    if (a < 0.4) put(pick(b, 'reeds-01', 'reeds-02', 'hummock-01', 'hummock-01'), x, y, 0.7 + 0.6 * c, c * 4.7);
  });
  lattice(SWAMP, 30, 1700, (x, y, _s, a, _b, c) => {
    if (a < 0.4) put('snag-01', x, y, 0.6 + 0.6 * c, c * 6.7);
  });
  // ---- snow: drifts, a fir under snow, a stone standing out
  lattice(SNOW, 12, 1800, (x, y, _s, a, b, c) => {
    // (the drifts lie one way, as the wind laid them, a little off it each)
    if (a < 0.55) put(pick(b, 'drift-01', 'drift-02'), x, y, 0.6 + 0.8 * c, 0.06 + 0.05 * (c - 0.5));
  });
  lattice(SNOW, 36, 1900, (x, y, _s, a, b, c) => {
    if (a < 0.3) put(pick(b, 'fir-snow-01', 'stone-01'), x, y, 0.7 + 0.5 * c, c * 5.9);
  });
  // ---- rock: stones and boulders of many sizes, a bare bush
  lattice(ROCK, 8, 2000, (x, y, _s, a, b, c) => {
    if (a < 0.5) put(pick(b, 'stone-01', 'stone-02', 'boulder-01', 'boulder-02'), x, y, 0.45 + 1.0 * c * c, c * 9.7);
  });
  lattice(ROCK, 31, 2100, (x, y, _s, a, _b, c) => {
    if (a < 0.25) put('bush-dry-02', x, y, 0.7 + 0.4 * c, c * 3.1);
  });
  return out;
}

/** All the things of one tile: the forest's, the other biomes', farmland's and the rivers'. */
export function coverTile(world: CoverWorld, tx: number, ty: number): CoverObject[] {
  return [...forestTile(world, tx, ty), ...biomeTile(world, tx, ty), ...farmTile(world, tx, ty), ...riverTile(world, tx, ty)];
}
