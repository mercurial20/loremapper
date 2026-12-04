import { hash12 } from '../pyramid/noise';
import { COVER_TILE_M, hash, KIND, type CoverObject, type CoverWorld } from './forest';

/*
 * What stands on farmland, close up: the trees of an orchard in their rows, the haystacks of a
 * hay meadow.
 *
 * Farmland is drawn by the map's shader as fields (`fields` in render/shaders.ts): a lattice bent
 * gently over a kilometre or so, each of its cells a field or two or three strips side by side,
 * every field of a kind fixed by its place, and farmland ending along its fields' bounds: a field
 * is farmland as a whole, if its middle is. The fields are worked out here as the shader works
 * them out, on the same lattice and by the same hash, so a tree stands in the field that is drawn
 * as an orchard, in rows that run as the field's rows are drawn. Change neither alone.
 */

const FARM = 2;
/** The kinds of field, as the shader numbers them. */
export const FIELD = { plough: 0, grain: 1, beds: 2, vineyard: 3, meadow: 4, fallow: 5, orchard: 6 } as const;
const KINDS = 7;
/** An orchard's rows, m apart, and its trees along a row. */
const ROW_M = 8;
const TREE_M = 7;

/** The lattice the fields lie on at a map: `s0` lattice units to a cell of the map, `P` of them to its width, a lattice cell `fieldM` metres a side (some 110 to 220). */
function lattice(world: CoverWorld) {
  const s0 = 2 ** Math.floor(Math.log2(Math.max(world.cellM / 176, 1e-3)) + 0.5);
  return { s0, P: world.W * s0, fieldM: world.cellM / (1.6 * s0) };
}

const mod = (a: number, n: number) => a - n * Math.floor(a / n);

/** The shader's `vnoiseP`: value noise on a lattice that repeats every P cells across. */
function vnoiseP(px: number, py: number, P: number): number {
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  const fx = px - ix;
  const fy = py - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash12(mod(ix, P), iy);
  const b = hash12(mod(ix + 1, P), iy);
  const c = hash12(mod(ix, P), iy + 1);
  const d = hash12(mod(ix + 1, P), iy + 1);
  return (a + (b - a) * ux) * (1 - uy) + (c + (d - c) * ux) * uy;
}

/** The shader's `fieldBend`: how far a place is shifted on the fields' lattice. */
function bend(px: number, py: number, P: number): [number, number] {
  const Pw = Math.max(1, Math.floor(P * 0.2 + 0.5));
  const k = Pw / P;
  return [2 * (vnoiseP(px * k, py * k, Pw) - 0.5), 2 * (vnoiseP(px * k, py * k + 57, Pw) - 0.5)];
}

/** The place on the map (lattice units) that the bent lattice has at (qx, qy): the bend undone, from a guess. */
function unbend(qx: number, qy: number, P: number, px: number, py: number): [number, number] {
  for (let i = 0; i < 14; i++) {
    const [bx, by] = bend(px, py, P);
    px = (qx - bx) / 1.6;
    py = (qy - by) / 1.6;
  }
  return [px, py];
}

/** The field a place lies in. */
export interface Field {
  /** Which field: its cell of the lattice and which strip of the cell. */
  id: string;
  kind: number;
  /** How long the field is across its rows and along them, m (told by the lattice: the bend makes it a little more or less on the ground). */
  acrossM: number;
  alongM: number;
  /** How far the place is across the field's rows and along them, m. */
  across: number;
  along: number;
  /** How far it is to the field's bound and to the track between the blocks of fields, m. */
  edgeM: number;
  trackM: number;
  /** A number of chance of the field's own, [0, 1). */
  chance: number;
  /** The field's middle, cells of the map: the field is farmland if this place is. */
  mid: [number, number];
  /** The place on the map of a place in the field, told by how far it is across the rows and along them, m. */
  at(across: number, along: number): [number, number];
}

/** The field at a place (cells of the map), as the map draws it. */
export function fieldAt(world: CoverWorld, x: number, y: number): Field {
  const { s0, P, fieldM } = lattice(world);
  const seed = world.seed;
  const px = x * s0;
  const py = y * s0;
  const [bx, by] = bend(px, py, P);
  const qx = px * 1.6 + bx;
  const qy = py * 1.6 + by;
  const fx = Math.floor(qx);
  const fy = Math.floor(qy);
  const u = qx - fx;
  const v = qy - fy;
  const hs = hash12(fx + 23 + seed, fy + 23 + seed);
  const n = hs < 0.45 ? 1 : hs < 0.8 ? 2 : 3;
  // (the strips lie side by side along x, or along y)
  const sx = hash12(fx + 31 + seed, fy + 31 + seed) < 0.5;
  const t = (sx ? u : v) * n;
  const sub = Math.min(Math.floor(t), n - 1);
  const su = t - sub;
  const so = sx ? v : u;
  const idx = fx * 4 + sub;
  const hv = hash12(idx + 11 + seed, fy + 11 + seed);
  // (the rows run along a strip; in a field that is a whole cell, one way or the other)
  const turn = n === 1 && hv < 0.5;
  const acrossM = fieldM / n;
  const frac = (w: number) => w - Math.floor(w);
  const tx = frac(qx / 3);
  const ty = frac(qy / 3);
  let mid: [number, number] | undefined;
  /** From a place in the strip (0 … 1 across it and along it) to the map. */
  const place = (a: number, o: number): [number, number] => {
    const along1 = (sub + a) / n;
    const [mx, my] = unbend(fx + (sx ? along1 : o), fy + (sx ? o : along1), P, px, py);
    return [mx / s0, my / s0];
  };
  return {
    id: `${fx}/${fy}/${sub}`,
    kind: Math.floor(hash12(idx + 41 + seed, fy + 41 + seed) * KINDS),
    acrossM,
    alongM: fieldM,
    across: (turn ? so : su) * acrossM,
    along: (turn ? su : so) * fieldM,
    edgeM: Math.min(Math.min(su, 1 - su) * acrossM, Math.min(so, 1 - so) * fieldM),
    trackM: Math.min(tx, 1 - tx, ty, 1 - ty) * 3 * fieldM,
    chance: hash12(idx + 71 + seed, fy + 71 + seed),
    get mid() {
      return (mid ??= place(0.5, 0.5));
    },
    at: (across, along) => (turn ? place(along / fieldM, across / acrossM) : place(across / acrossM, along / fieldM)),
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
  /** Whether a field is farmland: it is, as a whole, if its middle is. */
  const farmed = new Map<string, boolean>();
  const isFarm = (f: Field) => {
    let is = farmed.get(f.id);
    if (is === undefined) farmed.set(f.id, (is = biomeAt(f.mid[0], f.mid[1], FARM) >= 0.5));
    return is;
  };
  /** Whether a thing may stand at a place of a field of farmland: on land, out of the forest. */
  const free = (x: number, y: number) => world.forestAt(x, y) <= 0.3 && world.landAt(x, y);
  const inTile = (x: number, y: number) => x * cellM >= x0 && x * cellM < x0 + COVER_TILE_M && y * cellM >= y0 && y * cellM < y0 + COVER_TILE_M;

  // ---- orchards: the fields of the tile that are orchards, each one's trees in its own rows
  const orchards = new Map<string, Field>();
  for (let j = 0; j <= 4; j++)
    for (let i = 0; i <= 4; i++) {
      const f = fieldAt(world, (x0 + (i / 4) * COVER_TILE_M) / cellM, (y0 + (j / 4) * COVER_TILE_M) / cellM);
      if (f.kind === FIELD.orchard && !orchards.has(f.id) && isFarm(f)) orchards.set(f.id, f);
    }
  for (const [id, o] of orchards) {
    const rows = Math.floor(o.acrossM / ROW_M);
    const trees = Math.floor(o.alongM / TREE_M);
    // (a whole number of the field's own, for its trees' chances)
    const own = Math.floor(o.chance * 1e6);
    for (let r = 0; r < rows; r++)
      for (let t = 0; t < trees; t++) {
        // (a tree's place in its row, a little off the measured one, as planted trees stand)
        const across = (r + 0.5) * (o.acrossM / rows) + (hash(own + r, t, 2300 + seed) - 0.5) * 0.8;
        const along = (t + 0.5) * (o.alongM / trees) + (hash(own + r, t, 2301 + seed) - 0.5) * 1.6;
        const [x, y] = o.at(across, along);
        if (!inTile(x, y)) continue;
        // (off the field's bounds and the track, and the place is this field's indeed)
        const f = fieldAt(world, x, y);
        if (f.id !== id || f.edgeM < 4.5 || f.trackM < 6.5 || !free(x, y)) continue;
        // (a tree is missing now and then)
        const c = hash(own + r, t, 2302 + seed);
        if (c < 0.06) continue;
        out.push({ kind: KIND[c < 0.55 ? 'tree-broadleaf-02' : 'tree-broadleaf-04'], x, y, size: 0.5 + 0.14 * hash(own + r, t, 2303 + seed), turn: c * 40 });
      }
  }

  // ---- hay meadows: every other meadow is mown, its hay in stacks
  const step = 30;
  for (let j = Math.floor(y0 / step) - 1; j <= Math.floor((y0 + COVER_TILE_M) / step) + 1; j++)
    for (let i = Math.floor(x0 / step) - 1; i <= Math.floor((x0 + COVER_TILE_M) / step) + 1; i++) {
      if (hash(i, j, 2402 + seed) > 0.55) continue;
      const x = ((i + 0.5 + (hash(i, j, 2400 + seed) - 0.5) * 0.8) * step) / cellM;
      const y = ((j + 0.5 + (hash(i, j, 2401 + seed) - 0.5) * 0.8) * step) / cellM;
      if (!inTile(x, y)) continue;
      const f = fieldAt(world, x, y);
      if (f.kind !== FIELD.meadow || f.chance > 0.5 || f.edgeM < 6 || f.trackM < 8 || !isFarm(f) || !free(x, y)) continue;
      const c = hash(i, j, 2403 + seed);
      out.push({ kind: KIND[c < 0.5 ? 'haystack-01' : 'haystack-02'], x, y, size: 0.8 + 0.35 * hash(i, j, 2404 + seed), turn: c * 50 });
    }
  return out;
}
