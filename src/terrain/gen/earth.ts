/*
 * The Earth itself, as the generator reads it.
 *
 * No rule the generator knows makes land that passes for the Earth's beside it: not its fine
 * relief, not its broad forms, not its shores. So a map's land is laid from whole pieces of the
 * real Earth (see pieces.ts): the generator's own geography, from its plates and the map's
 * settings, says where land and sea lie and how high the land stands; pieces of the Earth that
 * fit that plan are found here, and sewn.
 *
 * The library (public/relief/earth.bin, built by scripts/build-earth-library.mjs) holds the Earth
 * between 72° N and 61.5° S in cells of 4 km: rows of equal height, each with as many cells as its
 * parallel is long. A cell of land holds its height, m (1 and up); a cell of sea its depth, below
 * zero; a cell of ground no land is taken from, 0.
 */
import { KNOWN_PLACES } from './knownPlaces';

export interface Earth {
  /** A cell's side on the ground, km. */
  cellKm: number;
  /** The Earth's radius, km. */
  earthKm: number;
  /** The latitude of the first row's upper edge, degrees; and how many degrees a row is. */
  latTop: number;
  dLat: number;
  rows: number;
  /** How many cells each row has, and where in `cells` it begins. */
  count: Int32Array;
  start: Int32Array;
  cells: Int16Array;
  /** (the Earth in coarser cells, each level's twice the one before: made when first asked for) */
  levels: (EarthLevel | null)[];
  /** (the pieces a map may take, by the pieces' size and the lot that turned them: kept from map to map) */
  kept: Map<string, Candidates>;
}

let library: Earth | null = null;
let later: (() => Earth) | null = null;

/**
 * The library the generator takes whole pieces of the Earth from (loaded once, where the
 * generator runs; without it a map's land is the generator's own). Or a way to read it, taken
 * when a map is first made.
 */
export const setEarth = (lib: Earth | (() => Earth) | null) => {
  library = typeof lib === 'function' ? null : lib;
  later = typeof lib === 'function' ? lib : null;
};
export const earth = () => {
  if (!library && later) {
    library = later();
    later = null;
  }
  return library;
};

interface Head {
  cellKm: number;
  earthKm: number;
  latTop: number;
  rows: number;
  cells: number;
  depthSteps: number;
  packed: number;
}

function headOf(buf: ArrayBuffer): { head: Head; base: number } {
  const len = new DataView(buf).getUint32(0, true);
  return { head: JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len))) as Head, base: 4 + len };
}

/** The library from its file's header and its cells, unpacked (see the builder for how they are packed). */
function earthOf(head: Head, bytes: Uint8Array): Earth {
  const dLat = (head.cellKm / head.earthKm) * (180 / Math.PI);
  const count = new Int32Array(head.rows);
  const start = new Int32Array(head.rows + 1);
  for (let r = 0; r < head.rows; r++) {
    const lat = head.latTop - (r + 0.5) * dLat;
    count[r] = Math.max(8, Math.round((2 * Math.PI * head.earthKm * Math.cos((lat * Math.PI) / 180)) / head.cellKm));
    start[r + 1] = start[r] + count[r];
  }
  const n = start[head.rows];
  if (n !== head.cells || bytes.length !== 2 * n) throw new Error('the library of the Earth is not whole');
  const cells = new Int16Array(n);
  for (let r = 0; r < head.rows; r++) {
    let v = 0;
    for (let k = start[r]; k < start[r + 1]; k++) {
      const z = bytes[k] | (bytes[n + k] << 8);
      v += z & 1 ? -((z + 1) >> 1) : z >> 1;
      // (the sea's depth is kept as a count of steps, `depthSteps` to the square root of a metre)
      cells[k] = v < 0 ? -Math.min(32000, Math.round((v / head.depthSteps) ** 2)) : v;
    }
  }
  return { cellKm: head.cellKm, earthKm: head.earthKm, latTop: head.latTop, dLat, rows: head.rows, count, start, cells, levels: [], kept: new Map() };
}

/** Read the library file. */
export async function parseEarth(buf: ArrayBuffer): Promise<Earth> {
  const { head, base } = headOf(buf);
  const stream = new Blob([new Uint8Array(buf, base, head.packed) as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return earthOf(head, new Uint8Array(await new Response(stream).arrayBuffer()));
}

/** The same, at once, where there is a way to unpack at once (Node's: for tests and scripts). */
export function parseEarthWith(buf: ArrayBuffer, unpack: (bytes: Uint8Array) => Uint8Array): Earth {
  const { head, base } = headOf(buf);
  return earthOf(head, unpack(new Uint8Array(buf, base, head.packed)));
}

/** The Earth's height at a point (degrees), m: read between the four cells about it; the sea below zero. */
export function earthAt(e: Earth, lat: number, lon: number): number {
  const fr = (e.latTop - lat) / e.dLat - 0.5;
  const r = fr <= 0 ? 0 : fr >= e.rows - 1 ? e.rows - 2 : Math.floor(fr);
  const fy = fr <= 0 ? 0 : fr >= e.rows - 1 ? 1 : fr - r;
  let turns = (lon + 180) / 360;
  turns -= Math.floor(turns);
  let top: number;
  let bottom: number;
  {
    const n = e.count[r];
    const u = turns * n - 0.5;
    const i = Math.floor(u);
    const fx = u - i;
    const a = e.start[r] + (i < 0 ? n - 1 : i);
    const b = e.start[r] + (i + 1 >= n ? 0 : i + 1);
    top = e.cells[a] * (1 - fx) + e.cells[b] * fx;
  }
  {
    const n = e.count[r + 1];
    const u = turns * n - 0.5;
    const i = Math.floor(u);
    const fx = u - i;
    const a = e.start[r + 1] + (i < 0 ? n - 1 : i);
    const b = e.start[r + 1] + (i + 1 >= n ? 0 : i + 1);
    bottom = e.cells[a] * (1 - fx) + e.cells[b] * fx;
  }
  return top * (1 - fy) + bottom * fy;
}

// ---- a piece of the Earth, and its own flat frame

/**
 * A piece of the Earth: the ground about a point, in a flat frame of its own, km from the point
 * (x to the right, y down), turned by `theta` against the compass (and `turn` quarter turns
 * more), mirrored or not; and drawn a little out of shape (`bend`: see `bendOf`), so that not
 * even a shore that somebody does know lies on a map line for line as on the Earth.
 */
export interface Place {
  /** Its middle, degrees. */
  lat: number;
  lon: number;
  /** How its frame is turned, radians. */
  theta: number;
  /** Quarter turns more, 0..3. */
  turn: number;
  mirror: boolean;
  /** The lot its bending is drawn by. */
  bend: number;
}

/** Where a point of the Earth's sphere lies, degrees, that is `east` and `north` km from a middle (azimuthal, true distances from the middle). */
export function groundAt(e: Earth, lat0: number, lon0: number, east: number, north: number, out: Float64Array): void {
  const rho = Math.hypot(east, north);
  if (rho < 1e-9) {
    out[0] = lat0;
    out[1] = lon0;
    return;
  }
  const c = rho / e.earthKm;
  const sc = Math.sin(c);
  const cc = Math.cos(c);
  const f0 = (lat0 * Math.PI) / 180;
  const s0 = Math.sin(f0);
  const c0 = Math.cos(f0);
  out[0] = (Math.asin(Math.max(-1, Math.min(1, cc * s0 + (north * sc * c0) / rho))) * 180) / Math.PI;
  out[1] = lon0 + (Math.atan2(east * sc, rho * c0 * cc - north * s0 * sc) * 180) / Math.PI;
}

/** Bending shifts are this great in the mean, km, and change over about twice `BEND_OVER_KM`. */
const BEND_KM = 8;
const BEND_OVER_KM = 70;

/**
 * A piece's bending: a field of shifts, smooth, that changes over some eighty km. Mild: no more
 * than the judge passes at every scale (a stronger redrawing of a place is told from the Earth at
 * once: measured), yet enough that no coast lies exactly as on the Earth.
 */
export interface Bend {
  /** Nodes a side; the frame's km to a node; the frame's coordinate of the first node. */
  n: number;
  over: number;
  from: number;
  dx: Float32Array;
  dy: Float32Array;
}

function hash4(a: number, b: number, c: number, d: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul(c + 0x165667b1, 0x27d4eb2f) ^ Math.imul(d + 0x2545f491, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** The bending of a piece that reaches `reachKm` from its middle each way. */
export function bendOf(seed: number, reachKm: number): Bend {
  const n = 2 * Math.ceil(reachKm / BEND_OVER_KM) + 4;
  const dx = new Float32Array(n * n);
  const dy = new Float32Array(n * n);
  // (a node's shift, each way: a bell-shaped lot; a smooth surface through the nodes has 0.48 of their spread)
  const size = BEND_KM / 0.479;
  // (a node's lot is by its place about the piece's middle, so a piece is bent alike however far it is read)
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const bell = (c: number) => (hash4(seed, i - n / 2, j - n / 2, 4 * c) + hash4(seed, i - n / 2, j - n / 2, 4 * c + 1) + hash4(seed, i - n / 2, j - n / 2, 4 * c + 2) + hash4(seed, i - n / 2, j - n / 2, 4 * c + 3) - 2) * Math.sqrt(3);
      dx[j * n + i] = size * bell(0);
      dy[j * n + i] = size * bell(1);
    }
  return { n, over: BEND_OVER_KM, from: -(n / 2 - 0.5) * BEND_OVER_KM, dx, dy };
}

/** The shift at a point of the piece's frame, km. */
export function bendAt(b: Bend, x: number, y: number, out: Float64Array): void {
  const u = (x - b.from) / b.over;
  const v = (y - b.from) / b.over;
  const i = Math.max(1, Math.min(b.n - 3, Math.floor(u)));
  const j = Math.max(1, Math.min(b.n - 3, Math.floor(v)));
  const tx = Math.max(0, Math.min(1, u - i));
  const ty = Math.max(0, Math.min(1, v - j));
  const wx0 = ((1 - tx) * (1 - tx) * (1 - tx)) / 6;
  const wx1 = (4 - 6 * tx * tx + 3 * tx * tx * tx) / 6;
  const wx2 = (1 + 3 * tx + 3 * tx * tx - 3 * tx * tx * tx) / 6;
  const wx3 = (tx * tx * tx) / 6;
  const wy0 = ((1 - ty) * (1 - ty) * (1 - ty)) / 6;
  const wy1 = (4 - 6 * ty * ty + 3 * ty * ty * ty) / 6;
  const wy2 = (1 + 3 * ty + 3 * ty * ty - 3 * ty * ty * ty) / 6;
  const wy3 = (ty * ty * ty) / 6;
  let sx = 0;
  let sy = 0;
  for (let q = 0; q < 4; q++) {
    const wy = q === 0 ? wy0 : q === 1 ? wy1 : q === 2 ? wy2 : wy3;
    const k = (j - 1 + q) * b.n + i - 1;
    sx += wy * (wx0 * b.dx[k] + wx1 * b.dx[k + 1] + wx2 * b.dx[k + 2] + wx3 * b.dx[k + 3]);
    sy += wy * (wx0 * b.dy[k] + wx1 * b.dy[k + 1] + wx2 * b.dy[k + 2] + wx3 * b.dy[k + 3]);
  }
  out[0] = sx;
  out[1] = sy;
}

/**
 * Where a point of a piece's frame lies on the Earth, degrees. (x, y): km from the piece's middle
 * as the map shows it, x to the right, y down.
 */
export function placeAt(e: Earth, p: Place, bend: Bend | null, x: number, y: number, out: Float64Array): void {
  if (p.mirror) x = -x;
  // (the quarter turns, then the piece's own turn)
  const a = p.theta + (p.turn * Math.PI) / 2;
  const c = Math.cos(a);
  const s = Math.sin(a);
  let u = x * c - y * s;
  let v = x * s + y * c;
  if (bend) {
    bendAt(bend, u, v, out);
    u += out[0];
    v += out[1];
  }
  groundAt(e, p.lat, p.lon, u, -v, out);
}

// ---- the Earth in coarser cells: how much of each is land, how high, how rough

/** A sea's depth is taken no deeper than this where pieces are read and their seas' floors joined, m. */
export const DEPTH = 300;
/**
 * A height as pieces are compared by it. Land: the root of its height, so that a step of a hundred
 * metres counts on a plain as a step of a thousand does in mountains. The sea: one level whatever
 * its depth, a clear step under the lowest land. A map shows its shores, not its sea's floor: two
 * pieces that have land against sea at a place differ much there, deep sea against shallow not at
 * all (compared by depth too, seams ran along low shores to keep off the deeps, and cut land off
 * by a ruled line).
 */
export const rootOf = (h: number) => (h > 0 ? 0.25 + Math.sqrt(h) / 20 : -0.25);

interface EarthLevel {
  rows: number;
  dLat: number;
  count: Int32Array;
  start: Int32Array;
  /** Of each cell: how much is land; how much is ground not to be used; the land's summed height and height squared over all the cell; the mean root height. */
  share: Float32Array;
  bad: Float32Array;
  high: Float32Array;
  square: Float32Array;
  root: Float32Array;
}

function levelOf(e: Earth, k: number): EarthLevel {
  const kept = e.levels[k];
  if (kept) return kept;
  const times = 1 << k;
  const rows = Math.ceil(e.rows / times);
  const dLat = e.dLat * times;
  const count = new Int32Array(rows);
  const start = new Int32Array(rows + 1);
  for (let r = 0; r < rows; r++) {
    const lat = e.latTop - (r + 0.5) * dLat;
    count[r] = Math.max(4, Math.round((2 * Math.PI * e.earthKm * Math.cos((lat * Math.PI) / 180)) / (e.cellKm * times)));
    start[r + 1] = start[r] + count[r];
  }
  const n = start[rows];
  const share = new Float32Array(n);
  const bad = new Float32Array(n);
  const high = new Float32Array(n);
  const square = new Float32Array(n);
  const root = new Float32Array(n);
  const cells = new Float32Array(n);
  for (let r = 0; r < e.rows; r++) {
    const R = r >> k;
    const m = e.count[r];
    const M = count[R];
    for (let c = 0; c < m; c++) {
      const q = start[R] + Math.min(M - 1, Math.floor(((c + 0.5) / m) * M));
      const v = e.cells[e.start[r] + c];
      cells[q]++;
      if (v > 0) {
        share[q]++;
        high[q] += v;
        square[q] += v * v;
      } else if (v === 0) bad[q]++;
      root[q] += rootOf(v);
    }
  }
  for (let q = 0; q < n; q++) {
    const a = Math.max(1, cells[q]);
    share[q] /= a;
    bad[q] /= a;
    high[q] /= a;
    square[q] /= a;
    root[q] /= a;
  }
  return (e.levels[k] = { rows, dLat, count, start, share, bad, high, square, root });
}

// ---- the pieces a map may take

/** A piece is this many blocks of the plan a side, each block read at this many points a side. */
export const PIECE_BLOCKS = 6;
const TAPS = 2;
/** (points a side of a piece: its coarse picture) */
export const PIECE_TAPS = PIECE_BLOCKS * TAPS;

/**
 * Every piece of the Earth a map of a size may take: one about each cell of a coarse level of the
 * library whose ground has land, turned by lot. Of each, what the plan is fitted by (for each of
 * its blocks: how much is land, how high the land stands, how rough it is) and a coarse picture
 * of it (by which it is set against the pieces already laid).
 */
export interface Candidates {
  n: number;
  /** A piece's side, km. */
  pieceKm: number;
  lat: Float32Array;
  lon: Float32Array;
  theta: Float32Array;
  /** How much of each is land. */
  share: Float32Array;
  /** The plan's three fields over each piece's blocks, 0..255 (see `planScale`), block by block, field after field. */
  plan: Uint8Array;
  /** The coarse picture: root heights, 27 to one (see `rootOf`). */
  picture: Int8Array;
  /** Does it hold a place people know at sight? */
  known: Uint8Array;
  /** Which of four parts of the Earth it lies in (a chequer of squares of some 900 km: for the judge's rig, which keeps the maps it teaches a judge on and those it asks it about on ground apart). */
  fold: Uint8Array;
}

/** A plan's fields are kept as bytes: 255 × the land's share; 80 × (root of the land's mean height, m) / 30; 100 × ln(1 + its heights' spread, m) / 4. */
export const PLAN_SCALE = [255, 80, 100] as const;
export const PICTURE_SCALE = 27;
export const planHigh = (meanM: number) => Math.sqrt(Math.max(0, meanM)) / 30;
export const planRough = (spreadM: number) => Math.log1p(Math.max(0, spreadM)) / 4;

/** A piece with less land than this is no piece of land. */
const LEAST_LAND = 0.06;

/** The pieces of `pieceKm` a side a map may take (kept: the same for every map of that size and lot). */
export function candidates(e: Earth, pieceKm: number, seed: number): Candidates {
  const key = `${pieceKm.toFixed(3)}:${seed}`;
  const kept = e.kept.get(key);
  if (kept) return kept;
  const blockKm = pieceKm / PIECE_BLOCKS;
  const tapKm = blockKm / TAPS;
  // (a piece about every cell of the level whose cells are about half a block, and no finer than 32 km: some 200 000 pieces at the most)
  const ks = Math.max(3, Math.round(Math.log2(tapKm / e.cellKm)));
  // (read on the level whose cells are about a quarter of a block: a point then stands for the ground about it, half a block
  // across; and no finer than 16 km: the finer levels are as large as the library itself)
  const kt = Math.max(2, Math.round(Math.log2(tapKm / 2 / e.cellKm)));
  const S = levelOf(e, ks);
  const T = levelOf(e, kt);
  // (a first look, on cells about a sixth of a piece: is there land at all, and no ground that is not to be used?)
  const F = levelOf(e, Math.max(ks, Math.round(Math.log2(pieceKm / 6 / e.cellKm))));
  const kmDeg = (e.earthKm * Math.PI) / 180;
  const reach = (pieceKm / 2) * Math.SQRT2;
  const latMost = e.latTop - reach / kmDeg - 2 * T.dLat;
  const latLeast = e.latTop - e.rows * e.dLat + reach / kmDeg + 2 * T.dLat;
  const tap = (L: EarthLevel, lat: number, lon: number, w: Float64Array, at: Int32Array) => {
    const fr = (e.latTop - lat) / L.dLat - 0.5;
    const r = Math.max(0, Math.min(L.rows - 2, Math.floor(fr)));
    const fy = Math.max(0, Math.min(1, fr - r));
    let turns = (lon + 180) / 360;
    turns -= Math.floor(turns);
    for (let q = 0; q < 2; q++) {
      const n = L.count[r + q];
      const u = turns * n - 0.5;
      const i = Math.floor(u);
      const fx = u - i;
      at[2 * q] = L.start[r + q] + (i < 0 ? n - 1 : i);
      at[2 * q + 1] = L.start[r + q] + (i + 1 >= n ? 0 : i + 1);
      w[2 * q] = (q ? fy : 1 - fy) * (1 - fx);
      w[2 * q + 1] = (q ? fy : 1 - fy) * fx;
    }
  };
  const w = new Float64Array(4);
  const at = new Int32Array(4);
  const nT = PIECE_TAPS * PIECE_TAPS;
  const nB = PIECE_BLOCKS * PIECE_BLOCKS;
  // (room for a piece about every cell of the level; as many as have land are kept)
  const most = S.start[S.rows];
  let lat = new Float32Array(most);
  let lon = new Float32Array(most);
  let theta = new Float32Array(most);
  let shareOf = new Float32Array(most);
  let plans = new Uint8Array(most * 3 * nB);
  let pictures = new Int8Array(most * nT);
  let n = 0;
  const tShare = new Float64Array(nT);
  const tHigh = new Float64Array(nT);
  const tSquare = new Float64Array(nT);
  for (let R = 0; R < S.rows; R++) {
    const la = e.latTop - (R + 0.5) * S.dLat;
    if (la > latMost || la < latLeast) continue;
    const cosLa = Math.cos((la * Math.PI) / 180);
    const sinLa = Math.sin((la * Math.PI) / 180);
    for (let C = 0; C < S.count[R]; C++) {
      const lo = ((C + 0.5) / S.count[R]) * 360 - 180;
      // (the first look: nine points over the piece)
      let some = 0;
      let unusable = 0;
      for (let b = -1; b <= 1; b++)
        for (let a = -1; a <= 1; a++) {
          const la2 = la - (b * pieceKm) / 3 / kmDeg;
          tap(F, la2, lo + (a * pieceKm) / 3 / (kmDeg * Math.max(0.05, Math.cos((la2 * Math.PI) / 180))), w, at);
          for (let q = 0; q < 4; q++) {
            some += w[q] * F.share[at[q]];
            unusable += w[q] * F.bad[at[q]];
          }
        }
      if (some < 0.02 * 9 || unusable > 0) continue;
      const th = 2 * Math.PI * hash4(seed, R, C, 77);
      const ct = Math.cos(th);
      const st = Math.sin(th);
      const picture = pictures.subarray(n * nT, (n + 1) * nT);
      let land = 0;
      let bad = 0;
      for (let j = 0; j < PIECE_TAPS; j++)
        for (let i = 0; i < PIECE_TAPS; i++) {
          const x = (i - (PIECE_TAPS - 1) / 2) * tapKm;
          const y = (j - (PIECE_TAPS - 1) / 2) * tapKm;
          const east = x * ct - y * st;
          const south = x * st + y * ct;
          // (the parallel's length at the point's own latitude, to the first order: a point of a piece is a few degrees from its middle at the most)
          const la2 = la - south / kmDeg;
          const cos2 = Math.max(0.05, cosLa + (sinLa * south) / e.earthKm);
          tap(T, la2, lo + east / (kmDeg * cos2), w, at);
          let sh = 0;
          let hi = 0;
          let sq = 0;
          let ro = 0;
          for (let q = 0; q < 4; q++) {
            sh += w[q] * T.share[at[q]];
            hi += w[q] * T.high[at[q]];
            sq += w[q] * T.square[at[q]];
            ro += w[q] * T.root[at[q]];
            bad += w[q] * T.bad[at[q]];
          }
          const t = j * PIECE_TAPS + i;
          tShare[t] = sh;
          tHigh[t] = hi;
          tSquare[t] = sq;
          land += sh;
          picture[t] = Math.max(-127, Math.min(127, Math.round(PICTURE_SCALE * ro)));
        }
      land /= nT;
      if (land < LEAST_LAND || bad > 0) continue;
      const plan = plans.subarray(n * 3 * nB, (n + 1) * 3 * nB);
      for (let bj = 0; bj < PIECE_BLOCKS; bj++)
        for (let bi = 0; bi < PIECE_BLOCKS; bi++) {
          let sh = 0;
          let hi = 0;
          let sq = 0;
          for (let b = 0; b < TAPS; b++)
            for (let a = 0; a < TAPS; a++) {
              const t = (bj * TAPS + b) * PIECE_TAPS + bi * TAPS + a;
              sh += tShare[t];
              hi += tHigh[t];
              sq += tSquare[t];
            }
          sh /= TAPS * TAPS;
          hi /= TAPS * TAPS;
          sq /= TAPS * TAPS;
          const k = bj * PIECE_BLOCKS + bi;
          const mean = sh > 1e-6 ? hi / sh : 0;
          const spread = sh > 1e-6 ? Math.sqrt(Math.max(0, sq / sh - mean * mean)) : 0;
          plan[k] = Math.round(PLAN_SCALE[0] * Math.min(1, sh));
          plan[nB + k] = Math.min(255, Math.round(PLAN_SCALE[1] * planHigh(mean)));
          plan[2 * nB + k] = Math.min(255, Math.round(PLAN_SCALE[2] * planRough(spread)));
        }
      lat[n] = la;
      lon[n] = lo;
      theta[n] = th;
      shareOf[n] = land;
      n++;
    }
  }
  lat = lat.slice(0, n);
  lon = lon.slice(0, n);
  theta = theta.slice(0, n);
  shareOf = shareOf.slice(0, n);
  plans = plans.slice(0, n * 3 * nB);
  pictures = pictures.slice(0, n * nT);
  const out: Candidates = { n, pieceKm, lat, lon, theta, share: shareOf, plan: plans, picture: pictures, known: new Uint8Array(n), fold: new Uint8Array(n) };
  for (let k = 0; k < n; k++) {
    out.known[k] = known(lat[k], lon[k], theta[k], pieceKm) ? 1 : 0;
    const band = Math.floor((lat[k] + 90) / 8);
    out.fold[k] = (band + 2 * Math.floor(((lon[k] + 180) * Math.cos((((band + 0.5) * 8 - 90) * Math.PI) / 180)) / 8)) & 3;
  }
  // (a few sets are kept: a preview and its map, a map made again with other settings)
  if (e.kept.size >= 3) e.kept.delete(e.kept.keys().next().value as string);
  e.kept.set(key, out);
  return out;
}

/**
 * Would a piece hold a place people know at sight? It would if the place's middle lay inside it,
 * or within a quarter of the place's width of its edge: the piece would then show most of the
 * place. A place a piece's edge only brushes is let be.
 */
export function known(lat: number, lon: number, theta: number, pieceKm: number): boolean {
  const kmDeg = 111.195;
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  for (const [la, lo, across] of KNOWN_PLACES) {
    const south = (lat - la) * kmDeg;
    const reach = pieceKm / 2 + across / 4;
    if (Math.abs(south) > 1.5 * reach) continue;
    let d = lo - lon;
    d -= 360 * Math.round(d / 360);
    const east = d * kmDeg * Math.cos((la * Math.PI) / 180);
    if (Math.abs(east) > 1.5 * reach) continue;
    // (in the piece's own frame: east = x cos − y sin, south = x sin + y cos)
    const x = east * c + south * s;
    const y = -east * s + south * c;
    if (Math.abs(x) <= reach && Math.abs(y) <= reach) return true;
  }
  return false;
}
