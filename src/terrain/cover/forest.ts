import { smoothstep } from '../../core/math';
import { fbm } from '../pyramid/noise';

/*
 * What stands in a forest, close up: trees, bushes, fallen trunks, boulders, mushrooms, each a
 * thing of its own at a place of its own.
 *
 * From afar a forest is a colour and a pattern of symbols. Close up it is made of things, and
 * the things are worked out, tile by tile, from the place alone: how thick the forest is there
 * (the map's own biome), where its glades lie (the same glades the map's shader shows from the
 * middle distance, see `gladeAt`), whether it is land, and the map's seed. The same place always
 * holds the same things, whatever is in view and whenever it is asked: so they can be drawn, and
 * later picked, moved and taken away, as the map's own objects are.
 *
 * Every kind stands on a lattice of its own spacing, a thing to a lattice cell at most, shifted
 * within its cell; whether it stands, which it is and how it is turned come from whole-number
 * hashes of the cell, the same on every machine.
 */

/** A kind of thing: its drawing (a file's name), the drawing's breadth on the ground, how tall the thing stands (its shadow's length goes by it), and which it lies among: on the ground (0), a bush (1), a tree (2). */
export interface CoverKind {
  name: string;
  /** The breadth of the whole drawing on the ground, m (64 pixels to a metre). */
  metres: number;
  tall: number;
  tier: 0 | 1 | 2;
}

export const FOREST_KINDS: CoverKind[] = [
  { name: 'tree-broadleaf-01', metres: 8, tall: 9, tier: 2 },
  { name: 'tree-broadleaf-02', metres: 8, tall: 8, tier: 2 },
  { name: 'tree-broadleaf-03', metres: 8, tall: 7, tier: 2 },
  { name: 'tree-broadleaf-04', metres: 8, tall: 8, tier: 2 },
  { name: 'tree-conifer-01', metres: 8, tall: 10, tier: 2 },
  { name: 'tree-conifer-02', metres: 8, tall: 8, tier: 2 },
  { name: 'bush-01', metres: 4, tall: 1.3, tier: 1 },
  { name: 'bush-02', metres: 2, tall: 1.0, tier: 1 },
  { name: 'log-01', metres: 8, tall: 0.5, tier: 0 },
  { name: 'log-02', metres: 8, tall: 0.5, tier: 0 },
  { name: 'boulder-01', metres: 4, tall: 0.8, tier: 0 },
  { name: 'boulder-02', metres: 4, tall: 0.6, tier: 0 },
  { name: 'mushrooms-01', metres: 2, tall: 0.05, tier: 0 },
  { name: 'mushrooms-02', metres: 2, tall: 0.05, tier: 0 },
  // ---- the other biomes' things (see biomes.ts)
  { name: 'tuft-01', metres: 1.6, tall: 0.3, tier: 0 },
  { name: 'tuft-02', metres: 1.6, tall: 0.3, tier: 0 },
  { name: 'tuft-dry-01', metres: 1.6, tall: 0.3, tier: 0 },
  { name: 'tuft-dry-02', metres: 1.6, tall: 0.3, tier: 0 },
  { name: 'reeds-01', metres: 2.2, tall: 1.4, tier: 1 },
  { name: 'reeds-02', metres: 2.2, tall: 1.4, tier: 1 },
  { name: 'hummock-01', metres: 1.8, tall: 0.3, tier: 0 },
  { name: 'bush-dry-01', metres: 3, tall: 0.9, tier: 1 },
  { name: 'bush-dry-02', metres: 3, tall: 0.9, tier: 1 },
  { name: 'snag-01', metres: 8, tall: 6, tier: 2 },
  { name: 'drift-01', metres: 9, tall: 0.12, tier: 0 },
  { name: 'drift-02', metres: 9, tall: 0.12, tier: 0 },
  { name: 'fir-snow-01', metres: 8, tall: 9, tier: 2 },
  { name: 'stone-01', metres: 3, tall: 0.7, tier: 0 },
  { name: 'stone-02', metres: 3, tall: 0.7, tier: 0 },
  // ---- farmland's things (see farms.ts)
  { name: 'haystack-01', metres: 5, tall: 2.6, tier: 1 },
  { name: 'haystack-02', metres: 5, tall: 2.6, tier: 1 },
];
/** A kind's place in FOREST_KINDS, by its name. */
export const KIND = Object.fromEntries(FOREST_KINDS.map((k, i) => [k.name, i])) as Record<string, number>;
const K = KIND;

/** A thing that stands in the forest. */
export interface CoverObject {
  /** Which kind (an index into FOREST_KINDS). */
  kind: number;
  /** Where it stands, cells of the map. */
  x: number;
  y: number;
  /** How much larger or smaller than its drawing it is, and how it is turned, radians. */
  size: number;
  turn: number;
}

/** The map the things stand on. */
export interface CoverWorld {
  /** The map's width, cells, and a cell's breadth, m. */
  W: number;
  cellM: number;
  /** The patterns' seed (the shader's `uSeed`). */
  seed: number;
  /** How much of a place is forest, 0 … 1 (the map's biome there). */
  forestAt(x: number, y: number): number;
  /** How much of a place is a biome, 0 … 1 (`biome`: its place in BIOMES: 0 grass, 3 desert, 4 swamp, 5 snow, 6 rock, 7 steppe). Without it only the forest has things. */
  biomeAt?(x: number, y: number, biome: number): number;
  /** Whether a place is land, as the map draws it. */
  landAt(x: number, y: number): boolean;
  /**
   * How far a river's bank is from a place, m: below nothing in the river's water, above it on the
   * land beside; null where nothing may stand by a river (on a road or a bridge, in a lake or the
   * sea). Without it the rivers have no things.
   */
  bankAt?(x: number, y: number): number | null;
  /**
   * Whether farmland at a place goes by whole fields (a field is farmland if its middle is: so it
   * is where the biomes' grid is coarser than a field) or by the place itself (where biomes are
   * painted finer than a field: farmland is then just what is painted). Without it: by whole fields.
   */
  wholeFields?(x: number, y: number): boolean;
}

/** A tile's side, m: the things of the world are worked out in tiles of this size, tile (tx, ty) from (tx, ty) × COVER_TILE_M on. */
export const COVER_TILE_M = 64;

/** A whole-number hash of a lattice cell: [0, 1), the same on every machine. */
export function hash(i: number, j: number, salt: number): number {
  let h = Math.imul(i | 0, 0x27d4eb2d) ^ Math.imul(j | 0, 0x165667b1) ^ Math.imul(salt | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** How open a forest is at a place: 1 in a glade, 0 among the trees. As the map's shader has it (`gladeAt` there). */
export function gladeAt(world: CoverWorld, x: number, y: number): number {
  return smoothstep(0.63, 0.74, fbm(x, y, world.W, world.cellM / 320, 77, 3));
}

/** How thick the forest stands at a place, 0 … 1, its edge ragged as the map draws it. */
function thick(world: CoverWorld, x: number, y: number): number {
  const forest = world.forestAt(x, y);
  // (the ragged edge moves the forest's edge about, it does not plant trees where the map has no forest)
  if (forest <= 0.02) return 0;
  return smoothstep(0.03, 0.6, forest + (fbm(x, y, world.W, 0.9, 0, 3) - 0.5) * 0.3);
}

/** The things of one tile of the forest. */
export function forestTile(world: CoverWorld, tx: number, ty: number): CoverObject[] {
  const { cellM } = world;
  const x0 = tx * COVER_TILE_M;
  const y0 = ty * COVER_TILE_M;
  const out: CoverObject[] = [];
  const seed = Math.floor(world.seed * 8);
  /** Go over a lattice of `step` metres: at each of its cells whose thing would stand in this tile, `at` is given the place (cells of the map), the forest there and three numbers of chance. */
  const lattice = (step: number, salt: number, at: (x: number, y: number, forest: number, glade: number, a: number, b: number, c: number) => void) => {
    const i0 = Math.floor(x0 / step) - 1;
    const i1 = Math.floor((x0 + COVER_TILE_M) / step) + 1;
    const j0 = Math.floor(y0 / step) - 1;
    const j1 = Math.floor((y0 + COVER_TILE_M) / step) + 1;
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const xm = (i + 0.5 + (hash(i, j, salt + seed) - 0.5) * 0.84) * step;
        const ym = (j + 0.5 + (hash(i, j, salt + seed + 1) - 0.5) * 0.84) * step;
        // (a thing belongs to the tile it stands in: so every tile gives it once, and no tile twice)
        if (xm < x0 || xm >= x0 + COVER_TILE_M || ym < y0 || ym >= y0 + COVER_TILE_M) continue;
        const x = xm / cellM;
        const y = ym / cellM;
        const forest = thick(world, x, y);
        if (forest <= 0 || !world.landAt(x, y)) continue;
        at(x, y, forest, gladeAt(world, x, y), hash(i, j, salt + seed + 2), hash(i, j, salt + seed + 3), hash(i, j, salt + seed + 4));
      }
  };
  const put = (name: string, x: number, y: number, size: number, turn: number) => out.push({ kind: K[name], x, y, size, turn: turn * Math.PI * 2 });

  // ---- trees: 5.2 m apart; in a glade a few stand alone. Firs keep together, in stands of their own
  lattice(5.2, 100, (x, y, forest, glade, a, b, c) => {
    if (a > forest * (1 - 0.94 * glade)) return;
    const firs = smoothstep(0.52, 0.62, fbm(x, y, world.W, cellM / 500, 131, 2));
    const fir = b < 0.12 + 0.7 * firs;
    const name = fir ? (c < 0.55 ? 'tree-conifer-01' : 'tree-conifer-02') : c < 0.3 ? 'tree-broadleaf-01' : c < 0.58 ? 'tree-broadleaf-02' : c < 0.66 ? 'tree-broadleaf-03' : 'tree-broadleaf-04';
    put(name, x, y, 0.86 + 0.28 * hash(Math.floor(x * 977), Math.floor(y * 977), 7), c * 7.3);
  });
  // ---- bushes: under the trees here and there, and more of them in the glades
  lattice(6.5, 200, (x, y, forest, glade, a, b, c) => {
    if (a > forest * (0.12 + 0.06 * glade)) return;
    put(b < 0.55 ? 'bush-01' : 'bush-02', x, y, 0.85 + 0.3 * c, c * 5.1);
  });
  // ---- fallen trunks, boulders, mushrooms: now and then, among the trees
  lattice(26, 300, (x, y, forest, glade, a, b, c) => {
    if (a > 0.38 * forest * (1 - 0.6 * glade)) return;
    put(b < 0.5 ? 'log-01' : 'log-02', x, y, 0.85 + 0.3 * c, c * 3.7);
  });
  lattice(22, 400, (x, y, forest, _glade, a, b, c) => {
    if (a > 0.24 * forest) return;
    put(b < 0.45 ? 'boulder-01' : 'boulder-02', x, y, 0.8 + 0.4 * c, c * 9.1);
  });
  lattice(17, 500, (x, y, forest, glade, a, b, c) => {
    if (a > 0.3 * forest * (1 - glade)) return;
    put(b < 0.5 ? 'mushrooms-01' : 'mushrooms-02', x, y, 0.8 + 0.4 * c, c * 2.9);
  });
  return out;
}
