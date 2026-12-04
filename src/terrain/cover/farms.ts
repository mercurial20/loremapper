import { hash12 } from '../pyramid/noise';
import { COVER_TILE_M, hash, KIND, type CoverObject, type CoverWorld } from './forest';

/*
 * What stands on farmland, close up: the trees of an orchard in their rows, the haystacks of a
 * hay meadow.
 *
 * Farmland is drawn by the map's shader as fields (`fields` in render/shaders.ts): blocks of
 * three fields by three, each block turned its own way, every field of a kind fixed by its
 * place. The fields are worked out here as the shader works them out, on the same lattices and
 * by the same hash, so a tree stands in the field that is drawn as an orchard, in rows that run
 * as the field's rows are drawn.
 */

const FARM = 2;
/** The kinds of field, as the shader numbers them. */
export const FIELD = { plough: 0, grain: 1, beds: 2, vineyard: 3, meadow: 4, fallow: 5, orchard: 6 } as const;
const KINDS = 7;
/** An orchard's rows, m apart, and its trees along a row. */
const ROW_M = 8;
const TREE_M = 7;

/** The lattice the fields lie on at a map: `s0` lattice cells to a cell of the map, a field `fieldM` metres a side (some 110 to 220). */
function lattice(world: CoverWorld) {
  const s0 = 2 ** Math.floor(Math.log2(Math.max(world.cellM / 176, 1e-3)) + 0.5);
  return { s0, fieldM: world.cellM / (1.6 * s0), P3: Math.max(1, Math.floor((world.W * s0) / 3)) };
}

const mod = (a: number, n: number) => a - n * Math.floor(a / n);

/** A block of fields: which it is, and how its fields are turned and shifted. */
function block(mx: number, my: number, P3: number) {
  const wx = mod(mx, P3);
  const ang = hash12(wx, my + 7) * 3.14159;
  return { cos: Math.cos(ang), sin: Math.sin(ang), ox: wx * 5, oy: my * 5 };
}

/** The field a place lies in. */
export interface Field {
  /** Which field: its block and its place in the block's lattice. */
  id: string;
  kind: number;
  /** The field's side, m; how far the place is across the field's rows and along them, m. */
  fieldM: number;
  across: number;
  along: number;
  /** How far it is to the field's bound and to the track between the blocks, m. */
  edgeM: number;
  trackM: number;
  /** A number of chance of the field's own, [0, 1). */
  chance: number;
}

/** The field at a place (cells of the map), as the map draws it. */
export function fieldAt(world: CoverWorld, x: number, y: number): Field {
  const { s0, fieldM, P3 } = lattice(world);
  const px = x * s0;
  const py = y * s0;
  const mx = Math.floor(px / 3);
  const my = Math.floor(py / 3);
  const b = block(mx, my, P3);
  const lx = px - mx * 3;
  const ly = py - my * 3;
  const qx = (b.cos * lx + b.sin * ly) * 1.6 + b.ox;
  const qy = (-b.sin * lx + b.cos * ly) * 1.6 + b.oy;
  const fx = Math.floor(qx);
  const fy = Math.floor(qy);
  const u = qx - fx;
  const v = qy - fy;
  const rowsAlongY = hash12(fx + 11 + world.seed, fy + 11 + world.seed) < 0.5;
  return {
    id: `${mx}/${my}/${fx}/${fy}`,
    kind: Math.floor(hash12(fx + 41 + world.seed, fy + 41 + world.seed) * KINDS),
    fieldM,
    across: (rowsAlongY ? u : v) * fieldM,
    along: (rowsAlongY ? v : u) * fieldM,
    edgeM: Math.min(u, 1 - u, v, 1 - v) * fieldM,
    trackM: Math.min(lx, 3 - lx, ly, 3 - ly) * 1.6 * fieldM,
    chance: hash12(fx + 71 + world.seed, fy + 71 + world.seed),
  };
}

/** The things of one tile of farmland (none where the map tells no biomes). */
export function farmTile(world: CoverWorld, tx: number, ty: number): CoverObject[] {
  const out: CoverObject[] = [];
  const biomeAt = world.biomeAt;
  if (!biomeAt) return out;
  const { cellM } = world;
  const x0 = tx * COVER_TILE_M;
  const y0 = ty * COVER_TILE_M;
  const seed = Math.floor(world.seed * 8);
  const { s0, fieldM, P3 } = lattice(world);
  /** Whether a thing may stand at a place: it is farmland there, land, and no forest. */
  const farmed = (x: number, y: number) => biomeAt(x, y, FARM) >= 0.5 && world.forestAt(x, y) <= 0.3 && world.landAt(x, y);

  // ---- orchards: the fields of the tile that are orchards, each one's trees in its own rows
  const orchards = new Map<string, { mx: number; my: number; fx: number; fy: number; rowsAlongY: boolean }>();
  for (let j = 0; j <= 4; j++)
    for (let i = 0; i <= 4; i++) {
      const x = (x0 + (i / 4) * COVER_TILE_M) / cellM;
      const y = (y0 + (j / 4) * COVER_TILE_M) / cellM;
      if (biomeAt(x, y, FARM) < 0.2) continue;
      const f = fieldAt(world, x, y);
      if (f.kind !== FIELD.orchard || orchards.has(f.id)) continue;
      const [mx, my, fx, fy] = f.id.split('/').map(Number);
      orchards.set(f.id, { mx, my, fx, fy, rowsAlongY: hash12(fx + 11 + world.seed, fy + 11 + world.seed) < 0.5 });
    }
  for (const [id, o] of orchards) {
    const b = block(o.mx, o.my, P3);
    const rows = Math.floor(fieldM / ROW_M);
    const trees = Math.floor(fieldM / TREE_M);
    for (let r = 0; r < rows; r++)
      for (let t = 0; t < trees; t++) {
        // (a tree's place in its row, a little off the measured one, as planted trees stand)
        const across = (r + 0.5) * (fieldM / rows) + (hash(o.fx * 131 + r, o.fy * 137 + t, 2300 + seed) - 0.5) * 0.8;
        const along = (t + 0.5) * (fieldM / trees) + (hash(o.fx * 131 + r, o.fy * 137 + t, 2301 + seed) - 0.5) * 1.6;
        const u = (o.rowsAlongY ? across : along) / fieldM;
        const v = (o.rowsAlongY ? along : across) / fieldM;
        // (from the field's own lattice back to the map: the shader's turn, undone)
        const qx = (o.fx + u - b.ox) / 1.6;
        const qy = (o.fy + v - b.oy) / 1.6;
        const x = (o.mx * 3 + b.cos * qx - b.sin * qy) / s0;
        const y = (o.my * 3 + b.sin * qx + b.cos * qy) / s0;
        const xm = x * cellM;
        const ym = y * cellM;
        if (xm < x0 || xm >= x0 + COVER_TILE_M || ym < y0 || ym >= y0 + COVER_TILE_M) continue;
        // (a field is cut short where its block ends: the tree stands only if the place is this field's still, off its bounds)
        const f = fieldAt(world, x, y);
        if (f.id !== id || f.edgeM < 4.5 || f.trackM < 6.5 || !farmed(x, y)) continue;
        // (a tree is missing now and then)
        const c = hash(o.fx * 131 + r, o.fy * 137 + t, 2302 + seed);
        if (c < 0.06) continue;
        out.push({ kind: KIND[c < 0.55 ? 'tree-broadleaf-02' : 'tree-broadleaf-04'], x, y, size: 0.5 + 0.14 * hash(o.fx * 131 + r, o.fy * 137 + t, 2303 + seed), turn: c * 40 });
      }
  }

  // ---- hay meadows: every other meadow is mown, its hay in stacks
  const step = 30;
  for (let j = Math.floor(y0 / step) - 1; j <= Math.floor((y0 + COVER_TILE_M) / step) + 1; j++)
    for (let i = Math.floor(x0 / step) - 1; i <= Math.floor((x0 + COVER_TILE_M) / step) + 1; i++) {
      if (hash(i, j, 2402 + seed) > 0.55) continue;
      const xm = (i + 0.5 + (hash(i, j, 2400 + seed) - 0.5) * 0.8) * step;
      const ym = (j + 0.5 + (hash(i, j, 2401 + seed) - 0.5) * 0.8) * step;
      if (xm < x0 || xm >= x0 + COVER_TILE_M || ym < y0 || ym >= y0 + COVER_TILE_M) continue;
      const x = xm / cellM;
      const y = ym / cellM;
      if (!farmed(x, y)) continue;
      const f = fieldAt(world, x, y);
      if (f.kind !== FIELD.meadow || f.chance > 0.5 || f.edgeM < 6 || f.trackM < 8) continue;
      const c = hash(i, j, 2403 + seed);
      out.push({ kind: KIND[c < 0.5 ? 'haystack-01' : 'haystack-02'], x, y, size: 0.8 + 0.35 * hash(i, j, 2404 + seed), turn: c * 50 });
    }
  return out;
}
