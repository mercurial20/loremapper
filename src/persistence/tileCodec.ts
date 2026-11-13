import { deflateSync, inflateSync } from 'fflate';

/**
 * How a stored tile's bytes are packed. A record without one holds the tile's
 * bytes as they are (every map saved before encodings existed).
 * - `z`: the bytes deflated (for tiles of bytes: biomes, fog, water).
 * - `f32`: 32-bit floats, lossless: each value's bits told as the difference
 *   from what its left, upper and upper-left neighbours predict, then deflated.
 * - `cm`: heights rounded to the nearest centimetre, told the same way. Lossy
 *   by at most half a centimetre; used for the heights of detail areas only.
 */
export type TileEncoding = 'z' | 'f32' | 'cm';

const ENCODINGS: readonly TileEncoding[] = ['z', 'f32', 'cm'];

/** Whether this build reads tiles packed this way. */
export const knownEncoding = (enc: unknown): enc is TileEncoding => ENCODINGS.includes(enc as TileEncoding);

/** The largest height (m) held in whole centimetres by a 32-bit integer, with room to spare for the prediction. */
const CM_LIMIT = 1e7;

/**
 * Pack a tile for storage. `exact` keeps every bit; `cm` rounds 32-bit floats
 * to centimetres (falls back to exact when a value is not a finite height).
 */
export function encodeTile(arr: Float32Array | Uint8Array, mode: 'exact' | 'cm' = 'exact'): { enc: TileEncoding; data: ArrayBuffer } {
  if (arr instanceof Uint8Array) return { enc: 'z', data: deflate(arr) };
  const side = sideOf(arr.length);
  const v = new Int32Array(arr.length);
  if (mode === 'cm' && arr.every((h) => Number.isFinite(h) && Math.abs(h) < CM_LIMIT)) {
    for (let i = 0; i < arr.length; i++) v[i] = Math.round(arr[i] * 100);
    return { enc: 'cm', data: deflate(planes(predict(v, side))) };
  }
  // a float's bits as an integer that grows with the float, so that near values are near integers
  const bits = new Int32Array(arr.buffer, arr.byteOffset, arr.length);
  for (let i = 0; i < arr.length; i++) v[i] = bits[i] < 0 ? ~bits[i] ^ 0x80000000 : bits[i];
  return { enc: 'f32', data: deflate(planes(predict(v, side))) };
}

/** The tile's bytes as the editor holds them: from a record packed with `enc`, or kept as is without one. */
export function decodeTile(enc: TileEncoding | undefined, data: ArrayBuffer): ArrayBuffer {
  if (enc === undefined) return data;
  if (!knownEncoding(enc)) throw new Error(`This map was saved by a newer version of Loremapper (tile encoding “${String(enc)}”).`);
  const bytes = inflateSync(new Uint8Array(data));
  if (enc === 'z') return bytes.buffer.byteLength === bytes.byteLength ? (bytes.buffer as ArrayBuffer) : (bytes.slice().buffer as ArrayBuffer);
  const v = unpredict(unplanes(bytes), sideOf(bytes.length / 4));
  if (enc === 'cm') {
    const out = new Float32Array(v.length);
    for (let i = 0; i < v.length; i++) out[i] = v[i] / 100;
    return out.buffer;
  }
  for (let i = 0; i < v.length; i++) v[i] = v[i] < 0 ? ~(v[i] ^ 0x80000000) : v[i];
  return v.buffer;
}

function deflate(bytes: Uint8Array): ArrayBuffer {
  const out = deflateSync(bytes, { level: 6 });
  return out.buffer.byteLength === out.byteLength ? (out.buffer as ArrayBuffer) : (out.slice().buffer as ArrayBuffer);
}

function sideOf(n: number): number {
  const side = Math.round(Math.sqrt(n));
  if (side * side !== n) throw new Error(`A tile of ${n} values is not square`);
  return side;
}

/**
 * Each value minus what its neighbours predict (left + upper − upper-left; the
 * left one on the first row, the upper one in the first column), wrapping
 * around as 32-bit integers, then folded so that small differences of either
 * sign are small numbers. Exactly undone by `unpredict`.
 */
function predict(v: Int32Array, side: number): Uint32Array {
  const out = new Uint32Array(v.length);
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const k = y * side + x;
      const p = guess(v, side, x, y, k);
      const d = (v[k] - p) | 0;
      out[k] = (d << 1) ^ (d >> 31);
    }
  return out;
}

function unpredict(r: Uint32Array, side: number): Int32Array<ArrayBuffer> {
  const v = new Int32Array(r.length);
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const k = y * side + x;
      const d = (r[k] >>> 1) ^ -(r[k] & 1);
      v[k] = (guess(v, side, x, y, k) + d) | 0;
    }
  return v;
}

function guess(v: Int32Array, side: number, x: number, y: number, k: number): number {
  if (y === 0) return x === 0 ? 0 : v[k - 1];
  if (x === 0) return v[k - side];
  return (v[k - 1] + v[k - side] - v[k - side - 1]) | 0;
}

/** The four bytes of each value split into four planes: the high bytes of small numbers are a long run of zeros. */
function planes(u: Uint32Array): Uint8Array {
  const n = u.length;
  const out = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const w = u[i];
    out[i] = w & 255;
    out[n + i] = (w >>> 8) & 255;
    out[2 * n + i] = (w >>> 16) & 255;
    out[3 * n + i] = w >>> 24;
  }
  return out;
}

function unplanes(b: Uint8Array): Uint32Array {
  const n = b.length / 4;
  const out = new Uint32Array(n);
  for (let i = 0; i < n; i++) out[i] = (b[i] | (b[n + i] << 8) | (b[2 * n + i] << 16) | (b[3 * n + i] << 24)) >>> 0;
  return out;
}

/**
 * Pre-compression transform for 32-bit tiles in a project file: XOR each
 * value's bits with its left neighbour's (smooth terrain → mostly zero high
 * bits), then split the bytes into planes. Lossless; typically halves the
 * deflated size. (The project file keeps this transform: files already made
 * are read with `unshuffleBytes`.)
 */
export function shuffleBytes(src: Uint8Array, size: number): Uint8Array {
  const n = src.length / size;
  let data = src;
  if (size === 4) {
    const u = new Uint32Array(src.buffer.slice(src.byteOffset, src.byteOffset + src.byteLength));
    for (let i = n - 1; i > 0; i--) u[i] ^= u[i - 1];
    data = new Uint8Array(u.buffer);
  }
  const out = new Uint8Array(src.length);
  for (let b = 0; b < size; b++) for (let i = 0; i < n; i++) out[b * n + i] = data[i * size + b];
  return out;
}

export function unshuffleBytes(src: Uint8Array, size: number): Uint8Array {
  const n = src.length / size;
  const out = new Uint8Array(src.length);
  for (let b = 0; b < size; b++) for (let i = 0; i < n; i++) out[i * size + b] = src[b * n + i];
  if (size === 4) {
    const u = new Uint32Array(out.buffer);
    for (let i = 1; i < n; i++) u[i] ^= u[i - 1];
  }
  return out;
}
