import { smoothstep } from '../../core/math';
import { f32, hash12 } from './noise';

/*
 * The land's fine heights: the pyramid's ground.
 *
 * A map's own cells are broad (117 m on a map of 120 km, kilometres on a planet). Closer than
 * that, the land is worked out on finer grids, level by level, each twice as fine as the one
 * above: level 0 is the map's own cells, level L has 2^L cells to a cell of the map. A fine cell
 * (i, j) of a level always lies at the same place of the world, its middle at ((i + 0.5) / 2^L,
 * (j + 0.5) / 2^L) cells of the map, and its height depends on that place and the map alone:
 * the same whenever it is worked out, whatever is in view, with no seams between the tiles the
 * cells are worked out in.
 *
 * What a level holds, in this first version: the smooth ground the map draws through its cells
 * (a cubic B-spline, see drawnHeight.ts), and over it the shore's fretting: a fine fractal
 * pattern, the stronger the steeper the ground, that gives a shore its small capes and bays and
 * stands islets off it. It is the pattern the map's shader has drawn till now (render/shaders.ts,
 * `coastDetail`), on the same lattices and in the shader's own 32-bit sums, so the land of the
 * fine tiles is the land the screen showed: but here it is data, the same for the picture, for
 * what is picked and for the height told under the pointer. A level holds the pattern's octaves
 * its cells can carry: those the shader shows when a cell of the level is two pixels broad.
 *
 * The broad land always wins: the fretting is small beside a cell of the map, and fades out in
 * deep water and on level ground.
 */

/** A tile's side, fine cells. */
export const FINE_TS = 256;
/** The finest level: past it the pattern has no finer octave to give (its ninth lies near a metre on a map of 120 km). */
export const LEVEL_MAX = 10;

/** The pattern's octaves: how many, the first's frequency (cycles a cell of the map), its strength, and how each is weaker than the one before. */
const OCTAVES = 9;
const FREQ = 0.45;
const AMP = 0.75;
const GAIN = 0.52;

/** The map a pyramid is of: its cells' own heights, and what the pattern is laid by. */
export interface FineWorld {
  /** The height of a cell of the map, m (wrapping and clamping at the map's edges as the map does). */
  at(i: number, j: number): number;
  /** The map's width, cells. */
  W: number;
  /** The sea's level, m. */
  sea: number;
  /** The pattern's seed (the shader's `uSeed`). */
  seed: number;
  /** How broad a cell of the map is, m (north to south: the shader's `uCellKm`). */
  cellM: number;
}

/** The pattern's seed (the shader's `uSeed`) of a map of a seed: one for its shader, its fine land, its places and its cover. */
export const patternSeed = (mapSeed: number) => (mapSeed % 1000) + 0.5;

/** The screen's pixels to a cell of the map at which a level's land is the land the shader would draw: a fine cell two pixels broad. */
export const levelZoom = (level: number) => 2 ** (level + 1);

/** The level whose cells are one to two pixels broad at a zoom (pixels a cell of the map); 0: the map's own cells will do. */
export function levelFor(zoom: number): number {
  return Math.max(0, Math.min(LEVEL_MAX, Math.ceil(Math.log2(zoom)) - 1));
}

/** An octave of the pattern as a level holds it: its lattice's period round the map, where a place lies on it, and how strong it is (0: not held). */
function octave(i: number, level: number, W: number, seed: number) {
  const f = FREQ * 2 ** i;
  const P = Math.max(1, Math.floor(W * f + 0.5));
  return { P, scale: f32(P / W), off: f32(i * 17.31 + seed), weight: AMP * GAIN ** i * smoothstep(2.5, 7, levelZoom(level) / f) };
}

/** The most the pattern's octaves can lift or lower a place, as a share of the slope (each octave lies within ±0.5 of its weight). */
const REACH = (0.5 * AMP) / (1 - GAIN);

/**
 * The ground with the shore's fretting laid over it: `detail` the pattern there, `slope` the
 * ground's slope (m a cell of the map). The pattern fades out in deeper water, so steep undersea
 * slopes sprout no phantom coasts; and on land above where it could bring the sea, so it shapes
 * the shore alone and lays no bumps of its own on the slopes behind it (on a mountainside they
 * would be hundreds of metres). Where it could bring the sea it is whole: the shore it draws is
 * the shore the shader drew.
 */
function fretted(h: number, detail: number, slope: number, sea: number, cellM: number): number {
  const amp = slope * 1.3 * rugged(slope / cellM);
  const reach = REACH * amp;
  if (reach <= 0) return h;
  const near = h < sea ? 1 - smoothstep(15, 150, sea - h) : 1 - smoothstep(reach, 2 * reach, h - sea);
  return h + detail * amp * near;
}

/**
 * How rugged a shore is by how steep the land meets the sea there (rise to run): a gentle shore is
 * one the sea has laid itself, sand and mud drawn out along it in long smooth curves, and keeps a
 * third of the fretting; a steep one is rock the sea has broken, capes and coves and skerries, and
 * keeps all of it. (Fretted alike, every low shore was a maze of bays and islets a foot above the
 * water: seen by the users.)
 */
export function rugged(rise: number): number {
  return 0.35 + 0.65 * smoothstep(0.03, 0.15, rise);
}

/** Cubic B-spline weights of four cells in a row, and the weights of its slope. */
function weights(f: number, w: Float64Array, d: Float64Array, o: number) {
  const f2 = f * f;
  const f3 = f2 * f;
  w[o] = (1 - 3 * f + 3 * f2 - f3) / 6;
  w[o + 1] = (4 - 6 * f2 + 3 * f3) / 6;
  w[o + 2] = (1 + 3 * f + 3 * f2 - 3 * f3) / 6;
  w[o + 3] = f3 / 6;
  d[o] = -0.5 * (1 - f) * (1 - f);
  d[o + 1] = 1.5 * f2 - 2 * f;
  d[o + 2] = 0.5 + f - 1.5 * f2;
  d[o + 3] = 0.5 * f2;
}

/**
 * A tile of a level: the heights (m) of its FINE_TS × FINE_TS fine cells, row by row. Tile
 * (tx, ty) holds the fine cells from (tx, ty) × FINE_TS on.
 */
export function fineTile(world: FineWorld, level: number, tx: number, ty: number): Float32Array {
  const TS = FINE_TS;
  const n = 2 ** level;
  const xs = new Float64Array(TS);
  const ys = new Float64Array(TS);
  for (let i = 0; i < TS; i++) {
    xs[i] = (tx * TS + i + 0.5) / n;
    ys[i] = (ty * TS + i + 0.5) / n;
  }
  return fineGrid(world, level, xs, ys);
}

/**
 * The heights (m) a level gives a grid of places of the world: its columns at `xs` and its rows at
 * `ys` (cells of the map, rising), row by row. A level's tile is such a grid; so is a place's own
 * finer grid (see terrain/detail/v3.ts), which is so the land the map shows about it.
 */
export function fineGrid(world: FineWorld, level: number, xs: Float64Array, ys: Float64Array): Float32Array {
  const TW = xs.length;
  const TH = ys.length;
  const { W, sea, cellM } = world;

  // ---- the map's cells the grid's ground is drawn through, read once
  const wx0 = Math.floor(xs[0] - 0.5) - 1;
  const wy0 = Math.floor(ys[0] - 0.5) - 1;
  const wx1 = Math.floor(xs[TW - 1] - 0.5) + 2;
  const wy1 = Math.floor(ys[TH - 1] - 0.5) + 2;
  const ww = wx1 - wx0 + 1;
  const wh = wy1 - wy0 + 1;
  const win = new Float64Array(ww * wh);
  for (let j = 0; j < wh; j++) for (let i = 0; i < ww; i++) win[j * ww + i] = world.at(wx0 + i, wy0 + j);

  // ---- each column's four cells and weights
  const colI = new Int32Array(TW);
  const colW = new Float64Array(TW * 4);
  const colD = new Float64Array(TW * 4);
  for (let i = 0; i < TW; i++) {
    const x = xs[i];
    const u = x - 0.5;
    const iu = Math.floor(u);
    colI[i] = iu - 1 - wx0;
    weights(u - iu, colW, colD, i * 4);
  }

  // ---- the pattern's octaves this level holds: each one's lattice over the tile, and every column's place on it
  const octs: { grid: Float32Array; gw: number; lx0: number; ly0: number; ci: Int32Array; cu: Float64Array; weight: number; scale: number; off: number }[] = [];
  for (let o = 0; o < OCTAVES; o++) {
    const { P, scale, off, weight } = octave(o, level, W, world.seed);
    if (weight <= 0) break;
    const place = (v: number) => f32(f32(f32(v) * scale) + off);
    const lx0 = Math.floor(place(xs[0])) - 1;
    const lx1 = Math.floor(place(xs[TW - 1])) + 2;
    const ly0 = Math.floor(place(ys[0])) - 1;
    const ly1 = Math.floor(place(ys[TH - 1])) + 2;
    const gw = lx1 - lx0 + 1;
    const gh = ly1 - ly0 + 1;
    const grid = new Float32Array(gw * gh);
    for (let b = 0; b < gh; b++)
      for (let a = 0; a < gw; a++) {
        const lx = lx0 + a;
        grid[b * gw + a] = hash12(lx - P * Math.floor(lx / P), ly0 + b);
      }
    const ci = new Int32Array(TW);
    const cu = new Float64Array(TW);
    for (let i = 0; i < TW; i++) {
      const p = place(xs[i]);
      const ip = Math.floor(p);
      const fp = p - ip;
      ci[i] = ip - lx0;
      cu[i] = fp * fp * (3 - 2 * fp);
    }
    octs.push({ grid, gw, lx0, ly0, ci, cu, weight, scale, off });
  }

  // ---- row by row: the ground and its slope across the map's cells, then each column of it, and the pattern over it
  const out = new Float32Array(TW * TH);
  const rowW = new Float64Array(4);
  const rowD = new Float64Array(4);
  const acrossV = new Float64Array(ww);
  const acrossD = new Float64Array(ww);
  const detail = new Float64Array(TW);
  for (let j = 0; j < TH; j++) {
    const y = ys[j];
    const v = y - 0.5;
    const iv = Math.floor(v);
    weights(v - iv, rowW, rowD, 0);
    const r0 = (iv - 1 - wy0) * ww;
    for (let i = 0; i < ww; i++) {
      const a = win[r0 + i];
      const b = win[r0 + ww + i];
      const c = win[r0 + 2 * ww + i];
      const d = win[r0 + 3 * ww + i];
      acrossV[i] = rowW[0] * a + rowW[1] * b + rowW[2] * c + rowW[3] * d;
      acrossD[i] = rowD[0] * a + rowD[1] * b + rowD[2] * c + rowD[3] * d;
    }
    detail.fill(0);
    for (const oc of octs) {
      const p = f32(f32(f32(y) * oc.scale) + oc.off);
      const ip = Math.floor(p);
      const fp = p - ip;
      const uy = fp * fp * (3 - 2 * fp);
      const g0 = (ip - oc.ly0) * oc.gw;
      const g1 = g0 + oc.gw;
      const { grid, ci, cu, weight } = oc;
      for (let i = 0; i < TW; i++) {
        const c = ci[i];
        const ux = cu[i];
        const top = grid[g0 + c] + (grid[g0 + c + 1] - grid[g0 + c]) * ux;
        const bottom = grid[g1 + c] + (grid[g1 + c + 1] - grid[g1 + c]) * ux;
        detail[i] += weight * (top + (bottom - top) * uy - 0.5);
      }
    }
    const o = j * TW;
    for (let i = 0; i < TW; i++) {
      const c = colI[i];
      const k = i * 4;
      const h = colW[k] * acrossV[c] + colW[k + 1] * acrossV[c + 1] + colW[k + 2] * acrossV[c + 2] + colW[k + 3] * acrossV[c + 3];
      const gx = colD[k] * acrossV[c] + colD[k + 1] * acrossV[c + 1] + colD[k + 2] * acrossV[c + 2] + colD[k + 3] * acrossV[c + 3];
      const gy = colW[k] * acrossD[c] + colW[k + 1] * acrossD[c + 1] + colW[k + 2] * acrossD[c + 2] + colW[k + 3] * acrossD[c + 3];
      out[o + i] = fretted(h, detail[i], Math.min(Math.sqrt(gx * gx + gy * gy), 3000), sea, cellM);
    }
  }
  return out;
}

/**
 * The height (m) a level gives a place of the world, worked out for that place alone: what a
 * tile holds at a fine cell's middle. Slow; for checking the tiles and for a single point.
 */
export function fineAt(world: FineWorld, level: number, x: number, y: number): number {
  const u = x - 0.5;
  const v = y - 0.5;
  const iu = Math.floor(u);
  const iv = Math.floor(v);
  const wx = new Float64Array(4);
  const dx = new Float64Array(4);
  const wy = new Float64Array(4);
  const dy = new Float64Array(4);
  weights(u - iu, wx, dx, 0);
  weights(v - iv, wy, dy, 0);
  let h = 0;
  let gx = 0;
  let gy = 0;
  for (let b = 0; b < 4; b++)
    for (let a = 0; a < 4; a++) {
      const c = world.at(iu + a - 1, iv + b - 1);
      h += wy[b] * wx[a] * c;
      gx += wy[b] * dx[a] * c;
      gy += dy[b] * wx[a] * c;
    }
  let detail = 0;
  for (let o = 0; o < OCTAVES; o++) {
    const { P, scale, off, weight } = octave(o, level, world.W, world.seed);
    if (weight <= 0) break;
    const px = f32(f32(f32(x) * scale) + off);
    const py = f32(f32(f32(y) * scale) + off);
    const ix = Math.floor(px);
    const iy = Math.floor(py);
    const fx = px - ix;
    const fy = py - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const at = (lx: number, ly: number) => f32(hash12(lx - P * Math.floor(lx / P), ly));
    const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * ux;
    const bottom = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * ux;
    detail += weight * (top + (bottom - top) * uy - 0.5);
  }
  return fretted(h, detail, Math.min(Math.sqrt(gx * gx + gy * gy), 3000), world.sea, world.cellM);
}
