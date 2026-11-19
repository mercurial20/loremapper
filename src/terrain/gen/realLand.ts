/*
 * The land's relief from real land.
 *
 * What made a land (its plates, its age, its climate) says where it stands high and low and how
 * rough it is: its broad land, forms of some tens of km and more. How land of that making looks,
 * down to the cell, no rule holds: that is taken from the Earth. The library
 * (scripts/build-land-library.mjs) holds pieces of real land, each as its broad land (the piece
 * smoothed over `sigma` cells) and its relief (the piece less its broad land). A map is covered
 * with patches, and for each the piece of real land is found whose broad land is shaped as the
 * map's is there, rough where the map's land is to be rough and level where it is to be level;
 * that piece's relief is laid on the map's broad land. Patches overlap, and each is cut along the
 * line through the overlap where it differs least from what lies there already (image quilting:
 * Efros & Freeman 2001), so a seam runs where two pieces of land agree.
 *
 * The result depends on the map's broad land, its place and the seed, and not on the map's
 * detail: the same land at every detail.
 */

export interface LandRegion {
  name: string;
  /** How dry a land it is, 0 (wet) to 1 (desert: bare ranges, pans, dune seas). */
  arid: number;
  /** How much of its form the ice gave, 0..1. */
  ice: number;
  /** How long ago its mountains or uplands were raised, 0 (young: high and sharp) to 1 (ancient: worn low and round). */
  age: number;
  w: number;
  h: number;
  /** Metres to a step of `detail`. */
  q: number;
  /** The relief: the land less its broad land, in steps of `q`. */
  detail: Int16Array;
  /** The broad land, as means over blocks of `pool` cells, m. */
  broad: Float32Array;
  /** How much of each block is water (sea, lakes), 0..255. */
  water: Uint8Array;
}

export interface LandLevel {
  /** The size of a cell on the ground, km. */
  cellKm: number;
  /** The broad land is the land smoothed over this many cells. */
  sigma: number;
  pool: number;
  regions: LandRegion[];
  index: LandIndex | null;
}

export interface LandLibrary {
  levels: LandLevel[];
}

let library: LandLibrary | null = null;
let later: (() => LandLibrary) | null = null;

/**
 * The library the generator lays its relief from (loaded once, where the generator runs; without
 * it the generator carves the land itself). Or a way to read it, taken when a map is first made.
 */
export const setLandLibrary = (lib: LandLibrary | (() => LandLibrary) | null) => {
  library = typeof lib === 'function' ? null : lib;
  later = typeof lib === 'function' ? lib : null;
};
export const landLibrary = () => {
  if (!library && later) {
    library = later();
    later = null;
  }
  return library;
};

interface PackedRegion {
  name: string;
  arid: number;
  ice: number;
  age: number;
  w: number;
  h: number;
  q: number;
  detail: [number, number];
  steps: [number, number];
  broad: [number, number];
  water: [number, number];
}

interface Packed {
  sigma: number;
  pool: number;
  fine: number;
  levels: { cellM: number; regions: PackedRegion[] }[];
}

function headOf(buf: ArrayBuffer): { head: Packed; base: number } {
  const len = new DataView(buf).getUint32(0, true);
  return { head: JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len))) as Packed, base: 4 + len };
}

/** A piece from the file: `bytes` and `steps` are its relief and its steps' sizes, unpacked. */
function regionOf(buf: ArrayBuffer, base: number, head: Packed, r: PackedRegion, bytes: Uint8Array, steps: Uint8Array): LandRegion {
  const n = r.w * r.h;
  // (each cell: what it differs by, in its block's steps, from the plane through three
  // neighbours; low bytes then high: see the builder)
  const detail = new Int16Array(n);
  const fw = r.w / head.fine;
  for (let j = 0; j < r.h; j++) {
    const row = ((j / head.fine) | 0) * fw;
    for (let i = 0; i < r.w; i++) {
      const k = j * r.w + i;
      const v = ((bytes[k] | (bytes[n + k] << 8)) << 16) >> 16;
      detail[k] = (i && j ? detail[k - 1] + detail[k - r.w] - detail[k - r.w - 1] : i ? detail[k - 1] : j ? detail[k - r.w] : 0) + (v << steps[row + ((i / head.fine) | 0)]);
    }
  }
  const m = (r.w / head.pool) * (r.h / head.pool);
  return {
    name: r.name,
    arid: r.arid,
    ice: r.ice,
    age: r.age ?? 0.5,
    w: r.w,
    h: r.h,
    q: r.q,
    detail,
    broad: new Float32Array(buf.slice(base + r.broad[0], base + r.broad[0] + 4 * m)),
    water: new Uint8Array(buf.slice(base + r.water[0], base + r.water[0] + m)),
  };
}

async function inflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Read the library file (see scripts/build-land-library.mjs for its layout). */
export async function parseLandLibrary(buf: ArrayBuffer): Promise<LandLibrary> {
  const { head, base } = headOf(buf);
  const levels: LandLevel[] = [];
  for (const lv of head.levels) {
    const regions: LandRegion[] = [];
    for (const r of lv.regions) regions.push(regionOf(buf, base, head, r, await inflate(new Uint8Array(buf, base + r.detail[0], r.detail[1])), await inflate(new Uint8Array(buf, base + r.steps[0], r.steps[1]))));
    levels.push({ cellKm: lv.cellM / 1000, sigma: head.sigma, pool: head.pool, regions, index: null });
  }
  return { levels };
}

/** The same, at once, where there is a way to unpack at once (Node's: for tests and scripts). */
export function parseLandLibraryWith(buf: ArrayBuffer, unpack: (bytes: Uint8Array) => Uint8Array): LandLibrary {
  const { head, base } = headOf(buf);
  return {
    levels: head.levels.map((lv) => ({
      cellKm: lv.cellM / 1000,
      sigma: head.sigma,
      pool: head.pool,
      regions: lv.regions.map((r) => regionOf(buf, base, head, r, unpack(new Uint8Array(buf, base + r.detail[0], r.detail[1])), unpack(new Uint8Array(buf, base + r.steps[0], r.steps[1])))),
      index: null,
    })),
  };
}

/** A patch: this many blocks of the broad land a side. */
const F = 8;
/** Blocks between the places in a piece a patch may be taken from. */
const STRIDE = 2;
/** A patch's roughness is known over this many parts a side. */
const PARTS = 4;
/** Patches overlap by this many blocks (a patch's step, F - OVER blocks, is a whole number of STRIDEs: see `onward`). */
const OVER = 2;
/** How many of the best-shaped pieces are tried against what lies beside a patch. */
const TOP = 40;
/** Heights (m) under which a broad land's shape, and a relief's strength, mean nothing. */
const C0 = 6;
const C1 = 3;
/** What a misfit costs: of the broad land's relief, of the roughness, of the seam, of a piece used before. */
const BETA = 0.6;
const RHO = 2.5;
/**
 * How much of the roughness a patch is to have part by part is the map's own pattern (the rest:
 * the patch's as a whole). A little: enough to set a range against its plain; the pattern inside
 * a range is the real land's, not the map's (pieces forced into the map's own pattern of ranges
 * and troughs read as made).
 */
const PART_SHARE = 0.3;
/**
 * The broad land's shape counts as the square of how much relief it has, against this, m: where
 * the map's broad land and a piece's differ, valleys are left hanging or dammed, the deeper the
 * greater the difference in metres; on level land a shape means little and the roughness chooses.
 */
const SHAPE_OVER = 100;
const GAMMA = 1;
const USED = 0.15;
/** …of a land drier or wetter than the map's is there, of one the ice shaped more or less. */
const ARID = 1.2;
const ICE = 0.6;
/** …of mountains or uplands older or younger than the map's are there (where the map's land has an age to speak of). */
const AGE = 2;
/**
 * …of a single form that stands far above what the land is to have (or is cut far below it). A
 * piece may be as rough as the land asks on the whole and yet hold one giant, a volcano's cone
 * over low country or a canyon in a plain: real, but with a cause of its own (a volcano, a great
 * river) that the map's land does not have there. A form may stand this many times over the
 * relief the land is to have in its roughest part, and so many metres more, at no cost.
 */
const TALL = 15;
const TALL_OVER = 5;
const TALL_FREE = 60;
/**
 * What it is worth for a patch to be the piece of land that lies on beyond its neighbour's, in
 * the same real country: then the two meet without a seam, and where the map's land allows it a
 * whole country is laid as it is, its valleys running on from patch to patch.
 */
const ONWARD = 0.4;
/** A piece's relief is made stronger or weaker by no more than this, to be as rough as the land is to be. */
const GAIN_LOW = 0.6;
const GAIN_HIGH = 1.6;

export interface LandIndex {
  count: number;
  region: Uint16Array;
  bx: Uint16Array;
  by: Uint16Array;
  /** The broad land's shape over the patch's blocks: its mean taken off, of unit length. */
  shape: Float32Array;
  /** log of the broad land's spread over the patch. */
  relief: Float32Array;
  /** log of the relief's strength in each part of the patch, and their mean. */
  rough: Float32Array;
  roughMean: Float32Array;
  /** The relief's strength over the whole patch, m. */
  rms: Float32Array;
  /** How far its relief goes from the broad land at the most, up or down, m: its highest single form. */
  peak: Float32Array;
  /** The patches in order of `roughMean`. */
  order: Int32Array;
  /** By piece: its patches by their place (rows of `cols` places, STRIDE blocks apart; −1 where there is none). */
  lookup: Int32Array[];
  cols: number[];
}

/** Where cell (i, j) of a patch of side n lies in the piece it is taken from, the piece turned and mirrored one of 8 ways: [x0, xi, xj, y0, yi, yj]. */
function turn(s: number, n: number): [number, number, number, number, number, number] {
  const k = s & 3;
  let t: [number, number, number, number, number, number] = k === 0 ? [0, 1, 0, 0, 0, 1] : k === 1 ? [0, 0, 1, n - 1, -1, 0] : k === 2 ? [n - 1, -1, 0, n - 1, 0, -1] : [n - 1, 0, -1, 0, 1, 0];
  if (s & 4) t = [n - 1 - t[0], -t[1], -t[2], t[3], t[4], t[5]];
  return t;
}

/** For each cell of a square of side n, the cell of the piece it is taken from (8 ways). */
function turns(n: number): Int32Array[] {
  const out: Int32Array[] = [];
  for (let s = 0; s < 8; s++) {
    const [x0, xi, xj, y0, yi, yj] = turn(s, n);
    const p = new Int32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) p[j * n + i] = (y0 + yi * i + yj * j) * n + x0 + xi * i + xj * j;
    out.push(p);
  }
  return out;
}

const SHAPE_TURNS = turns(F);
const PART_TURNS = turns(PARTS);

function indexOf(level: LandLevel): LandIndex {
  if (level.index) return level.index;
  const pool = level.pool;
  const region: number[] = [];
  const bx: number[] = [];
  const by: number[] = [];
  const shape: number[] = [];
  const relief: number[] = [];
  const rough: number[] = [];
  const roughMean: number[] = [];
  const rms: number[] = [];
  const peak: number[] = [];
  const per = F / PARTS;
  const lookup: Int32Array[] = [];
  const cols: number[] = [];
  level.regions.forEach((r, ri) => {
    const mw = r.w / pool;
    const mh = r.h / pool;
    const across = Math.floor((mw - F) / STRIDE) + 1;
    const places = new Int32Array(across * (Math.floor((mh - F) / STRIDE) + 1)).fill(-1);
    lookup.push(places);
    cols.push(across);
    // the relief's strength in each block: the mean of its square, m²; and the most of it there, m
    const sq = new Float32Array(mw * mh);
    const most = new Float32Array(mw * mh);
    for (let j = 0; j < mh; j++)
      for (let i = 0; i < mw; i++) {
        let s = 0;
        let m = 0;
        for (let b = 0; b < pool; b++) {
          const row = (j * pool + b) * r.w + i * pool;
          for (let a = 0; a < pool; a++) {
            const v = r.detail[row + a];
            s += v * v;
            if (v > m) m = v;
            else if (-v > m) m = -v;
          }
        }
        sq[j * mw + i] = (s * r.q * r.q) / (pool * pool);
        most[j * mw + i] = m * r.q;
      }
    const block = new Float32Array(F * F);
    for (let y = 0; y + F <= mh; y += STRIDE)
      for (let x = 0; x + F <= mw; x += STRIDE) {
        let wet = false;
        let mean = 0;
        let all = 0;
        let top = 0;
        for (let b = 0; b < F && !wet; b++)
          for (let a = 0; a < F; a++) {
            const k = (y + b) * mw + x + a;
            if (r.water[k] > 5) {
              wet = true;
              break;
            }
            block[b * F + a] = r.broad[k];
            mean += r.broad[k];
            all += sq[k];
            if (most[k] > top) top = most[k];
          }
        if (wet) continue;
        mean /= F * F;
        let norm = 0;
        for (let k = 0; k < F * F; k++) {
          block[k] -= mean;
          norm += block[k] * block[k];
        }
        const len = Math.sqrt(norm) + 1e-6;
        for (let k = 0; k < F * F; k++) shape.push(block[k] / len);
        relief.push(Math.log(Math.sqrt(norm / (F * F)) + C0));
        let m = 0;
        for (let pj = 0; pj < PARTS; pj++)
          for (let pi = 0; pi < PARTS; pi++) {
            let s = 0;
            for (let b = 0; b < per; b++) for (let a = 0; a < per; a++) s += sq[(y + pj * per + b) * mw + x + pi * per + a];
            const v = Math.log(Math.sqrt(s / (per * per)) + C1);
            rough.push(v);
            m += v;
          }
        roughMean.push(m / (PARTS * PARTS));
        rms.push(Math.sqrt(all / (F * F)));
        peak.push(top);
        places[(y / STRIDE) * across + x / STRIDE] = region.length;
        region.push(ri);
        bx.push(x);
        by.push(y);
      }
  });
  const count = region.length;
  const order = Int32Array.from({ length: count }, (_, k) => k).sort((a, b) => roughMean[a] - roughMean[b]);
  level.index = { count, region: Uint16Array.from(region), bx: Uint16Array.from(bx), by: Uint16Array.from(by), shape: Float32Array.from(shape), relief: Float32Array.from(relief), rough: Float32Array.from(rough), roughMean: Float32Array.from(roughMean), rms: Float32Array.from(rms), peak: Float32Array.from(peak), order, lookup, cols };
  return level.index;
}

/** A Gaussian blur as three box blurs (edges held): the same as the library's builder's. */
export function smooth(a: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const r = Math.max(1, Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2));
  const out = Float32Array.from(a);
  const line = new Float32Array(Math.max(w, h));
  for (let pass = 0; pass < 3; pass++) {
    for (let j = 0; j < h; j++) {
      let s = 0;
      for (let i = -r; i <= r; i++) s += out[j * w + Math.min(w - 1, Math.max(0, i))];
      for (let i = 0; i < w; i++) {
        line[i] = s / (2 * r + 1);
        s += out[j * w + Math.min(w - 1, i + r + 1)] - out[j * w + Math.max(0, i - r)];
      }
      out.set(line.subarray(0, w), j * w);
    }
    for (let i = 0; i < w; i++) {
      let s = 0;
      for (let j = -r; j <= r; j++) s += out[Math.min(h - 1, Math.max(0, j)) * w + i];
      for (let j = 0; j < h; j++) {
        line[j] = s / (2 * r + 1);
        s += out[Math.min(h - 1, j + r + 1) * w + i] - out[Math.max(0, j - r) * w + i];
      }
      for (let j = 0; j < h; j++) out[j * w + i] = line[j];
    }
  }
  return out;
}

/** A pseudo-random number in [0, 1) for a few whole numbers. */
function hash(a: number, b: number, c: number, d: number): number {
  let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 2246822519) ^ Math.imul(d, 3266489917);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export interface LayInput {
  /** The canvas, in cells of the level's size: a whole number of parts (a quarter of a patch) each way. */
  w: number;
  h: number;
  /**
   * The land whose broad forms the relief is laid on: its heights, m (sea: 0 and under), on cells
   * `coarse` canvas cells a side (1, 2, 4…: a block of the broad land is a whole number of them).
   */
  land: Float32Array;
  coarse: number;
  /** By part of the canvas (row by row): how much of it is land, 0..1. */
  share: Float32Array;
  /** By part: how rough the land is to be, the strength of its relief about its broad land, m. */
  wish: Float32Array;
  /** By part: how dry the land is, 0 (wet) to 1 (desert), and how much the ice shaped it, 0..1: a place takes its relief from a land like it. */
  dry?: Float32Array | null;
  ice?: Float32Array | null;
  /** By part: how old the land's mountains or uplands are, 0 (young) to 1 (ancient), and how much that is to count, 0 (a plain: no age to speak of) to 1. */
  age?: Float32Array | null;
  aged?: Float32Array | null;
  seed: number;
  onProgress?: (done: number) => void;
}

/**
 * Lay real relief over a land's broad forms. Returns the broad land (the land smoothed, the sea
 * taken as level; on the land's own cells) and the relief to add to it, m, canvas cell by cell.
 */
export function layLand(level: LandLevel, inp: LayInput): { broad: Float32Array; relief: Float32Array } {
  const ix = indexOf(level);
  const { w, h, coarse } = inp;
  const pool = level.pool;
  const P = F * pool;
  const O = OVER * pool;
  const part = P / PARTS;
  const n = w * h;
  const lw = w / coarse;
  const lh = h / coarse;
  const height = new Float32Array(lw * lh);
  for (let k = 0; k < lw * lh; k++) height[k] = Math.max(0, inp.land[k]);
  const broad = smooth(height, lw, lh, level.sigma / coarse);
  // (a block of the broad land, in the land's cells; and the canvas in parts)
  const per = pool / coarse;
  const pw = w / part;
  const relief = new Float32Array(n);
  const filled = new Uint8Array(n);
  const used = new Float32Array(ix.count);
  // where patches lie: a step apart, the last of a row or column drawn in to the canvas's edge
  const places = (size: number) => {
    const out: number[] = [];
    for (let v = 0; v + P <= size; v += P - O) out.push(v);
    if (!out.length || out[out.length - 1] + P < size) out.push(Math.max(0, size - P));
    return out;
  };
  const xs = places(w);
  const ys = places(h);
  const qShape = new Float32Array(F * F);
  const qRough = new Float32Array(PARTS * PARTS);
  const qHas = new Float32Array(PARTS * PARTS);
  const topCost = new Float32Array(TOP + 2);
  const topWin = new Int32Array(TOP + 2);
  const topTurn = new Uint8Array(TOP + 2);
  // (the piece laid at each place, and how it was turned)
  const laidWin = new Int32Array(xs.length * ys.length).fill(-1);
  const laidTurn = new Uint8Array(xs.length * ys.length);
  // The patch of the same real country that lies a step on from a laid one, along the map's x or y.
  const onward = (at: number, di: number, dj: number): number => {
    const win = laidWin[at];
    if (win < 0) return -1;
    const [, xi, xj, , yi, yj] = turn(laidTurn[at], P);
    const step = F - OVER;
    const ri = ix.region[win];
    const r = level.regions[ri];
    const bx = ix.bx[win] + (xi * di + xj * dj) * step;
    const by = ix.by[win] + (yi * di + yj * dj) * step;
    if (bx < 0 || by < 0 || bx + F > r.w / pool || by + F > r.h / pool || bx % STRIDE || by % STRIDE) return -1;
    return ix.lookup[ri][(by / STRIDE) * ix.cols[ri] + bx / STRIDE];
  };
  const fresh = new Float32Array(P * P);
  const take = new Float32Array(P * P);
  const err = new Float32Array(P * O);
  const cost = new Float32Array(P * O);
  let done = 0;
  for (let jy = 0; jy < ys.length; jy++)
    for (let jx = 0; jx < xs.length; jx++) {
      const py = ys[jy];
      const px = xs[jx];
      inp.onProgress?.(done++ / (xs.length * ys.length));
      // ---- what the land is to be here: its broad shape, and how rough in each part
      let landShare = 0;
      let dry = 0;
      let ice = 0;
      let age = 0;
      let aged = 0;
      let wishAll = 0;
      let wishTop = 0;
      for (let pj = 0; pj < PARTS; pj++)
        for (let pi = 0; pi < PARTS; pi++) {
          const k = (py / part + pj) * pw + px / part + pi;
          const c = inp.share[k];
          const v = inp.wish[k];
          qHas[pj * PARTS + pi] = c > 0.3 ? 1 : 0;
          qRough[pj * PARTS + pi] = Math.log(v + C1);
          landShare += c;
          wishAll += c * v * v;
          if (c > 0 && v > wishTop) wishTop = v;
          if (inp.dry) dry += c * inp.dry[k];
          if (inp.ice) ice += c * inp.ice[k];
          if (inp.age && inp.aged) {
            const counts = Math.min(1, Math.max(0, inp.aged[k]));
            age += c * counts * inp.age[k];
            aged += c * counts;
          }
        }
      if (landShare < 1e-3) continue;
      const wishRms = Math.sqrt(wishAll / landShare);
      dry /= landShare;
      ice /= landShare;
      age = aged > 1e-6 ? age / aged : 0;
      aged /= landShare;
      let whole = true;
      let hasAny = 0;
      for (let k = 0; k < PARTS * PARTS; k++) {
        if (!qHas[k]) whole = false;
        hasAny += qHas[k];
      }
      // (a patch that is nearly all sea: every part counts, as rough as its land is to be)
      if (!hasAny) {
        qHas.fill(1);
        qRough.fill(Math.log(wishRms + C1));
        hasAny = PARTS * PARTS;
      }
      // (part by part only a little the map's own pattern: see PART_SHARE)
      {
        const all = Math.log(wishRms + C1);
        for (let k = 0; k < PARTS * PARTS; k++) qRough[k] = all + PART_SHARE * (qRough[k] - all);
      }
      let qMean = 0;
      for (let k = 0; k < PARTS * PARTS; k++) qMean += qHas[k] * qRough[k];
      qMean /= hasAny;
      let mean = 0;
      for (let b = 0; b < F; b++)
        for (let a = 0; a < F; a++) {
          let s = 0;
          for (let v = 0; v < per; v++) {
            const row = ((py + b * pool) / coarse + v) * lw + (px + a * pool) / coarse;
            for (let u = 0; u < per; u++) s += broad[row + u];
          }
          qShape[b * F + a] = s / (per * per);
          mean += qShape[b * F + a];
        }
      mean /= F * F;
      let norm = 0;
      for (let k = 0; k < F * F; k++) {
        qShape[k] -= mean;
        norm += qShape[k] * qShape[k];
      }
      const qStd = Math.sqrt(norm / (F * F));
      const qRelief = Math.log(qStd + C0);
      const len = Math.sqrt(norm) + 1e-6;
      for (let k = 0; k < F * F; k++) qShape[k] /= len;
      const wShape = (qStd / SHAPE_OVER) ** 2;

      // ---- the pieces of real land shaped and roughened most like it
      let tops = 0;
      let worst = -1;
      let worstCost = Infinity;
      const offer = (c: number, win: number, s: number) => {
        if (tops < TOP) {
          topCost[tops] = c;
          topWin[tops] = win;
          topTurn[tops] = s;
          tops++;
          if (tops === TOP) {
            worst = 0;
            for (let k = 1; k < TOP; k++) if (topCost[k] > topCost[worst]) worst = k;
            worstCost = topCost[worst];
          }
        } else if (c < worstCost) {
          topCost[worst] = c;
          topWin[worst] = win;
          topTurn[worst] = s;
          worst = 0;
          for (let k = 1; k < TOP; k++) if (topCost[k] > topCost[worst]) worst = k;
          worstCost = topCost[worst];
        }
      };
      // What a piece misfits by whichever way it is turned, and turned one way (Infinity: past `bound` already).
      const misfit = (win: number) => {
        const made = level.regions[ix.region[win]];
        const dRel = ix.relief[win] - qRelief;
        const tall = (ix.peak[win] * clampGain(wishRms, ix.rms[win])) / (TALL_OVER * wishTop + TALL_FREE);
        return BETA * dRel * dRel + USED * used[win] + ARID * (made.arid - dry) ** 2 + ICE * (made.ice - ice) ** 2 + AGE * aged * (made.age - age) ** 2 + (tall > 1 ? TALL * Math.log(tall) ** 2 : 0);
      };
      const turned = (win: number, s: number, fixed: number, bound: number) => {
        // (the land's wish, turned as the piece is turned)
        const ro = win * PARTS * PARTS;
        const pt = PART_TURNS[s];
        let rc = 0;
        for (let k = 0; k < PARTS * PARTS; k++) {
          if (!qHas[k]) continue;
          const d = qRough[k] - ix.rough[ro + pt[k]];
          rc += d * d;
        }
        const c = fixed + (RHO * rc) / hasAny + 0.02 * hash(inp.seed, px * 7919 + py, win, s);
        if (c >= bound) return Infinity;
        const so = win * F * F;
        const st = SHAPE_TURNS[s];
        let dot = 0;
        for (let k = 0; k < F * F; k++) dot += qShape[k] * ix.shape[so + st[k]];
        return c + wShape * (2 - 2 * dot);
      };
      const tryWin = (win: number) => {
        const fixed = misfit(win);
        if (fixed >= worstCost) return;
        for (let s = 0; s < 8; s++) {
          const c = turned(win, s, fixed, worstCost);
          if (c < worstCost) offer(c, win, s);
        }
      };
      if (whole) {
        // from the pieces as rough as the land is to be, outward: no further than a piece as
        // rough as that could still be among the best
        let lo = 0;
        let hi = ix.count;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (ix.roughMean[ix.order[mid]] < qMean) lo = mid + 1;
          else hi = mid;
        }
        let up = lo;
        let down = lo - 1;
        for (;;) {
          const dUp = up < ix.count ? ix.roughMean[ix.order[up]] - qMean : Infinity;
          const dDown = down >= 0 ? qMean - ix.roughMean[ix.order[down]] : Infinity;
          const d = Math.min(dUp, dDown);
          if (d === Infinity || RHO * d * d >= worstCost) break;
          if (dUp <= dDown) tryWin(ix.order[up++]);
          else tryWin(ix.order[down--]);
        }
      } else for (let win = 0; win < ix.count; win++) tryWin(win);
      // and the pieces that lie on beyond the neighbours', in their own countries (where the
      // patches are a whole step apart)
      const at = jy * xs.length + jx;
      for (const [from, di, dj] of [
        [jx > 0 && xs[jx] - xs[jx - 1] === P - O ? at - 1 : -1, 1, 0],
        [jy > 0 && ys[jy] - ys[jy - 1] === P - O ? at - xs.length : -1, 0, 1],
      ]) {
        if (from < 0) continue;
        const win = onward(from, di, dj);
        if (win < 0) continue;
        const s = laidTurn[from];
        let have = false;
        for (let t = 0; t < tops; t++) if (topWin[t] === win && topTurn[t] === s) { topCost[t] -= ONWARD; have = true; }
        if (have) continue;
        topCost[tops] = turned(win, s, misfit(win), Infinity) - ONWARD;
        topWin[tops] = win;
        topTurn[tops] = s;
        tops++;
      }
      if (!tops) continue;

      // ---- of those, the one that best meets the land already laid beside it
      let any = false;
      let oldSum = 0;
      let oldSq = 0;
      let oldN = 0;
      for (let j = 0; j < P; j += 2)
        for (let i = 0; i < P; i += 2) {
          const k = (py + j) * w + px + i;
          if (!filled[k]) continue;
          any = true;
          oldSum += relief[k];
          oldSq += relief[k] * relief[k];
          oldN++;
        }
      const spread = any ? Math.max(8, Math.sqrt(Math.max(0, oldSq / oldN - (oldSum / oldN) ** 2))) : 1;
      let best = 0;
      let bestCost = Infinity;
      for (let t = 0; t < tops; t++) {
        const win = topWin[t];
        const r = level.regions[ix.region[win]];
        let c = topCost[t];
        if (any) {
          const gain = clampGain(wishRms, ix.rms[win]) * r.q;
          const [x0, xi, xj, y0, yi, yj] = turn(topTurn[t], P);
          const ox = ix.bx[win] * pool;
          const oy = ix.by[win] * pool;
          let s = 0;
          for (let j = 0; j < P; j += 2)
            for (let i = 0; i < P; i += 2) {
              const k = (py + j) * w + px + i;
              if (!filled[k]) continue;
              const d = r.detail[(oy + y0 + yi * i + yj * j) * r.w + ox + x0 + xi * i + xj * j] * gain - relief[k];
              s += d * d;
            }
          c += (GAMMA * s) / oldN / (spread * spread);
        }
        if (c < bestCost) {
          bestCost = c;
          best = t;
        }
      }
      const win = topWin[best];
      used[win]++;
      laidWin[at] = win;
      laidTurn[at] = topTurn[best];

      // ---- laid: cut along the line through each overlap where it differs least from what is there
      {
        const r = level.regions[ix.region[win]];
        const gain = clampGain(wishRms, ix.rms[win]) * r.q;
        const [x0, xi, xj, y0, yi, yj] = turn(topTurn[best], P);
        const ox = ix.bx[win] * pool;
        const oy = ix.by[win] * pool;
        for (let j = 0; j < P; j++) for (let i = 0; i < P; i++) fresh[j * P + i] = r.detail[(oy + y0 + yi * i + yj * j) * r.w + ox + x0 + xi * i + xj * j] * gain;
      }
      take.fill(1);
      if (any) {
        // the left overlap: a line from its top to its bottom, the new patch to the right of it
        let some = false;
        for (let j = 0; j < P && !some; j++) for (let i = 0; i < O; i++) if (filled[(py + j) * w + px + i]) { some = true; break; }
        if (some && px > 0) {
          for (let j = 0; j < P; j++)
            for (let i = 0; i < O; i++) {
              const k = (py + j) * w + px + i;
              const d = filled[k] ? fresh[j * P + i] - relief[k] : 0;
              err[j * O + i] = d * d;
            }
          cutLine(err, cost, O, P);
          let x = 0;
          for (let i = 1; i < O; i++) if (cost[(P - 1) * O + i] < cost[(P - 1) * O + x]) x = i;
          for (let j = P - 1; j >= 0; j--) {
            for (let i = 0; i < x; i++) take[j * P + i] = 0;
            if (j) {
              let nx = x;
              for (let i = Math.max(0, x - 1); i <= Math.min(O - 1, x + 1); i++) if (cost[(j - 1) * O + i] < cost[(j - 1) * O + nx]) nx = i;
              x = nx;
            }
          }
        }
        // the top overlap: a line from its left to its right, the new patch below it
        some = false;
        for (let j = 0; j < O && !some; j++) for (let i = 0; i < P; i++) if (filled[(py + j) * w + px + i]) { some = true; break; }
        if (some && py > 0) {
          for (let i = 0; i < P; i++)
            for (let j = 0; j < O; j++) {
              const k = (py + j) * w + px + i;
              const d = filled[k] ? fresh[j * P + i] - relief[k] : 0;
              err[i * O + j] = d * d;
            }
          cutLine(err, cost, O, P);
          let y = 0;
          for (let j = 1; j < O; j++) if (cost[(P - 1) * O + j] < cost[(P - 1) * O + y]) y = j;
          for (let i = P - 1; i >= 0; i--) {
            for (let j = 0; j < y; j++) take[j * P + i] = 0;
            if (i) {
              let ny = y;
              for (let j = Math.max(0, y - 1); j <= Math.min(O - 1, y + 1); j++) if (cost[(i - 1) * O + j] < cost[(i - 1) * O + ny]) ny = j;
              y = ny;
            }
          }
        }
        for (let j = 0; j < P; j++) for (let i = 0; i < P; i++) if (!filled[(py + j) * w + px + i]) take[j * P + i] = 1;
      }
      // (a narrow feather across the cut, so that no step is left along it)
      const soft = any ? smooth(take, P, P, 1.5) : take;
      for (let j = 0; j < P; j++)
        for (let i = 0; i < P; i++) {
          const k = (py + j) * w + px + i;
          const t = filled[k] ? soft[j * P + i] : 1;
          relief[k] = t * fresh[j * P + i] + (1 - t) * relief[k];
          filled[k] = 1;
        }
    }
  return { broad, relief };
}

const clampGain = (wish: number, has: number) => Math.min(GAIN_HIGH, Math.max(GAIN_LOW, (wish + C1) / (has + C1)));

/** The cost of the cheapest line down a strip (width `ww`, length `hh`) to each of its cells: each step straight on or one cell aside. */
function cutLine(err: Float32Array, cost: Float32Array, ww: number, hh: number) {
  for (let i = 0; i < ww; i++) cost[i] = err[i];
  for (let j = 1; j < hh; j++)
    for (let i = 0; i < ww; i++) {
      let m = cost[(j - 1) * ww + i];
      if (i > 0 && cost[(j - 1) * ww + i - 1] < m) m = cost[(j - 1) * ww + i - 1];
      if (i < ww - 1 && cost[(j - 1) * ww + i + 1] < m) m = cost[(j - 1) * ww + i + 1];
      cost[j * ww + i] = err[j * ww + i] + m;
    }
}
