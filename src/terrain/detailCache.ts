import { LITTLE_MEMORY } from '../device';

/** Shared by regenerable height tiles and off-screen textures. A stroke, history
 * and the textures currently on screen must never be reclaimed by the cache. */
export class DetailCache {
  private entries = new Map<object, { bytes: number; discard: () => void }>();
  private limit: number;
  bytes = 0;

  constructor(bytes: number) {
    this.limit = bytes;
  }

  resize(bytes: number) {
    this.limit = Math.max(0, bytes);
    while (this.bytes > this.limit) {
      const key = this.entries.keys().next().value!;
      const entry = this.entries.get(key)!;
      this.release(key);
      entry.discard();
    }
  }

  keep(key: object, bytes: number, discard: () => void) {
    this.release(key);
    this.entries.set(key, { bytes, discard });
    this.bytes += bytes;
    this.resize(this.limit);
  }

  release(key: object) {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.entries.delete(key);
    this.bytes -= entry.bytes;
  }
}

export const CACHE_SIZES = [128, 256, 512, 1024] as const;
/** (the least of the sizes on a phone or a tablet: see device.ts) */
export const DEFAULT_CACHE = LITTLE_MEMORY ? 128 : 256;
export const detailCache = new DetailCache(DEFAULT_CACHE * 1024 ** 2);

/** Values are private to one grid. Keep the per-grid ordering as well as the
 * shared order, so one large place cannot displace all its neighbours. */
export class HeightCache<K> extends Map<K, Float32Array> {
  override set(key: K, tile: Float32Array) {
    this.delete(key);
    super.set(key, tile);
    detailCache.keep(tile, tile.byteLength, () => super.delete(key));
    return this;
  }

  override delete(key: K) {
    const old = this.get(key);
    if (old) detailCache.release(old);
    return super.delete(key);
  }

  override clear() {
    for (const tile of this.values()) detailCache.release(tile);
    super.clear();
  }
}
