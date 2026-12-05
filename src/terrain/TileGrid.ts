export type RasterArray = Float32Array | Uint8Array;

/**
 * Sparse tiled raster. Only tiles that have been written are allocated;
 * everything else reads as `defaultValue`. Horizontal coordinates wrap
 * (the planet is a cylinder in equirectangular space); vertical clamp.
 */
export class TileGrid<T extends RasterArray> {
  readonly W: number;
  readonly H: number;
  readonly TS: number;
  readonly NX: number;
  readonly NY: number;
  readonly channels: number;
  /** World cells per grid cell (2 = half resolution). */
  readonly scale: number;
  readonly tiles = new Map<number, T>();
  defaultValue: number;
  private readonly make: (n: number) => T;

  /** x wraps around (planets); otherwise it clamps to the edge (flat maps). */
  readonly wrap: boolean;
  /**
   * Set, a tile that is not held is made when it is first asked for (`get`, `sample`, `row`,
   * `tileAt`, `ensureTile`): what the grid holds is then a function of the place, worked out
   * tile by tile where it is looked at, and a tile let go of (`forget`) comes back the same.
   * Null from it: the tile holds the default alone, and is not asked for again. The fine grid of
   * a detail place is such a grid (see AreaLand): a place of kilometres with a cell of a metre
   * is never held whole. Code that reads `tiles` itself sees only what is held.
   */
  source: ((tx: number, ty: number) => T | null) | null = null;
  /** Tiles the source gave as the default alone. */
  private readonly bare = new Set<number>();

  constructor(W: number, H: number, TS: number, channels: number, make: (n: number) => T, defaultValue: number, scale = 1, wrap = true) {
    this.scale = scale;
    this.wrap = wrap;
    this.W = W;
    this.H = H;
    this.TS = TS;
    this.NX = Math.ceil(W / TS);
    this.NY = Math.ceil(H / TS);
    this.channels = channels;
    this.make = make;
    this.defaultValue = defaultValue;
  }

  get tileCount() {
    return this.NX * this.NY;
  }

  key(tx: number, ty: number): number {
    return ty * this.NX + tx;
  }

  tileXY(key: number): [number, number] {
    return [key % this.NX, Math.floor(key / this.NX)];
  }

  wrapTileX(tx: number): number {
    if (!this.wrap) return tx < 0 ? 0 : tx >= this.NX ? this.NX - 1 : tx;
    return ((tx % this.NX) + this.NX) % this.NX;
  }

  getTile(tx: number, ty: number): T | undefined {
    return this.tiles.get(this.key(tx, ty));
  }

  /** A tile asked of the source (see `source`): held from now on, or known to be the default's. */
  private pull(k: number): T | undefined {
    if (this.bare.has(k)) return undefined;
    const t = this.source!(k % this.NX, Math.floor(k / this.NX));
    if (t) this.tiles.set(k, t);
    else this.bare.add(k);
    return t ?? undefined;
  }

  /** The tile as it is held, or as the source makes it (none: it is the default's). */
  tileAt(tx: number, ty: number): T | undefined {
    const k = this.key(tx, ty);
    return this.tiles.get(k) ?? (this.source ? this.pull(k) : undefined);
  }

  /** Whether the tile is held, or is known to be the default's (with a source: nothing is to be made for it). */
  made(tx: number, ty: number): boolean {
    const k = this.key(tx, ty);
    return this.tiles.has(k) || this.bare.has(k);
  }

  /** Let go of a tile (with a source it is made again when next asked for). */
  forget(tx: number, ty: number) {
    const k = this.key(tx, ty);
    this.tiles.delete(k);
    this.bare.delete(k);
  }

  /** Let go of the tiles `keep` does not hold. */
  forgetBut(keep: (tx: number, ty: number) => boolean) {
    for (const k of [...this.tiles.keys(), ...this.bare]) {
      const tx = k % this.NX;
      const ty = Math.floor(k / this.NX);
      if (keep(tx, ty)) continue;
      this.tiles.delete(k);
      this.bare.delete(k);
    }
  }

  /** Let go of every tile. */
  forgetAll() {
    this.tiles.clear();
    this.bare.clear();
  }

  newTileData(): T {
    const arr = this.make(this.TS * this.TS * this.channels);
    if (this.defaultValue !== 0) arr.fill(this.defaultValue);
    return arr;
  }

  ensureTile(tx: number, ty: number): T {
    const k = this.key(tx, ty);
    let t = this.tiles.get(k);
    if (!t && this.source) {
      t = this.pull(k);
      // (written to from now on: no longer the default's alone)
      this.bare.delete(k);
    }
    if (!t) {
      t = this.newTileData();
      this.tiles.set(k, t);
    }
    return t;
  }

  /** Read cell (x, y) channel c. x wraps (or clamps on flat maps), y clamps. Integer coordinates. */
  get(x: number, y: number, c = 0): number {
    if (y < 0) y = 0;
    else if (y >= this.H) y = this.H - 1;
    if (this.wrap) {
      x %= this.W;
      if (x < 0) x += this.W;
    } else if (x < 0) x = 0;
    else if (x >= this.W) x = this.W - 1;
    const TS = this.TS;
    const tx = (x / TS) | 0;
    const ty = (y / TS) | 0;
    const k = ty * this.NX + tx;
    const t = this.tiles.get(k) ?? (this.source ? this.pull(k) : undefined);
    if (!t) return this.defaultValue;
    return t[((y - ty * TS) * TS + (x - tx * TS)) * this.channels + c];
  }

  /** A whole row of cells (the first channel), copied into `out` (W long): far quicker than `get` cell by cell. */
  row(y: number, out: Float32Array) {
    const { TS, NX, W, channels } = this;
    if (y < 0) y = 0;
    else if (y >= this.H) y = this.H - 1;
    const ty = (y / TS) | 0;
    const from = (y - ty * TS) * TS;
    for (let tx = 0; tx < NX; tx++) {
      const x0 = tx * TS;
      const n = Math.min(TS, W - x0);
      const t = this.tiles.get(ty * NX + tx) ?? (this.source ? this.pull(ty * NX + tx) : undefined);
      if (!t) out.fill(this.defaultValue, x0, x0 + n);
      else if (channels === 1) out.set(t.subarray(from, from + n), x0);
      else for (let i = 0; i < n; i++) out[x0 + i] = t[(from + i) * channels];
    }
  }

  /** Bilinear sample at continuous world position; cell centres sit at i + 0.5. */
  sample(x: number, y: number, c = 0): number {
    const u = x - 0.5;
    const v = y - 0.5;
    const x0 = Math.floor(u);
    const y0 = Math.floor(v);
    const fx = u - x0;
    const fy = v - y0;
    const a = this.get(x0, y0, c);
    const b = this.get(x0 + 1, y0, c);
    const d = this.get(x0, y0 + 1, c);
    const e = this.get(x0 + 1, y0 + 1, c);
    return (a + (b - a) * fx) * (1 - fy) + (d + (e - d) * fx) * fy;
  }

  /** Is every value of this tile equal to the default? */
  isTileDefault(data: T): boolean {
    const d = this.defaultValue;
    for (let i = 0; i < data.length; i++) if (data[i] !== d) return false;
    return true;
  }

  clear(defaultValue = this.defaultValue) {
    this.tiles.clear();
    this.bare.clear();
    this.defaultValue = defaultValue;
  }

  /** Copy a W×H full-resolution array into tiles, skipping tiles that equal the default. */
  loadFull(full: ArrayLike<number>) {
    this.tiles.clear();
    const { TS, NX, NY, W, H, channels } = this;
    for (let ty = 0; ty < NY; ty++) {
      for (let tx = 0; tx < NX; tx++) {
        const t = this.make(TS * TS * channels);
        if (this.defaultValue !== 0) t.fill(this.defaultValue);
        for (let j = 0; j < TS; j++) {
          const y = ty * TS + j;
          if (y >= H) break;
          for (let i = 0; i < TS; i++) {
            const x = tx * TS + i;
            if (x >= W) break;
            const src = (y * W + x) * channels;
            const dst = (j * TS + i) * channels;
            for (let c = 0; c < channels; c++) t[dst + c] = full[src + c];
          }
        }
        if (!this.isTileDefault(t)) this.tiles.set(ty * NX + tx, t);
      }
    }
  }

  /** Flatten into a full W×H array (for exports). */
  toFull<A extends RasterArray>(make: (n: number) => A): A {
    const { TS, NX, W, H, channels } = this;
    const out = make(W * H * channels);
    if (this.defaultValue !== 0) out.fill(this.defaultValue);
    for (const [k, t] of this.tiles) {
      const tx = k % NX;
      const ty = Math.floor(k / NX);
      for (let j = 0; j < TS; j++) {
        const y = ty * TS + j;
        if (y >= H) break;
        const rowLen = Math.min(TS, W - tx * TS) * channels;
        const src = j * TS * channels;
        out.set(t.subarray(src, src + rowLen), (y * W + tx * TS) * channels);
      }
    }
    return out;
  }
}
