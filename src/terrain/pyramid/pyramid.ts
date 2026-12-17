import { HeightCache } from '../detailCache';
import { FINE_TS, fineTile, type FineWorld } from './shore';

/*
 * A map's fine land, kept tile by tile (see shore.ts for what a tile holds). Tiles are worked out
 * when asked for and kept while there is room: the least lately used go first. Nothing here is
 * stored with the map: a tile dropped is worked out again, the same.
 */

/** A tile's cell where there is no tile: far under any land. */
export const NO_LAND = -1e9;

/** The fine cells a window holds: tiles (tx0, ty0) … (tx1, ty1) of a level, laid side by side; NO_LAND where a tile is not made yet. */
export interface FineWindow {
  level: number;
  tx0: number;
  ty0: number;
  /** Its size, fine cells. */
  w: number;
  h: number;
  data: Float32Array;
  /** Whether every tile of it is made. */
  whole: boolean;
}

export class Pyramid {
  private tiles = new HeightCache<string>();
  /** How many tiles were made, and the time they took, ms. */
  made = 0;
  time = 0;

  private world: () => FineWorld;
  private most: number;

  /** `world`: the map as it is now (asked at each tile made); `most`: how many tiles are kept. */
  constructor(world: () => FineWorld, most = 96) {
    this.world = world;
    this.most = most;
  }

  private key = (level: number, tx: number, ty: number) => `${level}/${tx}/${ty}`;

  get count() {
    return this.tiles.size;
  }

  /** The bytes the kept tiles take. */
  get bytes() {
    return this.tiles.size * FINE_TS * FINE_TS * 4;
  }

  /** A tile, if it is made (and it counts as used). */
  tile(level: number, tx: number, ty: number): Float32Array | undefined {
    const k = this.key(level, tx, ty);
    const t = this.tiles.get(k);
    if (t) {
      this.tiles.delete(k);
      this.tiles.set(k, t);
    }
    return t;
  }

  has(level: number, tx: number, ty: number): boolean {
    return this.tiles.has(this.key(level, tx, ty));
  }

  /** A tile, made now if it is not. */
  make(level: number, tx: number, ty: number): Float32Array {
    const had = this.tile(level, tx, ty);
    if (had) return had;
    const t0 = performance.now();
    const t = fineTile(this.world(), level, tx, ty);
    this.time += performance.now() - t0;
    this.made++;
    this.tiles.set(this.key(level, tx, ty), t);
    while (this.tiles.size > this.most) this.tiles.delete(this.tiles.keys().next().value as string);
    return t;
  }

  /**
   * The map's cells changed in a rectangle (cells of the map; null: everywhere, or the sea's level
   * or the seed changed): the tiles drawn through them are dropped, to be made again.
   */
  drop(rect: { x0: number; y0: number; x1: number; y1: number } | null) {
    if (!rect) {
      this.tiles.clear();
      return;
    }
    for (const k of [...this.tiles.keys()]) {
      const [level, tx, ty] = k.split('/').map(Number);
      const span = FINE_TS / 2 ** level;
      // (a tile's ground is drawn through the map's cells two beyond its own)
      if (tx * span - 3 <= rect.x1 + 1 && (tx + 1) * span + 3 >= rect.x0 && ty * span - 3 <= rect.y1 + 1 && (ty + 1) * span + 3 >= rect.y0) this.tiles.delete(k);
    }
  }

  /** A fine cell's height, m; undefined where its tile is not made. */
  private cell(level: number, i: number, j: number): number | undefined {
    const tx = Math.floor(i / FINE_TS);
    const ty = Math.floor(j / FINE_TS);
    const t = this.tiles.get(this.key(level, tx, ty));
    return t ? t[(j - ty * FINE_TS) * FINE_TS + (i - tx * FINE_TS)] : undefined;
  }

  /**
   * The land's height (m) at a place of the world (cells of the map), as a level holds it: a
   * cubic B-spline through its fine cells, which is how the map draws it. Null where a tile it
   * needs is not made.
   */
  heightAt(level: number, x: number, y: number): number | null {
    const n = 2 ** level;
    const u = x * n - 0.5;
    const v = y * n - 0.5;
    const i = Math.floor(u);
    const j = Math.floor(v);
    const fx = u - i;
    const fy = v - j;
    const w = (f: number) => [(1 - 3 * f + 3 * f * f - f * f * f) / 6, (4 - 6 * f * f + 3 * f * f * f) / 6, (1 + 3 * f + 3 * f * f - 3 * f * f * f) / 6, (f * f * f) / 6];
    const wx = w(fx);
    const wy = w(fy);
    let sum = 0;
    for (let b = 0; b < 4; b++) {
      let row = 0;
      for (let a = 0; a < 4; a++) {
        const c = this.cell(level, i + a - 1, j + b - 1);
        if (c === undefined) return null;
        row += wx[a] * c;
      }
      sum += wy[b] * row;
    }
    return sum;
  }

  /** The tiles (tx0, ty0) … (tx1, ty1) of a level laid side by side, as the map's shader reads them. */
  window(level: number, tx0: number, ty0: number, tx1: number, ty1: number): FineWindow {
    const TS = FINE_TS;
    const w = (tx1 - tx0 + 1) * TS;
    const h = (ty1 - ty0 + 1) * TS;
    const data = new Float32Array(w * h).fill(NO_LAND);
    let whole = true;
    for (let ty = ty0; ty <= ty1; ty++)
      for (let tx = tx0; tx <= tx1; tx++) {
        const t = this.tiles.get(this.key(level, tx, ty));
        if (!t) {
          whole = false;
          continue;
        }
        const ox = (tx - tx0) * TS;
        const oy = (ty - ty0) * TS;
        for (let j = 0; j < TS; j++) data.set(t.subarray(j * TS, (j + 1) * TS), (oy + j) * w + ox);
      }
    return { level, tx0, ty0, w, h, data, whole };
  }
}
