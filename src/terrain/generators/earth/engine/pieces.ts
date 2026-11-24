/*
 * A map's land laid of whole pieces of the real Earth.
 *
 * The generator's own geography gives a plan: for each block of the map (an eighth of its longer
 * side) how much of it is land, how high the land stands and how rough it is. Here pieces of the
 * Earth that fit the plan are found (each three quarters of the map across, taken whole: its
 * heights, its shores, its valleys as they lie), set down row by row so that each overlaps those
 * before it, and cut along the line through the overlap where the two differ least (image
 * quilting: Efros & Freeman 2001). On the map's own cells the pieces are then THE SAME PLACES read
 * finer (see tiles.ts), joined by their slopes and not their heights: a step at a seam becomes a
 * tilt of the land about it.
 *
 * Nothing of a piece's relief is parted from the broad forms it lies on, and no relief of another
 * place is laid over it: land that was is told from the Earth at once, at every scale, however it
 * is done (measured: a network taught to tell made land from the Earth's own is right 95 times in
 * a hundred about relief laid over other broad forms, and little better than chance about whole
 * pieces joined by their slopes).
 *
 * Places people know at sight are not taken (knownPlaces.ts); what is taken is turned, mirrored
 * and mildly bent (earth.ts).
 */
import { DEPTH, PICTURE_SCALE, PIECE_BLOCKS, PIECE_TAPS, PLAN_SCALE, bendOf, candidates, earthAt, placeAt, planHigh, planRough, rootOf, type Bend, type Earth, type Place } from './earth';
import type { Job } from './tiles';


/** A block of the plan is this many cells of the canvas a side. */
export const BLOCK = 16;
/** A piece's side, and how far it overlaps its neighbours, cells of the canvas. */
export const PIECE = PIECE_BLOCKS * BLOCK;
const OVERLAP = 2 * BLOCK;
const STRIDE = PIECE - OVERLAP;
/** Of the pieces that fit best by their coarse pictures, this many are set against the cells themselves. */
const KEEP = 24;
/**
 * Of those a piece is chosen by its seams: what the two lands differ by along them counts this
 * many times, the rest of the overlap little. What shows of a join is its seam: a piece that fits
 * the overlap well on the whole but has land where its neighbour has sea all along the seam's way
 * makes a shore of the seam, a line no shore of the Earth runs along. (Counted 4 times, such
 * shores made 10 km of a map's shores; counted 16 times, 5 km; more than that, or more pieces
 * tried, gains little and lets the plan's share of land stray.)
 */
const CUT_WEIGHT = 16;
/**
 * Along a seam the two lands' grain counts beside their heights: how rough each is in the small
 * (see `cellGrain`). Two lands of one height and of different grain, a rough one against a
 * smooth one, show their seam as a line across the land, the more so as a line of least cost
 * between them, which differ alike all about, is a ruled one. With the grain counted the seam
 * keeps to ground where the two are alike in it, and a piece is the likelier chosen the more
 * alike it is there (the seams' cost is what a piece is chosen by): across a seam the land's
 * grain then changes 1.9 times, where it changed 2.3 times and changes 1.45 times within a
 * piece; and a tenth of the seams' length across land runs by the ruler, where a quarter did.
 * The weight is that of the difference of the logarithms, squared, against the same of root heights.
 */
const SEAM_GRAIN = 0.2;
/**
 * And a cell of a seam that has land in one of the two and sea in the other counts this much
 * more: with the grain to weigh as well, a seam would sooner make a short shore than cross
 * unlike land.
 */
const SEAM_SHORE = 1;
/** (a step of this much, m, and less between cells is level land: no grain to tell) */
const GRAIN_FLOOR = 5;
/** A block of the plan weighs this much, against 1 for a sixteenth of a block of the overlap. */
const PLAN_WEIGHT = 6;
/**
 * And where the plan says no land at all, or land all over, the block's share of land weighs
 * this many times more: an island keeps off its map's frame, a sea stays open, a land without a
 * sea has none.
 */
const SURE = 6;
/** By a sea map's frame (see `QuiltOptions.island`) a point of a piece's picture is to be sea: this weight, against the same; and a cell of land on the frame itself weighs this much when the pieces that fit best are set against the cells. */
const FRAME_WEIGHT = 24;
const FRAME_CELL = 2;
/** (the sea by a frame, as pieces are compared: see `rootOf`) */
const FRAME_SEA = -0.25;
/** (a point of a piece's coarse picture stands for four such sixteenths) */
const PICTURE_WEIGHT = (BLOCK * BLOCK) / (PIECE_TAPS / PIECE_BLOCKS) ** 2 / 16;

/** What a map's land is to be, block by block (blocks of BLOCK cells of the canvas): see `planOf`. */
export interface Plan {
  bw: number;
  bh: number;
  /** How much of each block is land, 0..1. */
  share: Float32Array;
  /** How high its land stands (`planHigh` of its mean height) and how rough it is (`planRough` of the spread of its heights); 0 where there is none. */
  high: Float32Array;
  rough: Float32Array;
  /** How much each block counts: 0 where the plan says nothing. */
  weight: Float32Array;
}

/** The plan a field of heights makes (cells of the canvas, the sea at or below zero; NaN: nothing is said of the cell). */
export function planOf(h: Float32Array, cw: number, ch: number): Plan {
  const bw = Math.ceil(cw / BLOCK);
  const bh = Math.ceil(ch / BLOCK);
  const plan: Plan = { bw, bh, share: new Float32Array(bw * bh), high: new Float32Array(bw * bh), rough: new Float32Array(bw * bh), weight: new Float32Array(bw * bh) };
  for (let bj = 0; bj < bh; bj++)
    for (let bi = 0; bi < bw; bi++) {
      let all = 0;
      let land = 0;
      let sum = 0;
      let square = 0;
      for (let j = bj * BLOCK; j < Math.min(ch, (bj + 1) * BLOCK); j++)
        for (let i = bi * BLOCK; i < Math.min(cw, (bi + 1) * BLOCK); i++) {
          const v = h[j * cw + i];
          if (v !== v) continue;
          all++;
          if (v > 0) {
            land++;
            sum += v;
            square += v * v;
          }
        }
      const k = bj * bw + bi;
      plan.weight[k] = all / (BLOCK * BLOCK);
      if (!all) continue;
      plan.share[k] = land / all;
      if (land) {
        const mean = sum / land;
        plan.high[k] = planHigh(mean);
        plan.rough[k] = planRough(Math.sqrt(Math.max(0, square / land - mean * mean)));
      }
    }
  return plan;
}

/** A piece as it lies on the canvas: the place it is, and the canvas cell of its window's corner. */
export interface Piece extends Place {
  x0: number;
  y0: number;
}

/** A land laid: its pieces, and which of them each cell of the canvas is taken from. */
export interface Laid {
  /** A canvas cell's side, km. */
  km: number;
  cw: number;
  ch: number;
  pieces: Piece[];
  owner: Int8Array;
  /** The land as the pieces give it on the canvas's cells, cut at the seams, m (the sea no deeper than DEPTH). */
  hard: Float32Array;
}

/** No piece of the Earth could be had for some part of a plan (whoever asked makes the land some other way). */
export class NoPiece extends Error {}

export interface QuiltOptions {
  seed: number;
  /** The map is to be land all over: only pieces without a sea are taken. */
  allLand?: boolean;
  /** Take only pieces of this part of the Earth (see `Candidates.fold`): the judge's rig. */
  fold?: number;
  /** Ground no piece may touch (the judge's rig: the ground its exam is cut from). */
  withheld?: (lat: number, lon: number) => boolean;
  /**
   * The map lies in the sea: its rectangle on the canvas (cells), within which the land is to
   * keep off the edge. (A plan's blocks cannot say it: an island may fill its map to within a few
   * km of the frame.)
   */
  island?: { x0: number; y0: number; x1: number; y1: number };
}

/** Where on the canvas point (i, j) of a lattice of n points a side falls in a piece's own frame, turned and mirrored: the lattice's index there. */
function turned(n: number, turn: number, mirror: boolean): Int32Array {
  const out = new Int32Array(n * n);
  const c = (n - 1) / 2;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const u = mirror ? c - i : i - c;
      const v = j - c;
      const ub = turn === 0 ? u : turn === 1 ? -v : turn === 2 ? -u : v;
      const vb = turn === 0 ? v : turn === 1 ? u : turn === 2 ? -v : -u;
      out[j * n + i] = Math.round(vb + c) * n + Math.round(ub + c);
    }
  return out;
}

/**
 * A piece's window on the canvas's cells: PIECE × PIECE heights, m. A cell is land if half of
 * its ground is, its height then the mean height of that land; a cell of sea holds its mean depth
 * (no deeper than DEPTH).
 */
export function pieceCells(e: Earth, p: Place, bend: Bend | null, km: number, out: Float32Array): void {
  const at = new Float64Array(2);
  for (let j = 0; j < PIECE; j++)
    for (let i = 0; i < PIECE; i++) {
      let land = 0;
      let sumLand = 0;
      let sumSea = 0;
      for (let b = 0; b < 2; b++)
        for (let a = 0; a < 2; a++) {
          placeAt(e, p, bend, (i + 0.25 + 0.5 * a - PIECE / 2) * km, (j + 0.25 + 0.5 * b - PIECE / 2) * km, at);
          const v = earthAt(e, at[0], at[1]);
          if (v > 0) {
            land++;
            sumLand += v;
          } else sumSea += v;
        }
      out[j * PIECE + i] = land >= 2 ? Math.max(1, sumLand / land) : Math.max(-DEPTH, Math.min(-1, sumSea / (4 - land)));
    }
}

/**
 * The grain of a land cell by cell over a piece's ground: of each cell of land the logarithm of
 * its mean step of height to its neighbours of land (twice as rough counts alike on a plain and
 * in mountains); NaN where there is no land, or none beside it. On the Earth the step between
 * cells of 4 km tells the spread of height within them, the roughness the eye sees on a map, to
 * a factor of 1.2. `at(i, j)`: the height at a cell, NaN where there is none.
 */
export function cellGrain(at: (i: number, j: number) => number): Float32Array {
  const out = new Float32Array(PIECE * PIECE).fill(NaN);
  for (let j = 0; j < PIECE; j++)
    for (let i = 0; i < PIECE; i++) {
      const v = at(i, j);
      if (!(v > 0)) continue;
      let n = 0;
      let sum = 0;
      for (let side = 0; side < 4; side++) {
        const o = at(i + (side === 0 ? 1 : side === 1 ? -1 : 0), j + (side === 2 ? 1 : side === 3 ? -1 : 0));
        if (!(o > 0)) continue;
        n++;
        sum += Math.abs(v - o);
      }
      if (n >= 2) out[j * PIECE + i] = Math.log(GRAIN_FLOOR + sum / n);
    }
  return out;
}

/**
 * What two lands differ by at a cell of a seam (their heights there, m, and their grain): by
 * their heights as pieces are compared (`rootOf`), by their grain, and the more where one is
 * land and the other sea.
 */
export const seamCost = (a: number, b: number, grainA: number, grainB: number): number => {
  const d = rootOf(a) - rootOf(b);
  const g = grainA - grainB;
  return d * d + (a > 0 !== b > 0 ? SEAM_SHORE : 0) + (g === g ? SEAM_GRAIN * g * g : 0);
};

/** A step of a seam's line costs this much besides what the two pieces differ by there; and up to this much more by a lot that changes over a few cells. */
const STEP_COST = 0.002;
const WANDER = 0.02;

/**
 * A seam: the line of least summed cost from the first row of `cost` (h rows of w) to the last,
 * free to turn any way (to its eight neighbours, back as well as on), and the cells on the first
 * column's side of it: 1 for those, 0 for the line and what lies beyond; with what the two pieces
 * differ by along the line, summed. The line may go round a cape or up a bay to cross a shore
 * where both pieces have it (a line held to one cell a row and one sideways cannot, and cuts land
 * off straight). Where the pieces differ alike whichever way it goes, a small lot turns it.
 */
export function cutLine(cost: Float32Array, w: number, h: number, seed: number): { side: Uint8Array; cost: number } {
  const n = w * h;
  const c = new Float32Array(n);
  // (the lot: a smooth field, a value at every sixth cell)
  const G = 6;
  const lot = (i: number, j: number) => {
    let x = Math.imul(i * 73856093 + j * 19349663 + seed, 0x9e3779b1);
    x = Math.imul(x ^ (x >>> 15), 0x85ebca6b);
    return ((x ^ (x >>> 13)) >>> 0) / 4294967296;
  };
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const u = i / G;
      const v = j / G;
      const iu = Math.floor(u);
      const iv = Math.floor(v);
      const fu = u - iu;
      const fv = v - iv;
      const noise = (lot(iu, iv) * (1 - fu) + lot(iu + 1, iv) * fu) * (1 - fv) + (lot(iu, iv + 1) * (1 - fu) + lot(iu + 1, iv + 1) * fu) * fv;
      c[j * w + i] = cost[j * w + i] + STEP_COST + WANDER * noise;
    }
  const dist = new Float64Array(n).fill(Infinity);
  const from = new Int32Array(n).fill(-1);
  const done = new Uint8Array(n);
  // (a heap of cells by the distance each was put in with: a cell reached again by a shorter way is put in again, and its older entry passed over when it comes up)
  const cellOf: number[] = [];
  const keyOf: number[] = [];
  const push = (k: number, key: number) => {
    let a = cellOf.length;
    cellOf.push(k);
    keyOf.push(key);
    while (a > 0) {
      const b = (a - 1) >> 1;
      if (keyOf[b] <= key) break;
      cellOf[a] = cellOf[b];
      keyOf[a] = keyOf[b];
      a = b;
    }
    cellOf[a] = k;
    keyOf[a] = key;
  };
  const pop = () => {
    const top = cellOf[0];
    const k = cellOf.pop()!;
    const key = keyOf.pop()!;
    const m = cellOf.length;
    if (m) {
      let a = 0;
      for (;;) {
        let l = 2 * a + 1;
        if (l >= m) break;
        if (l + 1 < m && keyOf[l + 1] < keyOf[l]) l++;
        if (keyOf[l] >= key) break;
        cellOf[a] = cellOf[l];
        keyOf[a] = keyOf[l];
        a = l;
      }
      cellOf[a] = k;
      keyOf[a] = key;
    }
    return top;
  };
  for (let i = 0; i < w; i++) {
    dist[i] = c[i];
    push(i, c[i]);
  }
  let end = -1;
  while (cellOf.length) {
    const k = pop();
    if (done[k]) continue;
    done[k] = 1;
    const j = (k / w) | 0;
    const i = k - j * w;
    if (j === h - 1) {
      end = k;
      break;
    }
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ii = i + di;
        const jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= w || jj >= h) continue;
        const q = jj * w + ii;
        if (done[q]) continue;
        const d = dist[k] + c[q] * (di && dj ? Math.SQRT2 : 1);
        if (d < dist[q]) {
          dist[q] = d;
          from[q] = k;
          push(q, d);
        }
      }
  }
  const line = new Uint8Array(n);
  let summed = 0;
  for (let k = end; k >= 0; k = from[k]) {
    line[k] = 1;
    summed += cost[k];
  }
  // the first column's side: what is reached from it without crossing the line (by rows and columns: the line's diagonal steps hold)
  const side = new Uint8Array(n);
  const stack: number[] = [];
  for (let j = 0; j < h; j++)
    if (!line[j * w]) {
      side[j * w] = 1;
      stack.push(j * w);
    }
  while (stack.length) {
    const k = stack.pop()!;
    const j = (k / w) | 0;
    const i = k - j * w;
    for (const q of [i > 0 ? k - 1 : -1, i + 1 < w ? k + 1 : -1, j > 0 ? k - w : -1, j + 1 < h ? k + w : -1]) {
      if (q < 0 || side[q] || line[q]) continue;
      side[q] = 1;
      stack.push(q);
    }
  }
  return { side, cost: summed };
}

/**
 * A land for a plan: pieces of the Earth, each fitting the plan under it and the pieces laid
 * before it, cut where they differ least. `km`: the side of a cell of the canvas (the plan's
 * blocks are BLOCK of them).
 */
export function quilt(e: Earth, plan: Plan, km: number, o: QuiltOptions): Laid {
  // (the same pieces to choose from for every map of a size, whatever its seed: found once, kept)
  const C = candidates(e, PIECE * km, 1);
  const span = (blocks: number) => Math.max(0, Math.ceil((blocks * BLOCK - PIECE) / STRIDE)) + 1;
  const npx = span(plan.bw);
  const npy = span(plan.bh);
  const cw = (npx - 1) * STRIDE + PIECE;
  const ch = (npy - 1) * STRIDE + PIECE;
  const canvas = new Float32Array(cw * ch);
  const filled = new Uint8Array(cw * ch);
  const owner = new Int8Array(cw * ch).fill(-1);
  const hard = new Float32Array(cw * ch);
  const pieces: Piece[] = [];
  const nT = PIECE_TAPS * PIECE_TAPS;
  const nB = PIECE_BLOCKS * PIECE_BLOCKS;
  const tapCells = PIECE / PIECE_TAPS;
  let state = (o.seed ^ 0x51ed270b) >>> 0;
  const lot = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let r = Math.imul(state ^ (state >>> 15), 1 | state);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
  // (which pieces may be taken at all)
  const may = new Uint8Array(C.n);
  for (let k = 0; k < C.n; k++) {
    if (C.known[k] || (o.fold !== undefined && C.fold[k] !== o.fold)) continue;
    if (o.allLand) {
      let all = true;
      for (let t = 0; t < nB && all; t++) if (C.plan[k * 3 * nB + t] < 255) all = false;
      if (!all) continue;
    }
    may[k] = 1;
  }
  // (1: not on withheld ground; 2: on it; 0: not looked at yet)
  const held = new Uint8Array(C.n);
  const at = new Float64Array(2);
  const free = (k: number) => {
    if (!o.withheld) return true;
    if (!held[k]) {
      held[k] = 1;
      const p: Place = { lat: C.lat[k], lon: C.lon[k], theta: C.theta[k], turn: 0, mirror: false, bend: 0 };
      // (nine points a side over the piece and a margin its bending may reach)
      const half = (PIECE * km) / 2 + 30;
      for (let b = 0; b < 9 && held[k] === 1; b++)
        for (let a = 0; a < 9; a++) {
          placeAt(e, p, null, (a / 4 - 1) * half, (b / 4 - 1) * half, at);
          if (o.withheld(at[0], at[1])) {
            held[k] = 2;
            break;
          }
        }
    }
    return held[k] === 1;
  };
  const turns: { turn: number; mirror: boolean; taps: Int32Array; blocks: Int32Array }[] = [];
  for (let m = 0; m < 2; m++) for (let t = 0; t < 4; t++) turns.push({ turn: t, mirror: m === 1, taps: turned(PIECE_TAPS, t, m === 1), blocks: turned(PIECE_BLOCKS, t, m === 1) });
  const w = new Float32Array(PIECE * PIECE);
  const kmDeg = (e.earthKm * Math.PI) / 180;
  for (let py = 0; py < npy; py++)
    for (let px = 0; px < npx; px++) {
      const x0 = px * STRIDE;
      const y0 = py * STRIDE;
      // ---- what the piece is to be like: the plan under it, and what is laid there already
      const tp = new Float32Array(3 * nB);
      const tm = new Float32Array(nB);
      for (let bj = 0; bj < PIECE_BLOCKS; bj++)
        for (let bi = 0; bi < PIECE_BLOCKS; bi++) {
          const gi = x0 / BLOCK + bi;
          const gj = y0 / BLOCK + bj;
          if (gi >= plan.bw || gj >= plan.bh) continue;
          const g = gj * plan.bw + gi;
          const t = bj * PIECE_BLOCKS + bi;
          tm[t] = plan.weight[g];
          tp[t] = plan.share[g];
          tp[nB + t] = plan.high[g];
          tp[2 * nB + t] = plan.rough[g];
        }
      const ov = new Float32Array(nT);
      const om = new Float32Array(nT);
      let any = false;
      for (let tj = 0; tj < PIECE_TAPS; tj++)
        for (let ti = 0; ti < PIECE_TAPS; ti++) {
          let got = 0;
          let sum = 0;
          for (let b = 0; b < tapCells; b++)
            for (let a = 0; a < tapCells; a++) {
              const k = (y0 + tj * tapCells + b) * cw + x0 + ti * tapCells + a;
              if (filled[k]) {
                got++;
                sum += rootOf(canvas[k]);
              }
            }
          if (got === tapCells * tapCells) {
            om[tj * PIECE_TAPS + ti] = 1;
            ov[tj * PIECE_TAPS + ti] = sum / got;
            any = true;
          }
        }
      // (a sea map's frame: the points of the piece's picture that lie along it, inside the map)
      const byFrame = new Uint8Array(nT);
      let framed = false;
      if (o.island)
        for (let tj = 0; tj < PIECE_TAPS; tj++)
          for (let ti = 0; ti < PIECE_TAPS; ti++) {
            const ax = x0 + ti * tapCells;
            const ay = y0 + tj * tapCells;
            if (ax < o.island.x0 || ay < o.island.y0 || ax + tapCells > o.island.x1 || ay + tapCells > o.island.y1) continue;
            if (ax < o.island.x0 + tapCells || ay < o.island.y0 + tapCells || ax + 2 * tapCells > o.island.x1 || ay + 2 * tapCells > o.island.y1) {
              byFrame[tj * PIECE_TAPS + ti] = 1;
              framed = true;
            }
          }
      // ---- the pieces that fit best by their coarse pictures and the plan, in any of the eight turns
      const best: { err: number; k: number; t: number; seen: number }[] = [];
      let bound = Infinity;
      const qPlan = new Float32Array(3 * nB);
      const wPlan = new Float32Array(3 * nB);
      const qPic = new Float32Array(nT);
      const iPlan = new Int32Array(3 * nB);
      const iPic = new Int32Array(nT);
      const iSea = new Int32Array(nT);
      turns.forEach((T, t) => {
        // (the piece as it lies against the place turned = the place turned back against the piece as it lies)
        let nPlan = 0;
        let nPic = 0;
        let nSea = 0;
        if (framed) for (let q = 0; q < nT; q++) if (byFrame[q]) iSea[nSea++] = T.taps[q];
        const seaAt = PICTURE_SCALE * FRAME_SEA;
        const wSea = FRAME_WEIGHT / (PICTURE_SCALE * PICTURE_SCALE);
        for (let b = 0; b < nB; b++) {
          if (tm[b] <= 0) continue;
          const to = T.blocks[b];
          const sure = tp[b] <= 0.001 || tp[b] >= 0.999 ? SURE : 1;
          for (let c = 0; c < 3; c++) {
            iPlan[nPlan++] = c * nB + to;
            qPlan[c * nB + to] = PLAN_SCALE[c] * tp[c * nB + b];
            wPlan[c * nB + to] = (PLAN_WEIGHT * tm[b] * (c === 0 ? sure : 1)) / (PLAN_SCALE[c] * PLAN_SCALE[c]);
          }
        }
        for (let q = 0; q < nT; q++) {
          if (!om[q]) continue;
          const to = T.taps[q];
          iPic[nPic++] = to;
          qPic[to] = PICTURE_SCALE * ov[q];
        }
        const wPic = PICTURE_WEIGHT / (PICTURE_SCALE * PICTURE_SCALE);
        for (let k = 0; k < C.n; k++) {
          if (!may[k]) continue;
          let err = 0;
          const pb = k * 3 * nB;
          for (let q = 0; q < nPlan; q++) {
            const idx = iPlan[q];
            const d = C.plan[pb + idx] - qPlan[idx];
            err += wPlan[idx] * d * d;
          }
          if (err >= bound) continue;
          let seen = 0;
          const cb = k * nT;
          // (land by the frame of a map that lies in the sea: the higher, the worse)
          for (let q = 0; q < nSea; q++) {
            const d = C.picture[cb + iSea[q]] - seaAt;
            if (d > 0) err += wSea * d * d;
          }
          if (err >= bound) continue;
          for (let q = 0; q < nPic; q++) {
            const idx = iPic[q];
            const d = C.picture[cb + idx] - qPic[idx];
            seen += d * d;
          }
          seen *= wPic;
          err += seen;
          if (err >= bound) continue;
          // (no place twice on a map: nor one that overlaps a place already taken)
          let twice = false;
          for (const p of pieces) {
            let d = C.lon[k] - p.lon;
            d -= 360 * Math.round(d / 360);
            if (Math.abs(C.lat[k] - p.lat) * kmDeg < PIECE * km && Math.abs(d) * kmDeg * Math.cos((p.lat * Math.PI) / 180) < PIECE * km) twice = true;
          }
          if (twice || !free(k)) continue;
          let q = best.length;
          while (q > 0 && best[q - 1].err > err) q--;
          best.splice(q, 0, { err, k, t, seen });
          if (best.length > KEEP) best.length = KEEP;
          if (best.length === KEEP) bound = best[KEEP - 1].err;
        }
      });
      if (!best.length) throw new NoPiece('no piece of the Earth fits the plan');
      // (the grain, cell by cell, of what lies under the piece)
      const lying = any ? cellGrain((i, j) => (x0 + i >= 0 && y0 + j >= 0 && x0 + i < cw && y0 + j < ch && filled[(y0 + j) * cw + x0 + i] ? canvas[(y0 + j) * cw + x0 + i] : NaN)) : null;
      // ---- the seams of a piece (its cells and their grain) with what lies to the left and above, where the two differ least:
      // which of its cells it takes, and what the seams cost
      const seamsOf = (cells: Float32Array, grain: Float32Array) => {
        const take = new Uint8Array(PIECE * PIECE).fill(1);
        let sum = 0;
        const differ = (i: number, j: number) => seamCost(cells[j * PIECE + i], canvas[(y0 + j) * cw + x0 + i], grain[j * PIECE + i], lying![j * PIECE + i]);
        if (px > 0) {
          const cost = new Float32Array(PIECE * OVERLAP);
          for (let j = 0; j < PIECE; j++) for (let i = 0; i < OVERLAP; i++) cost[j * OVERLAP + i] = differ(i, j);
          const cut = cutLine(cost, OVERLAP, PIECE, (o.seed ^ Math.imul(pieces.length + 1, 0x632be5ab)) | 0);
          sum += cut.cost;
          for (let j = 0; j < PIECE; j++) for (let i = 0; i < OVERLAP; i++) if (cut.side[j * OVERLAP + i]) take[j * PIECE + i] = 0;
        }
        if (py > 0) {
          const cost = new Float32Array(PIECE * OVERLAP);
          for (let i = 0; i < PIECE; i++) for (let j = 0; j < OVERLAP; j++) cost[i * OVERLAP + j] = differ(i, j);
          const cut = cutLine(cost, OVERLAP, PIECE, (o.seed ^ Math.imul(pieces.length + 1, 0x2545f491)) | 0);
          sum += cut.cost;
          for (let i = 0; i < PIECE; i++) for (let j = 0; j < OVERLAP; j++) if (cut.side[i * OVERLAP + j]) take[j * PIECE + i] = 0;
        }
        return { take, cost: sum };
      };
      // ---- of those, the one whose seams with what lies there cost least (of near equals, one by lot)
      const tried: { err: number; cells: Float32Array; place: Place; grain: Float32Array }[] = [];
      for (const b of best) {
        const place: Place = { lat: C.lat[b.k], lon: C.lon[b.k], theta: C.theta[b.k], turn: turns[b.t].turn, mirror: turns[b.t].mirror, bend: (Math.imul(b.k + 1, 0x9e3779b1) ^ o.seed) >>> 0 };
        pieceCells(e, place, bendOf(place.bend, (PIECE * km) / 2), km, w);
        let fine = 0;
        if (any)
          for (let j = 0; j < PIECE; j++)
            for (let i = 0; i < PIECE; i++) {
              const k = (y0 + j) * cw + x0 + i;
              if (!filled[k]) continue;
              const d = rootOf(w[j * PIECE + i]) - rootOf(canvas[k]);
              fine += d * d;
            }
        let onFrame = 0;
        if (o.island)
          for (let j = 0; j < PIECE; j++)
            for (let i = 0; i < PIECE; i++) {
              const ax = x0 + i;
              const ay = y0 + j;
              if (ax < o.island.x0 || ay < o.island.y0 || ax >= o.island.x1 || ay >= o.island.y1) continue;
              if ((ax < o.island.x0 + 2 || ay < o.island.y0 + 2 || ax >= o.island.x1 - 2 || ay >= o.island.y1 - 2) && w[j * PIECE + i] > 0) onFrame++;
            }
        const grain = cellGrain((i, j) => (i >= 0 && j >= 0 && i < PIECE && j < PIECE ? w[j * PIECE + i] : NaN));
        // (the seams count most; the rest of the overlap a little, the plan and a sea map's frame as before)
        const fit = any ? CUT_WEIGHT * seamsOf(w, grain).cost + fine / 64 : 0;
        tried.push({ err: fit + (b.err - b.seen) + FRAME_CELL * onFrame, cells: w.slice(), place, grain });
      }
      tried.sort((a, b) => a.err - b.err);
      const near = tried.filter((c) => c.err <= tried[0].err * 1.05 + 1e-6);
      const taken = near[Math.floor(lot() * near.length)];
      const cells = taken.cells;
      const take = seamsOf(cells, taken.grain).take;
      const soft = new Float32Array(PIECE * PIECE);
      for (let j = 0; j < PIECE; j++)
        for (let i = 0; i < PIECE; i++) {
          const k = (y0 + j) * cw + x0 + i;
          if (!filled[k]) take[j * PIECE + i] = 1;
          soft[j * PIECE + i] = take[j * PIECE + i];
          if (take[j * PIECE + i]) {
            owner[k] = pieces.length;
            hard[k] = cells[j * PIECE + i];
          }
        }
      // (the canvas the next pieces are set against: the seam softened over a few cells, where both lie)
      if (any) {
        const next = new Float32Array(PIECE * PIECE);
        for (let pass = 0; pass < 3; pass++) {
          for (let j = 0; j < PIECE; j++)
            for (let i = 0; i < PIECE; i++) {
              const l = soft[j * PIECE + Math.max(0, i - 1)];
              const r = soft[j * PIECE + Math.min(PIECE - 1, i + 1)];
              const u = soft[Math.max(0, j - 1) * PIECE + i];
              const d = soft[Math.min(PIECE - 1, j + 1) * PIECE + i];
              next[j * PIECE + i] = (4 * soft[j * PIECE + i] + l + r + u + d) / 8;
            }
          soft.set(next);
        }
      }
      for (let j = 0; j < PIECE; j++)
        for (let i = 0; i < PIECE; i++) {
          const k = (y0 + j) * cw + x0 + i;
          const t = filled[k] ? soft[j * PIECE + i] : 1;
          canvas[k] = t * cells[j * PIECE + i] + (1 - t) * canvas[k];
          filled[k] = 1;
        }
      pieces.push({ ...taken.place, x0, y0 });
    }
  return { km, cw, ch, pieces, owner, hard };
}

// ---- the laid land on a map's own cells

/**
 * A grid the laid land is wanted on: `w` × `h` cells, each `cell` of the canvas's cells a side,
 * its first cell's corner at (`x0`, `y0`) of the canvas.
 */
export interface Target {
  x0: number;
  y0: number;
  cell: number;
  w: number;
  h: number;
}

/** The seams are drawn on a lattice this many times finer than the canvas, rounded over half a canvas cell. */
const SUB = 4;

/**
 * How much each piece holds of each point of the canvas, on a lattice SUB times finer: 1 deep in
 * its own ground, 0 deep in another's, between across a seam (whose steps of a canvas cell are
 * so rounded off). A point is of the piece that holds most of it.
 */
export function holds(laid: Laid): Float32Array[] {
  const sw = laid.cw * SUB;
  const sh = laid.ch * SUB;
  const sigma = SUB / 2;
  const R = Math.ceil(3 * sigma);
  const kernel = new Float32Array(2 * R + 1);
  let sum = 0;
  for (let k = -R; k <= R; k++) sum += kernel[k + R] = Math.exp(-(k * k) / (2 * sigma * sigma));
  for (let k = 0; k <= 2 * R; k++) kernel[k] /= sum;
  return laid.pieces.map((_, p) => {
    const a = new Float32Array(sw * sh);
    const b = new Float32Array(sw * sh);
    for (let j = 0; j < sh; j++) {
      const row = ((j / SUB) | 0) * laid.cw;
      for (let i = 0; i < sw; i++) a[j * sw + i] = laid.owner[row + ((i / SUB) | 0)] === p ? 1 : 0;
    }
    for (let j = 0; j < sh; j++)
      for (let i = 0; i < sw; i++) {
        let v = 0;
        for (let k = -R; k <= R; k++) v += kernel[k + R] * a[j * sw + Math.max(0, Math.min(sw - 1, i + k))];
        b[j * sw + i] = v;
      }
    for (let j = 0; j < sh; j++)
      for (let i = 0; i < sw; i++) {
        let v = 0;
        for (let k = -R; k <= R; k++) v += kernel[k + R] * b[Math.max(0, Math.min(sh - 1, j + k)) * sw + i];
        a[j * sw + i] = v;
      }
    return a;
  });
}

/** How much of a point of the canvas each piece holds (see `holds`), into `out`. */
function heldAt(laid: Laid, hold: Float32Array[], cx: number, cy: number, out: Float32Array): void {
  const sw = laid.cw * SUB;
  const sh = laid.ch * SUB;
  const u = Math.max(0, Math.min(sw - 1.001, cx * SUB - 0.5));
  const v = Math.max(0, Math.min(sh - 1.001, cy * SUB - 0.5));
  const i = Math.floor(u);
  const j = Math.floor(v);
  const fx = u - i;
  const fy = v - j;
  const k = j * sw + i;
  for (let p = 0; p < hold.length; p++) {
    const a = hold[p];
    out[p] = (a[k] * (1 - fx) + a[k + 1] * fx) * (1 - fy) + (a[k + sw] * (1 - fx) + a[k + sw + 1] * fx) * fy;
  }
}

/** Which piece each cell of a grid is taken from. */
export function ownersOn(laid: Laid, hold: Float32Array[], t: Target): Int8Array {
  const out = new Int8Array(t.w * t.h);
  const held = new Float32Array(hold.length);
  for (let j = 0; j < t.h; j++)
    for (let i = 0; i < t.w; i++) {
      heldAt(laid, hold, t.x0 + (i + 0.5) * t.cell, t.y0 + (j + 0.5) * t.cell, held);
      let best = 0;
      for (let p = 1; p < held.length; p++) if (held[p] > held[best]) best = p;
      out[j * t.w + i] = best;
    }
  return out;
}


/** A piece's cells to be read on a grid (see tiles.ts), and where its rectangle lies on the grid. */
export interface PieceJob extends Job {
  piece: number;
  /** The grid's cell of the rectangle's first. */
  i0: number;
  j0: number;
}

/**
 * What is to be read of each piece on a grid: every cell that `wants` it, and `margin` cells
 * about them (the cells next beyond a seam: the pieces are joined by their slopes there).
 */
export function jobsOn(laid: Laid, t: Target, wants: (piece: number, k: number) => boolean, margin: number): PieceJob[] {
  const jobs: PieceJob[] = [];
  laid.pieces.forEach((piece, p) => {
    const from = new Int32Array(t.h).fill(t.w);
    const to = new Int32Array(t.h).fill(-1);
    let any = false;
    for (let j = 0; j < t.h; j++)
      for (let i = 0; i < t.w; i++)
        if (wants(p, j * t.w + i)) {
          if (i < from[j]) from[j] = i;
          to[j] = i;
          any = true;
        }
    if (!any) return;
    // (each row's cells, and `margin` more each way and from the rows `margin` above and below)
    const a = new Int32Array(t.h).fill(t.w);
    const b = new Int32Array(t.h).fill(-1);
    for (let j = 0; j < t.h; j++)
      for (let q = Math.max(0, j - margin); q <= Math.min(t.h - 1, j + margin); q++)
        if (to[q] >= 0) {
          a[j] = Math.min(a[j], Math.max(0, from[q] - margin));
          b[j] = Math.max(b[j], Math.min(t.w - 1, to[q] + margin));
        }
    let i0 = t.w;
    let i1 = -1;
    let j0 = t.h;
    let j1 = -1;
    for (let j = 0; j < t.h; j++)
      if (b[j] >= 0) {
        i0 = Math.min(i0, a[j]);
        i1 = Math.max(i1, b[j]);
        j0 = Math.min(j0, j);
        j1 = j;
      }
    const w = i1 - i0 + 1;
    const h = j1 - j0 + 1;
    const spans = new Int32Array(2 * h);
    for (let j = 0; j < h; j++)
      if (b[j0 + j] >= 0) {
        spans[2 * j] = a[j0 + j] - i0;
        spans[2 * j + 1] = b[j0 + j] - i0 + 1;
      }
    const cellKm = t.cell * laid.km;
    const x0 = (t.x0 + (i0 + 0.5) * t.cell - (piece.x0 + PIECE / 2)) * laid.km;
    const y0 = (t.y0 + (j0 + 0.5) * t.cell - (piece.y0 + PIECE / 2)) * laid.km;
    const reachKm = Math.max(Math.abs(x0), Math.abs(x0 + w * cellKm)) + Math.max(Math.abs(y0), Math.abs(y0 + h * cellKm));
    jobs.push({ place: piece, reachKm, cellKm, x0, y0, w, h, spans, piece: p, i0, j0 });
  });
  return jobs;
}

/** The pieces are joined so that their heights hold over this many canvas cells and more (47 km on a map of 500). */
const JOIN_OVER = 12;
/**
 * The two cells of a seam are tied this many times as strongly as cells within a piece: the step
 * wanted across the seam is then had almost in full (all but a twentieth; tied alike, a third of
 * a step that changes from cell to cell along the seam was left, and on level land the seam
 * showed as a line twice as steep as the land beside it), and what the two pieces differ by is
 * taken up within each over the next few cells.
 */
export const SEAM_TIE = 16;
/** A cell that is held (see `joined`) is tied to no correction this strongly, against 1 for its tie to a neighbour. */
export const HELD = 8;
/**
 * Where a seam itself is the shore (a piece's land cut off against another piece's sea), the land
 * comes down to the water over this many km: by somewhat more than its height at the seam, the
 * fall dying away as the square of the way.
 */
const MADE_OVER_KM = 8;
const MADE_DROP = 1.25;

/**
 * The pieces joined by their slopes: the correction D for which hard + D has, from cell to cell,
 * each piece's own step (across a seam the mean of the two pieces' steps), and stays near `hard`
 * over `over` cells and more. `step(k, q)`: the step a seam's two pieces would have from cell k
 * to cell q, less the step `hard` has there (0 inside a piece). `held`: cells that take no
 * correction (and the cells beside them little). Solved coarse to fine (multigrid).
 */
export function joined(w: number, h: number, over: number, edges: (add: (k: number, q: number, e: number) => void) => void, held?: Uint8Array): Float32Array {
  // Levels: each of half as many cells a side as the one before (an odd side's last cell stands
  // alone). On each: the correction, what it is to answer, what is left unanswered; how strongly
  // each cell is tied to the cell on its right and the one below, and how strongly held to zero.
  const ws = [w];
  const hs = [h];
  while (Math.min(ws[ws.length - 1], hs[hs.length - 1]) >= 24 && ws.length < 10) {
    ws.push((ws[ws.length - 1] + 1) >> 1);
    hs.push((hs[hs.length - 1] + 1) >> 1);
  }
  const levels = ws.length - 1;
  const D: Float32Array[] = [];
  const F: Float32Array[] = [];
  const R: Float32Array[] = [];
  const CX: Float32Array[] = [];
  const CY: Float32Array[] = [];
  const M: Float32Array[] = [];
  for (let l = 0; l <= levels; l++) {
    const n = ws[l] * hs[l];
    D.push(new Float32Array(n));
    F.push(new Float32Array(n));
    R.push(new Float32Array(n));
    const cx = new Float32Array(n);
    const cy = new Float32Array(n);
    const m = new Float32Array(n);
    if (l === 0) {
      m.fill(1 / (over * over));
      if (held) for (let k = 0; k < n; k++) if (held[k]) m[k] = HELD;
      for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++) {
          if (i + 1 < w) cx[j * w + i] = 1;
          if (j + 1 < h) cy[j * w + i] = 1;
        }
      const f0 = F[0];
      edges((k, q, e) => {
        if (q === k + 1) cx[k] = SEAM_TIE;
        else cy[k] = SEAM_TIE;
        f0[k] -= SEAM_TIE * e;
        f0[q] += SEAM_TIE * e;
      });
    } else {
      // (a coarse cell is held as its cells together are; two coarse cells are tied half as
      // strongly as the cells along their common side together: their middles lie twice as far apart)
      const fw = ws[l - 1];
      const fh = hs[l - 1];
      const fx = CX[l - 1];
      const fy = CY[l - 1];
      const fm = M[l - 1];
      const cw = ws[l];
      for (let j = 0; j < fh; j++)
        for (let i = 0; i < fw; i++) {
          const k = j * fw + i;
          const c = (j >> 1) * cw + (i >> 1);
          m[c] += fm[k];
          if (i & 1) cx[c] += 0.5 * fx[k];
          if (j & 1) cy[c] += 0.5 * fy[k];
        }
    }
    CX.push(cx);
    CY.push(cy);
    M.push(m);
  }
  const sweep = (l: number, passes: number) => {
    const ww = ws[l];
    const hh = hs[l];
    const d = D[l];
    const f = F[l];
    const cx = CX[l];
    const cy = CY[l];
    const m = M[l];
    for (let pass = 0; pass < 2 * passes; pass++) {
      const colour = pass & 1;
      for (let j = 0; j < hh; j++)
        for (let i = (j + colour) & 1; i < ww; i += 2) {
          const k = j * ww + i;
          let sum = f[k];
          let deg = m[k];
          if (i > 0) {
            sum += cx[k - 1] * d[k - 1];
            deg += cx[k - 1];
          }
          if (i + 1 < ww) {
            sum += cx[k] * d[k + 1];
            deg += cx[k];
          }
          if (j > 0) {
            sum += cy[k - ww] * d[k - ww];
            deg += cy[k - ww];
          }
          if (j + 1 < hh) {
            sum += cy[k] * d[k + ww];
            deg += cy[k];
          }
          d[k] = sum / deg;
        }
    }
  };
  const residual = (l: number): number => {
    const ww = ws[l];
    const hh = hs[l];
    const d = D[l];
    const f = F[l];
    const r = R[l];
    const cx = CX[l];
    const cy = CY[l];
    const m = M[l];
    let norm = 0;
    for (let j = 0; j < hh; j++)
      for (let i = 0; i < ww; i++) {
        const k = j * ww + i;
        let v = f[k] - m[k] * d[k];
        if (i > 0) v -= cx[k - 1] * (d[k] - d[k - 1]);
        if (i + 1 < ww) v -= cx[k] * (d[k] - d[k + 1]);
        if (j > 0) v -= cy[k - ww] * (d[k] - d[k - ww]);
        if (j + 1 < hh) v -= cy[k] * (d[k] - d[k + ww]);
        r[k] = v;
        norm += v * v;
      }
    return Math.sqrt(norm);
  };
  const cycle = (l: number) => {
    if (l === levels) {
      sweep(l, 60);
      return;
    }
    sweep(l, 2);
    residual(l);
    const ww = ws[l];
    const hh = hs[l];
    const cw = ws[l + 1];
    const chh = hs[l + 1];
    const r = R[l];
    const fc = F[l + 1];
    const dc = D[l + 1];
    fc.fill(0);
    for (let j = 0; j < hh; j++) for (let i = 0; i < ww; i++) fc[(j >> 1) * cw + (i >> 1)] += r[j * ww + i];
    dc.fill(0);
    cycle(l + 1);
    // (the coarser level's correction, read between its cells)
    const d = D[l];
    for (let j = 0; j < hh; j++) {
      const cj = j >> 1;
      const nj = Math.max(0, Math.min(chh - 1, cj + (j & 1 ? 1 : -1)));
      for (let i = 0; i < ww; i++) {
        const ci = i >> 1;
        const ni = Math.max(0, Math.min(cw - 1, ci + (i & 1 ? 1 : -1)));
        d[j * ww + i] += 0.5625 * dc[cj * cw + ci] + 0.1875 * (dc[cj * cw + ni] + dc[nj * cw + ci]) + 0.0625 * dc[nj * cw + ni];
      }
    }
    sweep(l, 2);
  };
  const first = residual(0);
  if (first > 0)
    for (let c = 0; c < 30; c++) {
      cycle(0);
      if (residual(0) < 1e-5 * first) break;
    }
  return D[0];
}

/** Cells of land that lie dead level together, this many and more and this much ground, are a lake's water. */
const LAKE_CELLS = 6;
const LAKE_KM2 = 1.5;
const LEVEL = 0.02;
/**
 * And a cell most of whose neighbours are a lake's water, itself within this much of the water's
 * level, m, is water too: level ground beside a level lake, read cell by cell, comes out as a
 * speckle of water and land.
 */
const LAKE_NEAR = 0.5;

/** A lake's water without holes of a cell or two (see LAKE_NEAR). `rawAt(k, l)`: cell k's height as lake l's own piece has it (NaN: not that piece's). */
function closeLakes(lake: Int32Array, h: Float32Array, w: number, hh: number, level: number[], lakeRaw: number[], rawAt: (k: number, l: number) => number): void {
  for (let pass = 0; pass < 2; pass++) {
    const add: number[] = [];
    for (let j = 1; j + 1 < hh; j++)
      for (let i = 1; i + 1 < w; i++) {
        const k = j * w + i;
        if (lake[k] >= 0) continue;
        let l = -1;
        let count = 0;
        for (let q = 0; q < 9; q++) {
          if (q === 4) continue;
          const v = lake[k + ((q % 3) - 1) + (((q / 3) | 0) - 1) * w];
          if (v < 0) continue;
          if (l < 0) l = v;
          if (v === l) count++;
        }
        if (count >= 5 && Math.abs(rawAt(k, l) - lakeRaw[l]) < LAKE_NEAR) add.push(k, l);
      }
    if (!add.length) break;
    for (let q = 0; q < add.length; q += 2) {
      lake[add[q]] = add[q + 1];
      h[add[q]] = level[add[q + 1]];
    }
  }
}
/**
 * The deep of the sea. Down to DEPTH the sea's floor is the pieces' own (their shelves, joined as
 * the land is); beyond a shelf's edge it falls away by a rule, with the distance from the edge: this
 * many m deeper at this many km and more. (The pieces' own deeps, one piece's abyss against
 * another's shelf, would draw every seam across the sea's floor.)
 */
const DEEP_M = 3200;
const DEEP_OVER_KM = 150;
/** (and smoothed over this many km: a distance counted along a grid's eight ways has edges of its own, and they would show as ribs on the floor) */
const DEEP_SMOOTH_KM = 12;
/**
 * The sea's floor is smoothed over this many km, the sea's cells alone (the shore stays where it
 * is): a seam leaves a crease on a floor that has no relief to hide it, and the Earth's own data
 * of the sea's floor is coarse and has the edges of its surveys in it. No map is read by its
 * sea's floor to the cell.
 */
const FLOOR_SMOOTH_KM = 2.5;

/** A field smoothed: the mean over `r` cells each way, three times over (edges held). */
function smoothed(a: Float32Array, w: number, h: number, r: number): Float32Array {
  if (r < 1) return a;
  let src = a;
  for (let pass = 0; pass < 3; pass++) {
    const mid = new Float32Array(w * h);
    const out = new Float32Array(w * h);
    for (let j = 0; j < h; j++) {
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += src[j * w + Math.max(0, Math.min(w - 1, i))];
      for (let i = 0; i < w; i++) {
        mid[j * w + i] = sum / (2 * r + 1);
        sum += src[j * w + Math.min(w - 1, i + r + 1)] - src[j * w + Math.max(0, i - r)];
      }
    }
    for (let i = 0; i < w; i++) {
      let sum = 0;
      for (let j = -r; j <= r; j++) sum += mid[Math.max(0, Math.min(h - 1, j)) * w + i];
      for (let j = 0; j < h; j++) {
        out[j * w + i] = sum / (2 * r + 1);
        sum += mid[Math.min(h - 1, j + r + 1) * w + i] - mid[Math.max(0, j - r) * w + i];
      }
    }
    src = out;
  }
  return src;
}

/** The laid land on a grid. */
export interface Land {
  /** Heights, m; the sea below zero. */
  h: Float32Array;
  owner: Int8Array;
  /** The lakes: of each cell its lake, or -1; of each lake its water's level, m, and (to find it again on a finer grid) its piece and its level as that piece's own data has it. */
  lake: Int32Array;
  level: number[];
  lakePiece: number[];
  lakeRaw: number[];
  /** The joining's correction, and the sea's floor as smoothed (its depth wherever sea is near, NaN elsewhere): for a finer grid over the same land. */
  D: Float32Array;
  floor: Float32Array;
  /** How much the land is let down by a shore a seam makes, m (0 elsewhere). */
  drop: Float32Array;
}

/** Land stands no lower than this, m. */
export const LAND_LEAST = 0.01;
/** Level cells lower than this are no lake's: by a shore the data lies level where it is tide flats, and where it is nothing at all. */
const LAKE_LEAST_M = 1;

/**
 * A cell's height after the joining: the piece's own and the correction; but land stays land (a
 * correction that would take low land down by more than half its height takes only that half:
 * no lagoon opens inland along a seam) and sea stays sea.
 */
const settle = (raw: number, d: number, deep: number) => {
  if (raw > 0) return Math.max(LAND_LEAST, raw + (d < 0 ? d * Math.min(1, raw / (-2 * d)) : d));
  return Math.min(-0.5, Math.max(-DEPTH, raw) + d + deep);
};

/**
 * The laid land on a grid, from the pieces' own cells there (`data`: what `jobsOn` asked for, with
 * a margin of one cell and more): each cell its piece's, the pieces joined by their slopes.
 */
export function landOn(laid: Laid, t: Target, owner: Int8Array, jobs: PieceJob[], data: Float32Array[]): Land {
  const n = t.w * t.h;
  const raw = new Float32Array(n);
  const at = (job: PieceJob, d: Float32Array, i: number, j: number) => {
    const a = i - job.i0;
    const b = j - job.j0;
    return a < 0 || b < 0 || a >= job.w || b >= job.h ? NaN : d[b * job.w + a];
  };
  const of = new Int32Array(laid.pieces.length).fill(-1);
  jobs.forEach((job, q) => (of[job.piece] = q));
  for (let j = 0; j < t.h; j++)
    for (let i = 0; i < t.w; i++) {
      const q = of[owner[j * t.w + i]];
      const v = q < 0 ? NaN : at(jobs[q], data[q], i, j);
      raw[j * t.w + i] = v === v ? v : -1;
    }
  const cut = (v: number) => (v < -DEPTH ? -DEPTH : v);
  // The land is joined with the sea held as it is, and the sea's floor apart with the land held.
  // (Joined all together, what two pieces' seas differ by in depth along a seam, hundreds of
  // metres, lifted or sank the shores beside it: one shore cell in eight stood over 10 m, against
  // one in forty on the Earth. A shore is the sea's level: nothing moves it.)
  const join = (land: boolean) => {
    const mine = (v: number) => v > 0 === land;
    const held = new Uint8Array(n);
    for (let k = 0; k < n; k++) if (!mine(raw[k])) held[k] = 1;
    return joined(
      t.w,
      t.h,
      JOIN_OVER / t.cell,
      (add) => {
        const across = (k: number, q: number, i: number, j: number, i2: number, j2: number) => {
          const a = owner[k];
          const b = owner[q];
          if (a === b || !mine(raw[k]) || !mine(raw[q])) return;
          // (the step wanted: the mean of the steps the two pieces have there themselves, each where it has ground of this sort at both cells)
          let sum = 0;
          let count = 0;
          for (const p of [a, b]) {
            const job = of[p];
            if (job < 0) continue;
            const v0 = at(jobs[job], data[job], i, j);
            const v1 = at(jobs[job], data[job], i2, j2);
            if (v0 === v0 && v1 === v1 && mine(v0) && mine(v1)) {
              sum += cut(v1) - cut(v0);
              count++;
            }
          }
          add(k, q, (count ? sum / count : 0) - (cut(raw[q]) - cut(raw[k])));
        };
        for (let j = 0; j < t.h; j++)
          for (let i = 0; i < t.w; i++) {
            const k = j * t.w + i;
            if (i + 1 < t.w) across(k, k + 1, i, j, i + 1, j);
            if (j + 1 < t.h) across(k, k + t.w, i, j, i, j + 1);
          }
      },
      held,
    );
  };
  const D = join(true);
  // (where there is no sea, its floor needs no joining)
  let DS = D;
  for (let k = 0; k < n; k++)
    if (raw[k] <= 0) {
      DS = join(false);
      break;
    }
  // the deep: how far each cell of deep sea lies from land or shelf (counted along the grid's rows, columns and diagonals), and so how much deeper
  let deep = new Float32Array(n);
  {
    const far = new Float32Array(n);
    let some = false;
    for (let k = 0; k < n; k++)
      if (raw[k] < -0.9 * DEPTH) {
        far[k] = 1e9;
        some = true;
      }
    if (some) {
      const step = (k: number, q: number, d: number) => {
        if (far[q] + d < far[k]) far[k] = far[q] + d;
      };
      for (let j = 0; j < t.h; j++)
        for (let i = 0; i < t.w; i++) {
          const k = j * t.w + i;
          if (!far[k]) continue;
          if (i > 0) step(k, k - 1, 1);
          if (j > 0) step(k, k - t.w, 1);
          if (i > 0 && j > 0) step(k, k - t.w - 1, Math.SQRT2);
          if (i + 1 < t.w && j > 0) step(k, k - t.w + 1, Math.SQRT2);
        }
      for (let j = t.h - 1; j >= 0; j--)
        for (let i = t.w - 1; i >= 0; i--) {
          const k = j * t.w + i;
          if (!far[k]) continue;
          if (i + 1 < t.w) step(k, k + 1, 1);
          if (j + 1 < t.h) step(k, k + t.w, 1);
          if (i + 1 < t.w && j + 1 < t.h) step(k, k + t.w + 1, Math.SQRT2);
          if (i > 0 && j + 1 < t.h) step(k, k + t.w - 1, Math.SQRT2);
        }
      const km = t.cell * laid.km;
      for (let k = 0; k < n; k++) {
        if (!far[k]) continue;
        // (a grid that is deep sea all over has no shelf to count from: its floor lies at the full depth)
        const x = Math.min(1, (far[k] * km) / DEEP_OVER_KM);
        deep[k] = -DEEP_M * x * x * (3 - 2 * x);
      }
      deep = new Float32Array(smoothed(deep, t.w, t.h, Math.round(DEEP_SMOOTH_KM / km / 2)));
    }
  }
  const h = new Float32Array(n);
  for (let k = 0; k < n; k++) h[k] = settle(raw[k], raw[k] > 0 ? D[k] : DS[k], deep[k]);
  // ---- a shore the seam itself makes: where a piece's land is cut off against another piece's sea (its own land going on there),
  // the land comes down to the water over some kilometres, the lower ground first: its shore is then drawn by its own relief
  const drop = new Float32Array(n);
  {
    const reach = Math.max(2, MADE_OVER_KM / (t.cell * laid.km));
    const far = new Float32Array(n).fill(1e9);
    const from = new Float32Array(n);
    let some = false;
    for (let j = 0; j < t.h; j++)
      for (let i = 0; i < t.w; i++) {
        const k = j * t.w + i;
        if (!(raw[k] > 0)) continue;
        const job = of[owner[k]];
        for (let side = 0; side < 4 && far[k] > 0; side++) {
          const ii = i + (side === 0 ? 1 : side === 1 ? -1 : 0);
          const jj = j + (side === 2 ? 1 : side === 3 ? -1 : 0);
          if (ii < 0 || jj < 0 || ii >= t.w || jj >= t.h) continue;
          const q = jj * t.w + ii;
          if (owner[q] === owner[k] || raw[q] > 0) continue;
          if (job >= 0 && at(jobs[job], data[job], ii, jj) > 0) {
            far[k] = 0;
            from[k] = h[k];
            some = true;
          }
        }
      }
    if (some) {
      // (how far each cell of land lies from such a shore, counted over the land along rows, columns and diagonals, and how high the land stood there)
      const step = (k: number, q: number, d: number) => {
        if (far[q] + d < far[k]) {
          far[k] = far[q] + d;
          from[k] = from[q];
        }
      };
      for (let pass = 0; pass < 2; pass++) {
        for (let j = 0; j < t.h; j++)
          for (let i = 0; i < t.w; i++) {
            const k = j * t.w + i;
            if (!(raw[k] > 0) || !far[k]) continue;
            if (i > 0) step(k, k - 1, 1);
            if (j > 0) step(k, k - t.w, 1);
            if (i > 0 && j > 0) step(k, k - t.w - 1, Math.SQRT2);
            if (i + 1 < t.w && j > 0) step(k, k - t.w + 1, Math.SQRT2);
          }
        for (let j = t.h - 1; j >= 0; j--)
          for (let i = t.w - 1; i >= 0; i--) {
            const k = j * t.w + i;
            if (!(raw[k] > 0) || !far[k]) continue;
            if (i + 1 < t.w) step(k, k + 1, 1);
            if (j + 1 < t.h) step(k, k + t.w, 1);
            if (i + 1 < t.w && j + 1 < t.h) step(k, k + t.w + 1, Math.SQRT2);
            if (i > 0 && j + 1 < t.h) step(k, k + t.w - 1, Math.SQRT2);
          }
      }
      const fall = new Float32Array(n);
      for (let k = 0; k < n; k++) {
        if (far[k] >= reach) continue;
        const x = 1 - far[k] / reach;
        fall[k] = MADE_DROP * from[k] * x * x;
      }
      // (smoothed a little: the heights counted from change from cell to cell along the shore)
      const soft = smoothed(fall, t.w, t.h, Math.max(1, Math.round(reach / 8)));
      for (let k = 0; k < n; k++) {
        if (!(raw[k] > 0) || !(soft[k] > 0)) continue;
        drop[k] = soft[k];
        h[k] -= soft[k];
        if (h[k] <= 0) h[k] = -0.5;
      }
    }
  }
  // the sea's floor, smoothed over the sea's own cells
  const floor = new Float32Array(n).fill(NaN);
  {
    const depth = new Float32Array(n);
    const sea = new Float32Array(n);
    let some = false;
    for (let k = 0; k < n; k++)
      if (h[k] <= 0) {
        depth[k] = h[k];
        sea[k] = 1;
        some = true;
      }
    if (some) {
      const r = Math.max(1, Math.round(FLOOR_SMOOTH_KM / (t.cell * laid.km) / 2));
      const sd = smoothed(depth, t.w, t.h, r);
      const ss = smoothed(sea, t.w, t.h, r);
      for (let k = 0; k < n; k++) {
        if (ss[k] < 0.02) continue;
        floor[k] = Math.min(-0.5, sd[k] / ss[k]);
        if (h[k] <= 0) h[k] = floor[k];
      }
    }
  }
  // ---- lakes: land that lies dead level in a piece's own data is water; it stands level still
  const lake = new Int32Array(n).fill(-1);
  const level: number[] = [];
  const lakePiece: number[] = [];
  const lakeRaw: number[] = [];
  {
    const least = Math.max(LAKE_CELLS, Math.ceil(LAKE_KM2 / (t.cell * laid.km) ** 2));
    const seen = new Uint8Array(n);
    const stack = new Int32Array(n);
    const same = (k: number, q: number) => raw[q] > 0 && h[q] > 0 && owner[q] === owner[k] && Math.abs(raw[q] - raw[k]) < LEVEL;
    for (let k0 = 0; k0 < n; k0++) {
      if (seen[k0] || raw[k0] <= LAKE_LEAST_M || h[k0] <= 0) continue;
      const i0 = k0 % t.w;
      // (a quick look: level with the cell to the right or the one below?)
      if (!((i0 + 1 < t.w && same(k0, k0 + 1)) || (k0 + t.w < n && same(k0, k0 + t.w)))) continue;
      let top = 0;
      let count = 0;
      stack[top++] = k0;
      seen[k0] = 1;
      let sum = 0;
      while (count < top) {
        const k = stack[count++];
        sum += h[k];
        const i = k % t.w;
        const j = (k / t.w) | 0;
        if (i > 0 && !seen[k - 1] && same(k, k - 1)) seen[(stack[top++] = k - 1)] = 1;
        if (i + 1 < t.w && !seen[k + 1] && same(k, k + 1)) seen[(stack[top++] = k + 1)] = 1;
        if (j > 0 && !seen[k - t.w] && same(k, k - t.w)) seen[(stack[top++] = k - t.w)] = 1;
        if (j + 1 < t.h && !seen[k + t.w] && same(k, k + t.w)) seen[(stack[top++] = k + t.w)] = 1;
      }
      if (count < least) continue;
      const l = level.length;
      level.push(sum / count);
      lakePiece.push(owner[k0]);
      lakeRaw.push(raw[k0]);
      for (let q = 0; q < count; q++) {
        lake[stack[q]] = l;
        h[stack[q]] = level[l];
      }
    }
    closeLakes(lake, h, t.w, t.h, level, lakeRaw, (k, l) => (owner[k] === lakePiece[l] ? raw[k] : NaN));
  }
  return { h, owner, lake, level, lakePiece, lakeRaw, D, floor, drop };
}

/** Across a seam the two pieces' land is blended over this many cells of a finer grid each way. */
const FADE_CELLS = 2;

/** How much each piece counts at a point of a finer grid: all of it within its own ground, fading out over FADE_CELLS cells beyond a seam. */
function sharesAt(held: Float32Array, cell: number, out: Float32Array): void {
  let best = 0;
  for (let p = 1; p < held.length; p++) if (held[p] > held[best]) best = p;
  // (across a seam a piece's hold falls by 0.8 a canvas cell, a neighbour's rises as fast: see `holds`)
  const fade = 1.596 * FADE_CELLS * cell;
  let sum = 0;
  for (let p = 0; p < held.length; p++) sum += out[p] = Math.max(0, 1 - (held[best] - held[p]) / fade);
  for (let p = 0; p < held.length; p++) out[p] /= sum;
}

/** What is to be read of each piece on a finer grid over a land already laid on a coarser one (see `fineLand`). */
export function fineJobs(laid: Laid, hold: Float32Array[], t: Target): PieceJob[] {
  const P = laid.pieces.length;
  const mask = new Uint8Array(t.w * t.h);
  const held = new Float32Array(P);
  const share = new Float32Array(P);
  for (let j = 0; j < t.h; j++)
    for (let i = 0; i < t.w; i++) {
      heldAt(laid, hold, t.x0 + (i + 0.5) * t.cell, t.y0 + (j + 0.5) * t.cell, held);
      sharesAt(held, t.cell, share);
      let m = 0;
      for (let p = 0; p < P; p++) if (share[p] > 0) m |= 1 << p;
      mask[j * t.w + i] = m;
    }
  return jobsOn(laid, t, (p, k) => (mask[k] & (1 << p)) !== 0, 0);
}

/**
 * The laid land on a finer grid over ground where it is laid on a coarser one already (`on`, the
 * grid `from`): each piece's own cells there (the same places read finer), with the joining the
 * coarser grid worked out (a piece's correction is smooth within its own ground, so it is taken
 * as it is, enlarged), the two pieces blended over a few cells across a seam.
 */
export function fineLand(laid: Laid, hold: Float32Array[], t: Target, jobs: PieceJob[], data: Float32Array[], on: Land, from: Target): { h: Float32Array; lake: Int32Array } {
  const P = laid.pieces.length;
  const n = t.w * t.h;
  const h = new Float32Array(n);
  const lake = new Int32Array(n).fill(-1);
  const m = from.w * from.h;
  // (each piece's correction on the coarser grid, carried a few cells past its own ground: the mean of what its neighbours hold)
  const own = laid.pieces.map((_, p) => {
    const d = new Float32Array(m).fill(NaN);
    for (let k = 0; k < m; k++) if (on.owner[k] === p) d[k] = on.D[k];
    for (let pass = 0; pass < 4; pass++) {
      const next = d.slice();
      for (let j = 0; j < from.h; j++)
        for (let i = 0; i < from.w; i++) {
          const k = j * from.w + i;
          if (d[k] === d[k]) continue;
          let sum = 0;
          let count = 0;
          for (let b = -1; b <= 1; b++)
            for (let a = -1; a <= 1; a++) {
              const ii = i + a;
              const jj = j + b;
              if (ii < 0 || jj < 0 || ii >= from.w || jj >= from.h) continue;
              const v = d[jj * from.w + ii];
              if (v === v) {
                sum += v;
                count++;
              }
            }
          if (count) next[k] = sum / count;
        }
      d.set(next);
    }
    return d;
  });
  const of = new Int32Array(P).fill(-1);
  jobs.forEach((job, q) => (of[job.piece] = q));
  const held = new Float32Array(P);
  const share = new Float32Array(P);
  for (let j = 0; j < t.h; j++)
    for (let i = 0; i < t.w; i++) {
      const cx = t.x0 + (i + 0.5) * t.cell;
      const cy = t.y0 + (j + 0.5) * t.cell;
      heldAt(laid, hold, cx, cy, held);
      sharesAt(held, t.cell, share);
      // (where the point lies among the coarser grid's cells)
      const u = Math.max(0, Math.min(from.w - 1.001, (cx - from.x0) / from.cell - 0.5));
      const v = Math.max(0, Math.min(from.h - 1.001, (cy - from.y0) / from.cell - 0.5));
      const ci = Math.floor(u);
      const cj = Math.floor(v);
      const fx = u - ci;
      const fy = v - cj;
      const ck = cj * from.w + ci;
      let sum = 0;
      let got = 0;
      for (let p = 0; p < P; p++) {
        if (share[p] <= 0 || of[p] < 0) continue;
        const job = jobs[of[p]];
        const a = i - job.i0;
        const b = j - job.j0;
        const raw = a < 0 || b < 0 || a >= job.w || b >= job.h ? NaN : data[of[p]][b * job.w + a];
        if (raw !== raw) continue;
        // (the piece's correction there: between the coarser cells that have one)
        const d = own[p];
        let ds = 0;
        let dw = 0;
        for (let q = 0; q < 4; q++) {
          const dv = d[ck + (q & 1) + (q >> 1) * from.w];
          if (dv !== dv) continue;
          const wq = (q & 1 ? fx : 1 - fx) * (q >> 1 ? fy : 1 - fy);
          ds += wq * dv;
          dw += wq;
        }
        let value = settle(raw, dw > 1e-6 ? ds / dw : 0, 0);
        // (by a shore a seam makes the land is let down as the coarser grid has it, read between its cells)
        if (raw > 0) {
          const fall = on.drop[ck] * (1 - fx) * (1 - fy) + on.drop[ck + 1] * fx * (1 - fy) + on.drop[ck + from.w] * (1 - fx) * fy + on.drop[ck + from.w + 1] * fx * fy;
          if (fall > 0) {
            value -= fall;
            if (value <= 0) value = -0.5;
          }
        }
        // (a lake's water: level, as the coarser grid has the lake)
        if (share[p] > 0.999 && raw > 0) {
          const near = Math.round(v) * from.w + Math.round(u);
          for (let q = 0; q < 9; q++) {
            const nk = near + ((q % 3) - 1) + (((q / 3) | 0) - 1) * from.w;
            if (nk < 0 || nk >= m) continue;
            const l = on.lake[nk];
            if (l >= 0 && on.lakePiece[l] === p && Math.abs(raw - on.lakeRaw[l]) < LEVEL) {
              lake[j * t.w + i] = l;
              value = on.level[l];
              break;
            }
          }
        }
        sum += share[p] * value;
        got += share[p];
      }
      let value = got > 0 ? sum / got : on.h[Math.round(v) * from.w + Math.round(u)];
      if (value <= 0) {
        // (a cell of sea: its depth is the coarser grid's smoothed floor there, read between the cells that have one)
        let fs = 0;
        let fw = 0;
        for (let q = 0; q < 4; q++) {
          const fv = on.floor[ck + (q & 1) + (q >> 1) * from.w];
          if (fv !== fv) continue;
          const wq = (q & 1 ? fx : 1 - fx) * (q >> 1 ? fy : 1 - fy);
          fs += wq * fv;
          fw += wq;
        }
        value = fw > 1e-6 ? fs / fw : Math.min(-0.5, value);
      }
      h[j * t.w + i] = value;
    }
  // A lake's shore on the finer grid is the water's own: every cell of the lake's piece that lies
  // level with it and touches it (the coarser grid's cells say where the lake is, not where its
  // shore runs: taken alone they would give it a shore in steps of their own size).
  {
    const stack: number[] = [];
    for (let k = 0; k < n; k++) if (lake[k] >= 0) stack.push(k);
    while (stack.length) {
      const k = stack.pop()!;
      const l = lake[k];
      const q = of[on.lakePiece[l]];
      if (q < 0) continue;
      const job = jobs[q];
      const i = k % t.w;
      const j = (k / t.w) | 0;
      for (let side = 0; side < 4; side++) {
        const ii = i + (side === 0 ? 1 : side === 1 ? -1 : 0);
        const jj = j + (side === 2 ? 1 : side === 3 ? -1 : 0);
        if (ii < 0 || jj < 0 || ii >= t.w || jj >= t.h || lake[jj * t.w + ii] >= 0) continue;
        const a = ii - job.i0;
        const b = jj - job.j0;
        if (a < 0 || b < 0 || a >= job.w || b >= job.h || !(Math.abs(data[q][b * job.w + a] - on.lakeRaw[l]) < LEVEL)) continue;
        lake[jj * t.w + ii] = l;
        h[jj * t.w + ii] = on.level[l];
        stack.push(jj * t.w + ii);
      }
    }
    closeLakes(lake, h, t.w, t.h, on.level, on.lakeRaw, (k, l) => {
      const q = of[on.lakePiece[l]];
      if (q < 0) return NaN;
      const a = (k % t.w) - jobs[q].i0;
      const b = ((k / t.w) | 0) - jobs[q].j0;
      return a < 0 || b < 0 || a >= jobs[q].w || b >= jobs[q].h ? NaN : data[q][b * jobs[q].w + a];
    });
  }
  return { h, lake };
}
