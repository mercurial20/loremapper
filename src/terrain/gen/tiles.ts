/*
 * The same places of the real Earth, read at a map's own cells.
 *
 * The library of the Earth (earth.ts) holds it in cells of 4 km: enough to find the pieces a
 * map's land is laid of, and to cut the seams between them. The land itself, at cells of some
 * hundreds of metres, is read from open elevation tiles at those very places (Terrarium tiles of
 * the Terrain Tiles dataset on AWS Open Data: see public/relief/ATTRIBUTION.md), when the map is
 * made: the whole Earth so fine is no file a page can carry. Whoever runs the generator gives it
 * a way to fetch a tile (the app's worker: over the net; the rigs: from a folder on the disk).
 *
 * A cell's height is read as the judge's own real lands were cut: from the zoom whose pixel at
 * the piece's latitude is no coarser than the cell, between the four pixels about each point, the
 * cell being the mean of several points over its own ground. A cell is land if half of its ground
 * is, its height then the mean height of that land; a cell of sea holds its mean depth.
 */
import { bendOf, placeAt, type Earth, type Place } from './earth';

/** Where a tile is fetched from (the same store under two names, a tile always under the same one: a browser reads only so many files at a time from one name). */
export const tileUrl = (z: number, x: number, y: number) => `https://${(x + y) & 1 ? 's3.amazonaws.com/elevation-tiles-prod' : 'elevation-tiles-prod.s3.amazonaws.com'}/terrarium/${z}/${x}/${y}.png`;

/** A tile's heights, m: 256 rows of 256. */
export type Tile = Float32Array;
/** A way to have a tile: undefined where it cannot be had. */
export type TileFetch = (z: number, x: number, y: number) => Promise<Tile | undefined>;

function chunksOf(buf: Uint8Array): { w: number; h: number; data: Uint8Array } {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let i = 8;
  let w = 0;
  let h = 0;
  const parts: Uint8Array[] = [];
  let size = 0;
  while (i + 8 <= buf.length) {
    const n = view.getUint32(i);
    const type = String.fromCharCode(buf[i + 4], buf[i + 5], buf[i + 6], buf[i + 7]);
    if (type === 'IHDR') {
      w = view.getUint32(i + 8);
      h = view.getUint32(i + 12);
      if (buf[i + 16] !== 8 || buf[i + 17] !== 2 || buf[i + 20] !== 0) throw new Error('a tile of an unexpected kind');
    } else if (type === 'IDAT') {
      parts.push(buf.subarray(i + 8, i + 8 + n));
      size += n;
    }
    i += 12 + n;
  }
  const data = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    data.set(p, at);
    at += p.length;
  }
  return { w, h, data };
}

/** The heights a tile's unpacked lines hold (an 8-bit RGB PNG's: each line with the filter it was packed by). */
function heightsOf(raw: Uint8Array, w: number, h: number): Tile {
  const stride = w * 3;
  const out = new Float32Array(w * h);
  let prev = new Uint8Array(stride);
  let line = new Uint8Array(stride);
  let p = 0;
  for (let y = 0; y < h; y++) {
    const f = raw[p++];
    for (let x = 0; x < stride; x++) {
      const v = raw[p + x];
      const a = x >= 3 ? line[x - 3] : 0;
      const b = prev[x];
      if (f === 0) line[x] = v;
      else if (f === 1) line[x] = (v + a) & 255;
      else if (f === 2) line[x] = (v + b) & 255;
      else if (f === 3) line[x] = (v + ((a + b) >> 1)) & 255;
      else {
        const c = x >= 3 ? prev[x - 3] : 0;
        const pa = Math.abs(b - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + b - 2 * c);
        line[x] = (v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
      }
    }
    p += stride;
    for (let x = 0; x < w; x++) out[y * w + x] = line[x * 3] * 256 + line[x * 3 + 1] + line[x * 3 + 2] / 256 - 32768;
    const t = prev;
    prev = line;
    line = t;
  }
  return out;
}

/** A tile's heights from its file. */
export async function decodeTile(file: ArrayBuffer): Promise<Tile> {
  const { w, h, data } = chunksOf(new Uint8Array(file));
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'));
  return heightsOf(new Uint8Array(await new Response(stream).arrayBuffer()), w, h);
}

/** The same, at once, where there is a way to unpack at once (Node's). */
export function decodeTileWith(file: Uint8Array, unpack: (bytes: Uint8Array) => Uint8Array): Tile {
  const { w, h, data } = chunksOf(file);
  return heightsOf(unpack(data), w, h);
}

/**
 * Cells of a piece to be read: a rectangle of `w` × `h` cells of `cellKm`, the middle of its
 * first cell at (`x0`, `y0`) km from the piece's own middle as the map shows it; of each row the
 * cells from `spans[2 j]` up to `spans[2 j + 1]`.
 */
export interface Job {
  place: Place;
  /** How far from its middle the piece is ever read, km (its bending reaches so far). */
  reachKm: number;
  cellKm: number;
  x0: number;
  y0: number;
  w: number;
  h: number;
  spans: Int32Array;
}

/** A tile's pixel is read between points this many cells apart, where each point's place on the Earth is worked out in full. */
const NODE = 8;

interface Frame {
  z: number;
  /** Points a side of each cell. */
  ss: number;
  ni: number;
  nj: number;
  /** The tiles' pixel coordinates at each node. */
  px: Float64Array;
  py: Float64Array;
}

function frameOf(e: Earth, job: Job): Frame {
  const cos = Math.cos((job.place.lat * Math.PI) / 180);
  const z = Math.max(0, Math.min(12, Math.ceil(Math.log2((156543.03 * cos) / (job.cellKm * 1000)))));
  const f = (job.cellKm * 1000) / ((156543.03 * cos) / 2 ** z);
  const ss = Math.max(2, Math.ceil(1.5 * f));
  const world = 256 * 2 ** z;
  const ni = Math.ceil((job.w + 1) / NODE) + 1;
  const nj = Math.ceil((job.h + 1) / NODE) + 1;
  const px = new Float64Array(ni * nj);
  const py = new Float64Array(ni * nj);
  const bend = bendOf(job.place.bend, job.reachKm);
  const at = new Float64Array(2);
  for (let J = 0; J < nj; J++)
    for (let I = 0; I < ni; I++) {
      // (a node: a cell's width before the first cell's middle, then every NODE cells)
      placeAt(e, job.place, bend, job.x0 + (I * NODE - 1) * job.cellKm, job.y0 + (J * NODE - 1) * job.cellKm, at);
      const fi = (Math.max(-85, Math.min(85, at[0])) * Math.PI) / 180;
      px[J * ni + I] = ((at[1] + 180) / 360) * world - 0.5;
      py[J * ni + I] = ((1 - Math.log(Math.tan(fi) + 1 / Math.cos(fi)) / Math.PI) / 2) * world - 0.5;
    }
  return { z, ss, ni, nj, px, py };
}

/** The tiles a job is read from: [z, x, y] each. */
export function jobTiles(e: Earth, job: Job): [number, number, number][] {
  const F = frameOf(e, job);
  const n = 2 ** F.z;
  const keys = new Set<number>();
  for (let J = 0; J + 1 < F.nj; J++) {
    // (the rows of cells between this row of nodes and the next: what of them is to be read)
    let from = Infinity;
    let to = -Infinity;
    for (let j = Math.max(0, J * NODE - 2); j < Math.min(job.h, (J + 1) * NODE + 1); j++) {
      if (job.spans[2 * j + 1] <= job.spans[2 * j]) continue;
      from = Math.min(from, job.spans[2 * j]);
      to = Math.max(to, job.spans[2 * j + 1]);
    }
    if (to <= from) continue;
    for (let I = Math.max(0, Math.floor(from / NODE)); I + 1 < F.ni && I * NODE - 1 <= to; I++) {
      let xa = Infinity;
      let xb = -Infinity;
      let ya = Infinity;
      let yb = -Infinity;
      for (let q = 0; q < 4; q++) {
        const k = (J + (q >> 1)) * F.ni + I + (q & 1);
        xa = Math.min(xa, F.px[k]);
        xb = Math.max(xb, F.px[k]);
        ya = Math.min(ya, F.py[k]);
        yb = Math.max(yb, F.py[k]);
      }
      for (let ty = Math.floor((ya - 1) / 256); ty <= Math.floor((yb + 2) / 256); ty++)
        for (let tx = Math.floor((xa - 1) / 256); tx <= Math.floor((xb + 2) / 256); tx++) if (ty >= 0 && ty < n) keys.add(ty * n + (((tx % n) + n) % n));
    }
  }
  return [...keys].sort((a, b) => a - b).map((k) => [F.z, k % n, Math.floor(k / n)]);
}

/**
 * The cells of a job read from its tiles (`tile`: one of those `jobTiles` names). The cells not
 * asked for: NaN. Throws if a tile is not there.
 */
export function readJob(e: Earth, job: Job, tile: (z: number, x: number, y: number) => Tile | undefined): Float32Array {
  const F = frameOf(e, job);
  const n = 2 ** F.z;
  const out = new Float32Array(job.w * job.h).fill(NaN);
  let lastKey = -1;
  let last: Tile | null = null;
  const pixel = (i: number, j: number) => {
    const ty = Math.max(0, Math.min(n - 1, j >> 8));
    const key = ty * n + ((((i >> 8) % n) + n) % n);
    if (key !== lastKey) {
      const t = tile(F.z, key % n, ty);
      if (!t) throw new Error(`no tile ${F.z}/${key % n}/${ty}`);
      last = t;
      lastKey = key;
    }
    return last![((j & 255) << 8) | (i & 255)];
  };
  const ss = F.ss;
  const rowX = new Float64Array(F.ni);
  const rowY = new Float64Array(F.ni);
  const land = new Float32Array(job.w);
  const count = new Uint8Array(job.w);
  const sea = new Float32Array(job.w);
  for (let j = 0; j < job.h; j++) {
    const i0 = job.spans[2 * j];
    const i1 = job.spans[2 * j + 1];
    if (i1 <= i0) continue;
    land.fill(0, i0, i1);
    sea.fill(0, i0, i1);
    count.fill(0, i0, i1);
    for (let b = 0; b < ss; b++) {
      const v = (j + (b + 0.5) / ss - 0.5 + 1) / NODE;
      const J = Math.min(F.nj - 2, Math.floor(v));
      const tj = v - J;
      for (let I = 0; I < F.ni; I++) {
        rowX[I] = F.px[J * F.ni + I] * (1 - tj) + F.px[(J + 1) * F.ni + I] * tj;
        rowY[I] = F.py[J * F.ni + I] * (1 - tj) + F.py[(J + 1) * F.ni + I] * tj;
      }
      for (let i = i0; i < i1; i++)
        for (let a = 0; a < ss; a++) {
          const u = (i + (a + 0.5) / ss - 0.5 + 1) / NODE;
          const I = Math.min(F.ni - 2, Math.floor(u));
          const ti = u - I;
          const x = rowX[I] + (rowX[I + 1] - rowX[I]) * ti;
          const y = rowY[I] + (rowY[I + 1] - rowY[I]) * ti;
          const xi = Math.floor(x);
          const yi = Math.floor(y);
          const fx = x - xi;
          const fy = y - yi;
          const h = (pixel(xi, yi) * (1 - fx) + pixel(xi + 1, yi) * fx) * (1 - fy) + (pixel(xi, yi + 1) * (1 - fx) + pixel(xi + 1, yi + 1) * fx) * fy;
          if (h > 0) {
            land[i] += h;
            count[i]++;
          } else sea[i] += h;
        }
    }
    const all = ss * ss;
    for (let i = i0; i < i1; i++) out[j * job.w + i] = 2 * count[i] >= all ? Math.max(0.01, land[i] / count[i]) : Math.min(-0.01, sea[i] / (all - count[i]));
  }
  return out;
}

/**
 * The tiles' false cells mended, as the library of real land has them mended (and the judge's own
 * real lands): a cell 600 m and more off the middle height of the ground within 1.75 km, with no
 * more than a fifth of that ground as far off it, is given that height.
 */
export function despike(h: Float32Array, w: number, hh: number, cellKm: number): number {
  const cellM = cellKm * 1000;
  let mended = 0;
  const R = Math.max(3, Math.round(1750 / cellM));
  const far = Math.max(1, Math.round(500 / cellM));
  const side = 2 * R + 1;
  const near = new Float32Array(side * side);
  const src = Float32Array.from(h);
  const off = (v: number, k: number) => {
    const o = src[k];
    return o === o && Math.abs(v - o) >= 250;
  };
  for (let j = 0; j < hh; j++)
    for (let i = 0; i < w; i++) {
      const v = src[j * w + i];
      if (v !== v) continue;
      // (a quick look first: nothing to mend where a cell is near the ground a little way off)
      if (!off(v, j * w + Math.max(0, i - far)) && !off(v, j * w + Math.min(w - 1, i + far)) && !off(v, Math.max(0, j - far) * w + i) && !off(v, Math.min(hh - 1, j + far) * w + i)) continue;
      let m = 0;
      for (let b = -R; b <= R; b++)
        for (let a = -R; a <= R; a++) {
          const o = src[Math.min(hh - 1, Math.max(0, j + b)) * w + Math.min(w - 1, Math.max(0, i + a))];
          if (o === o) near[m++] = o;
        }
      if (m < (side * side) / 2) continue;
      const mid = near.subarray(0, m).slice().sort()[m >> 1];
      if (Math.abs(v - mid) < 600) continue;
      let out = 0;
      for (let k = 0; k < m; k++) if (Math.abs(near[k] - mid) > 300) out++;
      if (out > 0.2 * m) continue;
      h[j * w + i] = mid;
      mended++;
    }
  return mended;
}

/** How many tiles are fetched at a time. */
const AT_ONCE = 16;

/**
 * Every job read: each from its own tiles, fetched as it comes (and let go after: a map's tiles
 * together are hundreds of MB unpacked). Undefined if a tile cannot be had.
 */
export async function readJobs(e: Earth, jobs: Job[], fetchTile: TileFetch, onProgress?: (done: number) => void): Promise<Float32Array[] | undefined> {
  const lists = jobs.map((job) => jobTiles(e, job));
  const total = lists.reduce((a, l) => a + l.length, 0);
  let done = 0;
  const out: Float32Array[] = [];
  for (let k = 0; k < jobs.length; k++) {
    const tiles = new Map<number, Tile>();
    const list = lists[k];
    let failed = false;
    for (let i = 0; i < list.length && !failed; i += AT_ONCE)
      await Promise.all(
        list.slice(i, i + AT_ONCE).map(async ([z, x, y]) => {
          const t = await fetchTile(z, x, y).catch(() => undefined);
          if (!t) failed = true;
          else tiles.set(y * 2 ** z + x, t);
          done++;
          onProgress?.(done / Math.max(1, total));
        }),
      );
    if (failed) return undefined;
    const cells = readJob(e, jobs[k], (z, x, y) => tiles.get(y * 2 ** z + x));
    despike(cells, jobs[k].w, jobs[k].h, jobs[k].cellKm);
    out.push(cells);
  }
  return out;
}
