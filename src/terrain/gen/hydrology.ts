import { cellAreaKm2, dxKm, dyKm, type Grid } from './grid';

/** Binary min-heap of cell indices keyed by height. */
class Heap {
  private idx: Int32Array;
  private key: Float64Array;
  size = 0;
  constructor(cap: number) {
    this.idx = new Int32Array(cap);
    this.key = new Float64Array(cap);
  }
  push(i: number, k: number) {
    let n = this.size++;
    while (n > 0) {
      const p = (n - 1) >> 1;
      if (this.key[p] <= k) break;
      this.idx[n] = this.idx[p];
      this.key[n] = this.key[p];
      n = p;
    }
    this.idx[n] = i;
    this.key[n] = k;
  }
  pop(): number {
    const top = this.idx[0];
    const li = this.idx[--this.size];
    const lk = this.key[this.size];
    let n = 0;
    for (;;) {
      let c = 2 * n + 1;
      if (c >= this.size) break;
      if (c + 1 < this.size && this.key[c + 1] < this.key[c]) c++;
      if (this.key[c] >= lk) break;
      this.idx[n] = this.idx[c];
      this.key[n] = this.key[c];
      n = c;
    }
    this.idx[n] = li;
    this.key[n] = lk;
    return top;
  }
}

/**
 * The land that drains to a channel's head, km². Flint's law (a channel's slope falls as the
 * land draining to it grows) is the channels' law; above a channel's head the land is a
 * hillside, as steep as the channel is at its head and no steeper. A length on the ground, not a
 * number of cells: valleys are as far apart on a map of fine cells as on one of coarse.
 */
export const HEAD_KM2 = 0.5;
/** Hack's law: a river is about HACK · A^HACK_POWER km long where A km² drains to it. */
const HACK = 1.7;
const HACK_POWER = 0.57;
/** The mean height of a basin's land over its outlet, as a share of the height of its divide. */
const BASIN_MEAN = 0.4;
/**
 * A valley's floor: a river lays its sediment down beside it and wanders over it, a level floor
 * the wider the more land drains to the river (width ≈ VALLEY_KM · A^VALLEY_POWER km, A in km²:
 * a few hundred metres at 10 km², a km or two at 1000, ten at 100 000), and the narrower the
 * faster the land rises (a gorge in a young range, a broad floor in old hills).
 */
const VALLEY_KM = 0.12;
const VALLEY_POWER = 0.38;
const VALLEY_RISE = 120;
/** Half the width of the floor of a valley whose river drains `area` km² through land of steepness `uplift`, km. */
export const valleyFloorKm = (area: number, uplift: number) => (0.5 * VALLEY_KM * Math.pow(Math.max(area, 1e-3), VALLEY_POWER)) / (1 + uplift / VALLEY_RISE);

/**
 * The relief hidden inside a cell: how high the land of a cell stands, on average, above the
 * channel that drains the cell. `steadyState` gives each cell the height of its channel, by
 * Flint's law, down to the land the cell itself drains; the valleys and ridges smaller than the
 * cell are not on the grid, and the finer the grid the more of them are. A cell's height on a
 * map is the mean height of its ground: the channel's and this. With it a map of coarse cells is
 * the map of fine cells averaged, whatever the detail (without it, the finer the map the higher
 * and steeper all its land: see Hergarten 2020, "Rivers as linear elements in landform evolution
 * models").
 *
 * From the same laws: a basin of a km² rises, from its outlet to its divide, by
 * U · [C · (a^p − h^p) + HACK · h^(−θ) · h^HACK_POWER], p = HACK_POWER − θ, C = HACK / (1 − θ /
 * HACK_POWER), h = HEAD_KM2 (the channel's climb to its head, then the hillside's); a cell smaller
 * than a channel's head holds a part of a hillside.
 */
export function hiddenRelief(g: Grid, uplift: Float32Array, rain: Float32Array | null, o: { theta: number; maxSlope: number }): Float32Array {
  const out = new Float32Array(g.w * g.h);
  const p = HACK_POWER - o.theta;
  const C = HACK / (1 - o.theta / HACK_POWER);
  const headSlope = Math.pow(HEAD_KM2, -o.theta);
  for (let j = 0; j < g.h; j++) {
    const a = cellAreaKm2(g, j);
    const channels = C * (Math.pow(Math.max(a, HEAD_KM2), p) - Math.pow(HEAD_KM2, p));
    const hillside = HACK * Math.pow(Math.min(a, HEAD_KM2), HACK_POWER);
    for (let i = 0; i < g.w; i++) {
      const k = j * g.w + i;
      if (uplift[k] <= 0) continue;
      // (wetter land wears lower: its rivers carry more for the land they drain)
      const u = uplift[k] * (rain ? Math.pow(Math.max(rain[k], 1e-3), -o.theta) : 1);
      // (no hillside steeper than land stands; the channels near their heads are held with it)
      const steep = u * headSlope;
      const held = steep > o.maxSlope ? o.maxSlope / steep : 1;
      out[k] = BASIN_MEAN * u * (channels * Math.sqrt(held) + hillside * headSlope * held);
    }
  }
  return out;
}

/** Scratch buffers for drain(), reused across erosion iterations on big grids. */
export class DrainWork {
  rcv: Int32Array;
  order: Int32Array;
  closed: Uint8Array;
  heap: Heap;
  pit: Int32Array;
  A: Float32Array;
  readonly N: number;
  constructor(N: number) {
    this.N = N;
    this.rcv = new Int32Array(N);
    this.order = new Int32Array(N);
    this.closed = new Uint8Array(N);
    this.heap = new Heap(N);
    this.pit = new Int32Array(N);
    this.A = new Float32Array(N);
  }
}

/** Deterministic pseudo-random value in [0, 1) for a cell index. */
function cellJitter(k: number): number {
  let x = Math.imul(k ^ 0x9e3779b9, 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

/** Smooth random patches `size` cells across, −1 … 1. */
function patch(i: number, j: number, size: number): number {
  const u = i / size;
  const v = j / size;
  const i0 = Math.floor(u);
  const j0 = Math.floor(v);
  const fx = u - i0;
  const fy = v - j0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const at = (a: number, b: number) => cellJitter(a * 73856093 + b * 19349663 + size * 83492791);
  const top = at(i0, j0) + (at(i0 + 1, j0) - at(i0, j0)) * sx;
  const bottom = at(i0, j0 + 1) + (at(i0 + 1, j0 + 1) - at(i0, j0 + 1)) * sx;
  return 2 * (top + (bottom - top) * sy) - 1;
}

export interface Drainage {
  /** downstream neighbour of every land cell; -1 for sea and outlets */
  rcv: Int32Array;
  /** land cells, every cell listed after its receiver (outlets first) */
  order: Int32Array;
  count: number;
}

/**
 * Priority-Flood (Barnes et al. 2014) from the coast inwards. Every land cell
 * gets a receiver that leads to the sea, even out of closed basins. With
 * `fill`, basins are filled to their spill level with a tiny gradient, which
 * turns them into flat alluvial plains.
 */
export function drain(g: Grid, h: Float32Array, fill: boolean | 'winding', work?: DrainWork, shut?: Uint8Array | null): Drainage {
  const { w, h: gh } = g;
  const N = w * gh;
  const ws = work ?? new DrainWork(N);
  const { rcv, order, closed, heap, pit } = ws;
  rcv.fill(-1);
  closed.fill(0);
  heap.size = 0;
  let pitHead = 0;
  let pitTail = 0;
  let count = 0;
  for (let k = 0; k < N; k++) {
    if (h[k] <= 0) closed[k] = 1;
  }
  // seeds: sea cells next to land, and land on the edge of a regional grid
  for (let j = 0; j < gh; j++) {
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      // (but for the edge cells the water comes in over from the land beyond: see `Frame`)
      const edge = !g.wrap && (i === 0 || j === 0 || i === w - 1 || j === gh - 1) && !(shut && shut[k]);
      if (h[k] > 0 && !edge) continue;
      if (h[k] > 0) {
        closed[k] = 1;
        heap.push(k, h[k]);
        continue;
      }
      let coast = false;
      for (let dj = -1; dj <= 1 && !coast; dj++)
        for (let di = -1; di <= 1; di++) {
          const jj = j + dj;
          let ii = i + di;
          if (jj < 0 || jj >= gh) continue;
          if (ii < 0 || ii >= w) {
            if (!g.wrap) continue;
            ii = (ii + w) % w;
          }
          if (h[jj * w + ii] > 0) {
            coast = true;
            break;
          }
        }
      if (coast) heap.push(k, h[k]);
    }
  }
  const eps = 0.02;
  while (heap.size > 0 || pitHead < pitTail) {
    const c = pitHead < pitTail ? pit[pitHead++] : heap.pop();
    const j = (c / w) | 0;
    const i = c - j * w;
    for (let dj = -1; dj <= 1; dj++) {
      const jj = j + dj;
      if (jj < 0 || jj >= gh) continue;
      for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        let ii = i + di;
        if (ii < 0 || ii >= w) {
          if (!g.wrap) continue;
          ii = (ii + w) % w;
        }
        const n = jj * w + ii;
        if (closed[n]) continue;
        closed[n] = 1;
        rcv[n] = h[c] > 0 || h[n] > 0 ? c : -1;
        order[count++] = n;
        if (h[n] <= h[c] + eps) {
          if (fill) {
            // An uneven fill: the water finds its way across a hollow's level floor through ground
            // that is easy here and hard there, in patches a few cells across. Its ways then wind
            // and gather into branching streams, as on a plain; over an even fill they would run
            // side by side in the flood's straight lines, and be cut as a comb of parallel gullies.
            // ('winding': the generator's land; a plain fill is even but for a cell's own jitter)
            h[n] = h[c] + eps * (0.2 + cellJitter(n)) * (fill === 'winding' ? Math.exp(3.2 * (0.6 * patch(ii, jj, 3) + 0.4 * patch(ii + 71, jj + 37, 8))) : 1);
            heap.push(n, h[n]);
          } else pit[pitTail++] = n;
        } else heap.push(n, h[n]);
      }
    }
  }
  // (land shut in on every side has no way out: its edge is opened after all)
  if (shut) for (let k = 0; k < N; k++) if (!closed[k]) return drain(g, h, fill, work, null);
  return { rcv, order, count };
}

/**
 * Upstream area in km², weighted by local rainfall. `inflow`: what comes in over the grid's edge
 * from the land beyond, at the cells it comes in at (see `Frame`).
 */
export function accumulate(g: Grid, d: Drainage, rain: Float32Array | null, out?: Float32Array, inflow?: Float32Array | null, stop?: Uint8Array | null): Float32Array {
  const A = out ?? new Float32Array(g.w * g.h);
  A.fill(0);
  for (let n = 0; n < d.count; n++) {
    const k = d.order[n];
    A[k] = cellAreaKm2(g, (k / g.w) | 0) * (rain ? rain[k] : 1) + (inflow ? inflow[k] : 0);
  }
  for (let n = d.count - 1; n >= 0; n--) {
    const k = d.order[n];
    const r = d.rcv[k];
    // (`stop`: cells whose water goes no further: where a lake without an outflow would spill)
    if (r >= 0 && !(stop && stop[k])) A[r] += A[k];
  }
  return A;
}

/**
 * Lakes: standing water on the land, each with a level of its own. A lake lies in a hollow and
 * fills it to its rim; its water runs on from where it spills, or, a lake without an outflow (in
 * a dry land the water is lost to the air first), stands some way below its rim and ends there.
 */
export interface Lakes {
  /** Each cell's lake (its number), −1 on the land outside any. */
  id: Int32Array;
  /** By lake: 1 where the lake has no outflow. */
  closed: Uint8Array;
  /** By lake: how far below its rim a lake without an outflow stands, m. */
  drop: Float32Array;
}

/** The cells where the water of lakes without an outflow ends (see `accumulate`). */
export function lakeEnds(d: Drainage, lakes: Lakes, out?: Uint8Array): Uint8Array {
  const stop = out ?? new Uint8Array(lakes.id.length);
  stop.fill(0);
  for (let n = 0; n < d.count; n++) {
    const k = d.order[n];
    const l = lakes.id[k];
    if (l < 0 || !lakes.closed[l]) continue;
    const r = d.rcv[k];
    if (r < 0 || lakes.id[r] !== l) stop[k] = 1;
  }
  return stop;
}

function stepKm(g: Grid, a: number, b: number): number {
  const ja = (a / g.w) | 0;
  const jb = (b / g.w) | 0;
  const di = Math.abs((a % g.w) - (b % g.w));
  const dx = di === 0 ? 0 : dxKm(g, ja);
  return ja === jb ? dx : Math.hypot(dx, dyKm(g, ja));
}

/**
 * Fluvial erosion with the implicit stream-power solver of Braun & Willett
 * (2013): every iteration lowers each cell towards its receiver in proportion
 * to √(upstream area) / distance. Big rivers cut deep valleys; ridges stay.
 */
export function erode(g: Grid, h: Float32Array, rain: Float32Array | null, iterations: number, K: number, onIter?: (i: number) => void) {
  const N = g.w * g.h;
  const work = h.slice();
  const ws = new DrainWork(N);
  for (let it = 0; it < iterations; it++) {
    const d = steepest(g, work, drain(g, work, false, ws));
    const A = accumulate(g, d, rain, ws.A);
    for (let n = 0; n < d.count; n++) {
      const k = d.order[n];
      const r = d.rcv[k];
      if (r < 0 || work[k] <= work[r]) continue;
      const F = (K * Math.sqrt(A[k])) / stepKm(g, k, r);
      work[k] = (work[k] + F * work[r]) / (1 + F);
    }
    onIter?.(it);
  }
  for (let k = 0; k < N; k++) if (h[k] > 0) h[k] = Math.max(2, work[k]);
}

/**
 * Relief in equilibrium between uplift and river incision: the steady state
 * of the stream-power law (Cordonnier et al. 2016; Tzathas et al. 2024). With
 * n = 1, every reach climbs from its receiver by S = U · A^(−θ) (Flint's law),
 * so big rivers run nearly flat and the land between them rises into ridges
 * where uplift is high. `uplift` is the channel steepness in m/km at 1 km² of
 * upstream area (A in km², rain-weighted when `rain` is given). Flow is routed
 * over `h`, then again over the result, `passes` times, so the river network
 * adapts to the relief it creates. Returns metres above the coast.
 */
export function steadyState(
  g: Grid,
  h: Float32Array,
  uplift: Float32Array,
  rain: Float32Array | null,
  o: { theta: number; maxSlope: number; passes: number; frame?: Frame | null; lakes?: Lakes | null },
  onPass?: (i: number) => void,
): Float32Array {
  const N = g.w * g.h;
  const ws = new DrainWork(N);
  const out = new Float32Array(N);
  // routing surface: jittered a little so flow over even ground wanders
  // instead of running in the grid's eight straight directions
  const route = new Float32Array(N);
  // (and unevenly in proportion to the slope, in patches a few cells across: on an even slope
  // neighbouring paths would run side by side down it; here they gather into branching valleys)
  const lump = new Float32Array(N);
  const tmpL = new Float32Array(N);
  const jitter = (src: Float32Array, seed: number) => {
    for (let k = 0; k < N; k++) lump[k] = cellJitter(k * 13 + seed * 31) - 0.5;
    for (let p = 0; p < 2; p++) {
      for (let j = 0; j < g.h; j++)
        for (let i = 0; i < g.w; i++) {
          let sum = 0;
          for (let dj = -1; dj <= 1; dj++) {
            const jj = Math.min(g.h - 1, Math.max(0, j + dj));
            for (let di = -1; di <= 1; di++) sum += lump[jj * g.w + (g.wrap ? (i + di + g.w) % g.w : Math.min(g.w - 1, Math.max(0, i + di)))];
          }
          tmpL[j * g.w + i] = sum / 9;
        }
      lump.set(tmpL);
    }
    for (let k = 0; k < N; k++) {
      if (src[k] <= 0) {
        route[k] = h[k];
        continue;
      }
      const j = (k / g.w) | 0;
      const i = k - j * g.w;
      const l = g.wrap ? j * g.w + ((i - 1 + g.w) % g.w) : j * g.w + Math.max(0, i - 1);
      const r = g.wrap ? j * g.w + ((i + 1) % g.w) : j * g.w + Math.min(g.w - 1, i + 1);
      const u = Math.max(0, j - 1) * g.w + i;
      const dn = Math.min(g.h - 1, j + 1) * g.w + i;
      const rel = Math.hypot(Math.max(0, src[r]) - Math.max(0, src[l]), Math.max(0, src[dn]) - Math.max(0, src[u])) / 2;
      // (land stays land: above the sea however uneven)
      route[k] = Math.max(1e-3, src[k] * (1 + 0.04 * (cellJitter(k * 7 + seed) - 0.5)) + 6 * cellJitter(k + seed * 977) + 1e-3 + 8 * rel * lump[k]);
      // (a lake lies in a hollow: the water about it runs into it, and it fills to its rim)
      if (lakes && lakes.id[k] >= 0) route[k] = 1e-3;
    }
  };
  const lakes = o.lakes ?? null;
  const stop = lakes ? new Uint8Array(N) : null;
  const level = lakes ? new Float32Array(lakes.closed.length) : null;
  // (how far a cell still lies inside the floor of the valley it drains into, km, and the slope
  // of that floor)
  const floor = new Float32Array(N);
  const floorSlope = new Float32Array(N);
  // (the slope each cell climbs by, m/km; and the cells whose height is given: outlets and lakes)
  const climb = new Float32Array(N);
  const fixed = new Uint8Array(N);
  jitter(h, 0);
  for (let pass = 0; pass < o.passes; pass++) {
    const d = steepest(g, route, drain(g, route, 'winding', ws, o.frame?.shut));
    const A = accumulate(g, d, rain, ws.A, o.frame?.inflow, lakes && lakeEnds(d, lakes, stop!));
    out.fill(0);
    level?.fill(NaN);
    fixed.fill(0);
    for (let k = 0; k < N; k++) if (h[k] > 0 && d.rcv[k] < 0) fixed[k] = 1;
    // (where the land runs on past the grid's edge, the edge stands as high as the land beyond)
    if (o.frame) for (let k = 0; k < N; k++) if (h[k] > 0 && d.rcv[k] < 0) out[k] = o.frame.base[k];
    for (let n = 0; n < d.count; n++) {
      const k = d.order[n];
      if (h[k] <= 0) continue;
      const r = d.rcv[k];
      const base = r >= 0 && h[r] > 0 ? out[r] : 0;
      // a lake is level: as high as the land it spills over (the first of its cells the water's
      // way out reaches), or, without an outflow, some way below that
      const l = lakes ? lakes.id[k] : -1;
      if (l >= 0) {
        if (Number.isNaN(level![l])) level![l] = Math.max(0.5, base + 0.5 - (lakes!.closed[l] ? lakes!.drop[l] : 0));
        out[k] = level![l];
        fixed[k] = 1;
        continue;
      }
      // hillslopes steeper than about 35° fail in landslides, whatever the uplift
      // (Flint's law is the channels'. Above a channel's head, where less than about half a km²
      // drains, the slope is a hillside's: no steeper than the channel is at its head)
      const flint = Math.min(o.maxSlope, uplift[k] * Math.pow(Math.max(A[k], HEAD_KM2), -o.theta));
      let slope = flint;
      const step = r >= 0 ? stepKm(g, k, r) : dyKm(g, (k / g.w) | 0);
      // (on the floor of the valley it drains into, the land is as level as that valley's river
      // runs; a stream's own floor is as level as the stream itself)
      const own = valleyFloorKm(A[k], uplift[k]);
      const left = r >= 0 && h[r] > 0 ? floor[r] - step : 0;
      if (left > 0 && floorSlope[r] < slope) slope = floorSlope[r];
      if (own >= left) {
        floor[k] = own;
        floorSlope[k] = flint;
      } else {
        floor[k] = left;
        floorSlope[k] = floorSlope[r];
      }
      out[k] = base + slope * step;
      climb[k] = slope;
    }
    // A divide is a ridge, not a wall: no land stands higher above any neighbour than its own
    // slope climbs in a cell's width. Where two rivers' lands met at different heights (each
    // worked out along its own river), the lower river takes the land beside it: the divide moves
    // until both sides meet (swept over the grid from its four corners, twice).
    {
      const { w } = g;
      const gh = g.h;
      for (let sweep = 0; sweep < 8; sweep++) {
        const down = (sweep & 1) === 0;
        const right = (sweep & 2) === 0;
        for (let jj = 0; jj < gh; jj++) {
          const j = down ? jj : gh - 1 - jj;
          const dx = dxKm(g, j);
          const dy = dyKm(g, j);
          const dg = Math.hypot(dx, dy);
          for (let ii = 0; ii < w; ii++) {
            const i = right ? ii : w - 1 - ii;
            const k = j * w + i;
            if (h[k] <= 0 || fixed[k]) continue;
            const s = climb[k];
            let v = out[k];
            for (let dj = -1; dj <= 1; dj++) {
              const nj = j + dj;
              if (nj < 0 || nj >= gh) continue;
              for (let di = -1; di <= 1; di++) {
                if (!di && !dj) continue;
                let ni = i + di;
                if (ni < 0 || ni >= w) {
                  if (!g.wrap) continue;
                  ni = (ni + w) % w;
                }
                const n = nj * w + ni;
                const c = (h[n] > 0 ? out[n] : 0) + s * (di && dj ? dg : di ? dx : dy);
                if (c < v) v = c;
              }
            }
            out[k] = v;
          }
        }
      }
    }
    onPass?.(pass);
    // the next pass routes over this relief (sea stays sea)
    if (pass + 1 < o.passes) jitter(out, pass + 1);
  }
  return out;
}

/**
 * The edge of a grid whose land runs on past it (a map that is a window on a greater land): what
 * the land beyond, worked out on a coarser grid about it, gives the edge.
 */
export interface Frame {
  /** Edge cells the water comes in over: no way out of the grid. */
  shut: Uint8Array;
  /** How high the edge stands where the water leaves over it, m (as `steadyState` gives heights). */
  base: Float32Array;
  /** The water that comes in over the edge, as upstream area (km², rain-weighted), at its cell. */
  inflow: Float32Array;
}

/**
 * A grid's frame from the land worked out about it on a coarser grid `og`: its heights `oh`, its
 * drainage `d`, the levels its relief stands at (each gives a `base`) and the water its cells
 * carry (each weighting gives an `inflow`). `ih`:
 * the inner grid's own heights (the rivers come in over the lowest of its edge cells where they
 * cross). An edge cell is shut where the water of the land beyond runs into the grid there, open
 * (an outlet, at the level of the land beyond) where it runs out.
 */
export function frameOf(og: Grid, oh: Float32Array, d: Drainage, levels: Float32Array[], flows: Float32Array[], ig: Grid, ih: Float32Array): { shut: Uint8Array; bases: Float32Array[]; inflows: Float32Array[] } {
  const { w, h: gh } = ig;
  const N = w * gh;
  const shut = new Uint8Array(N);
  const bases = levels.map(() => new Float32Array(N));
  const inflows = flows.map(() => new Float32Array(N));
  const cellOf = (x: number, y: number) => {
    const i = Math.min(og.w - 1, Math.max(0, Math.floor((x - og.x0) / og.step)));
    const j = Math.min(og.h - 1, Math.max(0, Math.floor((y - og.y0) / og.step)));
    return j * og.w + i;
  };
  const ring = (f: (i: number, j: number) => void) => {
    for (let i = 0; i < w; i++) {
      f(i, 0);
      f(i, gh - 1);
    }
    for (let j = 1; j < gh - 1; j++) {
      f(0, j);
      f(w - 1, j);
    }
  };
  ring((i, j) => {
    const k = j * w + i;
    if (ih[k] <= 0) return;
    const x = ig.x0 + (i + 0.5) * ig.step;
    const y = ig.y0 + (j + 0.5) * ig.step;
    // (bilinear, by hand: the outer grid's cells are about the point)
    const u = Math.min(og.w - 1, Math.max(0, (x - og.x0) / og.step - 0.5));
    const v = Math.min(og.h - 1, Math.max(0, (y - og.y0) / og.step - 0.5));
    const i0 = Math.min(og.w - 2, Math.floor(u));
    const j0 = Math.min(og.h - 2, Math.floor(v));
    const fx = u - i0;
    const fy = v - j0;
    const a = j0 * og.w + i0;
    for (let q = 0; q < levels.length; q++) {
      const level = levels[q];
      bases[q][k] = Math.max(0, (level[a] * (1 - fx) + level[a + 1] * fx) * (1 - fy) + (level[a + og.w] * (1 - fx) + level[a + og.w + 1] * fx) * fy);
    }
    // which way the water of the land beyond runs here: into the grid, or out of it
    const nx = i === 0 ? 1 : i === w - 1 ? -1 : 0;
    const ny = j === 0 ? 1 : j === gh - 1 ? -1 : 0;
    let c = cellOf(x, y);
    for (let step = 0; step < 12 && oh[c] > 0; step++) {
      const r = d.rcv[c];
      if (r < 0) break;
      const inward = ((r % og.w) - (c % og.w)) * nx + (((r / og.w) | 0) - ((c / og.w) | 0)) * ny;
      if (inward > 0) shut[k] = 1;
      if (inward !== 0) break;
      c = r;
    }
  });
  // Where the water of the land beyond runs out, it leaves by that land's own channel: of the
  // edge cells that lie in one cell of the outer grid, the lowest is the way out (it stands at
  // the level of the outer cell's channel); the rest drain to it along the edge, as the sides of
  // a valley do. (An edge open all along, each cell at the outer cell's level, would stand as a
  // wall beside every river that crosses it.)
  {
    const way = new Map<number, number>();
    ring((i, j) => {
      const k = j * w + i;
      if (ih[k] <= 0 || shut[k]) return;
      const c = cellOf(ig.x0 + (i + 0.5) * ig.step, ig.y0 + (j + 0.5) * ig.step) * 4 + (i === 0 ? 0 : i === w - 1 ? 1 : j === 0 ? 2 : 3);
      const best = way.get(c);
      if (best === undefined || ih[k] < ih[best]) way.set(c, k);
    });
    const out = new Set(way.values());
    ring((i, j) => {
      const k = j * w + i;
      if (ih[k] > 0 && !shut[k] && !out.has(k)) shut[k] = 1;
    });
  }
  // the rivers that cross the edge inwards: each comes in at the lowest edge cell where it crosses
  const x0 = ig.x0;
  const y0 = ig.y0;
  const x1 = ig.x0 + w * ig.step;
  const y1 = ig.y0 + gh * ig.step;
  const reach = Math.max(1, Math.ceil(og.step / ig.step / 2));
  for (let n = 0; n < d.count; n++) {
    const q = d.order[n];
    const r = d.rcv[q];
    if (r < 0 || oh[q] <= 0 || oh[r] <= 0) continue;
    const qx = og.x0 + ((q % og.w) + 0.5) * og.step;
    const qy = og.y0 + (((q / og.w) | 0) + 0.5) * og.step;
    if (qx >= x0 && qx < x1 && qy >= y0 && qy < y1) continue;
    const rx = og.x0 + ((r % og.w) + 0.5) * og.step;
    const ry = og.y0 + (((r / og.w) | 0) + 0.5) * og.step;
    if (!(rx >= x0 && rx < x1 && ry >= y0 && ry < y1)) continue;
    let ci = Math.min(w - 1, Math.max(0, Math.floor(((qx + rx) / 2 - x0) / ig.step)));
    let cj = Math.min(gh - 1, Math.max(0, Math.floor(((qy + ry) / 2 - y0) / ig.step)));
    if (qx < x0) ci = 0;
    else if (qx >= x1) ci = w - 1;
    if (qy < y0) cj = 0;
    else if (qy >= y1) cj = gh - 1;
    let best = -1;
    let bestShut = -1;
    const look = (i: number, j: number) => {
      if (i < 0 || j < 0 || i >= w || j >= gh) return;
      const k = j * w + i;
      if (ih[k] <= 0) return;
      if (best < 0 || ih[k] < ih[best]) best = k;
      if (shut[k] && (bestShut < 0 || ih[k] < ih[bestShut])) bestShut = k;
    };
    const alongX = cj === 0 || cj === gh - 1;
    const alongY = ci === 0 || ci === w - 1;
    for (let e = -reach; e <= reach; e++) {
      if (alongX) look(ci + e, cj);
      if (alongY) look(ci, cj + e);
    }
    const k = bestShut >= 0 ? bestShut : best;
    if (k < 0) continue;
    shut[k] = 1;
    for (let f = 0; f < flows.length; f++) inflows[f][k] += flows[f][q];
  }
  return { shut, bases, inflows };
}

/**
 * Water takes the steepest way down. Priority-Flood gives each cell the neighbour the flood
 * reached it from, so over even ground the flow runs in the flood's straight lines (the grid's
 * eight directions: parallel streaks, and straight edges at 45°). Here each land cell drains to
 * its steepest strictly lower neighbour on the (filled) surface instead, keeping the flood's way
 * on flats; neither can make a loop. The order is rebuilt so every receiver comes first.
 */
export function steepest(g: Grid, h: Float32Array, d: Drainage): Drainage {
  const { w } = g;
  const gh = g.h;
  const N = w * gh;
  const rcv = d.rcv;
  const dx = new Float64Array(gh);
  const dy = new Float64Array(gh);
  const diagonal = new Float64Array(gh);
  for (let j = 0; j < gh; j++) {
    dx[j] = dxKm(g, j);
    dy[j] = dyKm(g, j);
    diagonal[j] = Math.hypot(dx[j], dy[j]);
  }
  for (let n = 0; n < d.count; n++) {
    const k = d.order[n];
    if (h[k] <= 0 || rcv[k] < 0) continue;
    const j = (k / w) | 0;
    const i = k - j * w;
    let best = -1;
    let bestS = 0;
    for (let dj = -1; dj <= 1; dj++) {
      const jj = j + dj;
      if (jj < 0 || jj >= gh) continue;
      for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        let ii = i + di;
        if (ii < 0 || ii >= w) {
          if (!g.wrap) continue;
          ii = (ii + w) % w;
        }
        const q = jj * w + ii;
        if (h[q] >= h[k]) continue;
        const s = (h[k] - h[q]) / (di ? (dj ? diagonal[j] : dx[j]) : dy[j]);
        if (s > bestS) {
          bestS = s;
          best = q;
        }
      }
    }
    if (best >= 0) rcv[k] = best;
  }
  // receivers before their donors: children lists, walked from the outlets (cells that drain
  // to the sea, off the grid, or to a cell outside the list)
  const listed = new Uint8Array(N);
  for (let n = 0; n < d.count; n++) listed[d.order[n]] = 1;
  const head = new Int32Array(N).fill(-1);
  const next = new Int32Array(N);
  const stack: number[] = [];
  for (let n = d.count - 1; n >= 0; n--) {
    const k = d.order[n];
    const r = rcv[k];
    if (r >= 0 && listed[r]) {
      next[k] = head[r];
      head[r] = k;
    } else stack.push(k);
  }
  const order = d.order;
  let count = 0;
  while (stack.length) {
    const k = stack.pop()!;
    order[count++] = k;
    for (let c = head[k]; c >= 0; c = next[c]) stack.push(c);
  }
  return { rcv, order, count };
}

/** Gentle hillslope diffusion on land (softens knife-edge noise between valleys). */
export function diffuse(g: Grid, h: Float32Array, passes: number, rate = 0.18) {
  const { w } = g;
  const tmp = new Float32Array(h.length);
  for (let p = 0; p < passes; p++) {
    for (let j = 0; j < g.h; j++)
      for (let i = 0; i < w; i++) {
        const k = j * w + i;
        if (h[k] <= 0) {
          tmp[k] = h[k];
          continue;
        }
        const l = g.wrap ? j * w + ((i - 1 + w) % w) : j * w + Math.max(0, i - 1);
        const r = g.wrap ? j * w + ((i + 1) % w) : j * w + Math.min(w - 1, i + 1);
        const u = Math.max(0, j - 1) * w + i;
        const d = Math.min(g.h - 1, j + 1) * w + i;
        const avg = (h[l] + h[r] + h[u] + h[d]) / 4;
        tmp[k] = Math.max(2, h[k] + rate * (avg - h[k]));
      }
    h.set(tmp);
  }
}

export interface River {
  /** source → mouth, world cells, x unwrapped (continuous across the antimeridian) */
  points: [number, number][];
  /** upstream area at the mouth / junction, km² (rain-weighted) */
  area: number;
}

/**
 * Trace up to `max` rivers: the biggest basins first (main stem followed
 * upstream along the largest tributary), then their largest side branches,
 * each ending where it joins its parent.
 */
export function traceRivers(g: Grid, d: Drainage, A: Float32Array, h: Float32Array, max: number, minArea: number, sepCells?: number, lake?: Int32Array | null): River[] {
  if (max <= 0) return [];
  const { w } = g;
  const N = w * g.h;
  // children lists
  const kids = new Int32Array(N).fill(-1);
  const next = new Int32Array(N).fill(-1);
  for (let n = 0; n < d.count; n++) {
    const k = d.order[n];
    const r = d.rcv[k];
    if (r >= 0) {
      next[k] = kids[r];
      kids[r] = k;
    }
  }
  const used = new Uint8Array(N);
  // (cells the drainage lists: the rest are the sea and the cells on a regional grid's rim, where
  // the water leaves the map)
  const listed = new Uint8Array(N);
  for (let n = 0; n < d.count; n++) listed[d.order[n]] = 1;
  // candidates: [area, start cell, junction cell or -1]: rivers reaching the sea, and rivers
  // leaving the map over its edge (a region's land runs on past it)
  const cand: [number, number, number][] = [];
  for (let n = 0; n < d.count; n++) {
    const k = d.order[n];
    const r = d.rcv[k];
    // (and rivers that end in a lake; a lake's own cells are no river)
    if (lake && lake[k] >= 0) continue;
    if (h[k] > 0 && (r < 0 || h[r] <= 0 || !listed[r] || (lake && lake[r] >= 0)) && A[k] >= minArea) cand.push([A[k], k, r]);
  }
  // Where a river begins: where the land draining to it has grown to this (a few km² at least,
  // and a few cells): in the upper part of its basin, its hills or its watershed, not at an
  // arbitrary share of its mouth's water somewhere out on a plain.
  const cellKm2 = cellAreaKm2(g, g.h >> 1);
  const head = Math.max(6 * cellKm2, Math.min(minArea, 40));
  // and no nearer than this to another river (several rivers springing from one point read as
  // one spring feeding them all); cells
  // (about 2 % of the map across: a hundred km or more on a planet, ten on a region)
  // (a great map of many rivers gives the spacing on the ground instead: `sepCells`)
  const sep = sepCells ?? Math.max(3, Math.min(24, Math.round(0.02 * Math.max(g.w, g.h))));
  const near = new Uint8Array(N);
  const stamp = (k: number) => {
    const j0 = (k / w) | 0;
    const i0 = k - j0 * w;
    for (let dj = -sep; dj <= sep; dj++) {
      const j = j0 + dj;
      if (j < 0 || j >= g.h) continue;
      for (let di = -sep; di <= sep; di++) {
        if (di * di + dj * dj > sep * sep) continue;
        let i = i0 + di;
        if (i < 0 || i >= w) {
          if (!g.wrap) continue;
          i = (i + w) % w;
        }
        near[j * w + i] = 1;
      }
    }
  };
  const rivers: River[] = [];
  const world = (k: number): [number, number] => {
    const j = (k / w) | 0;
    return [g.x0 + (k - j * w + 0.5) * g.step, g.y0 + (j + 0.5) * g.step];
  };
  while (rivers.length < max && cand.length) {
    let bi = 0;
    for (let c = 1; c < cand.length; c++) if (cand[c][0] > cand[bi][0]) bi = c;
    const [area, start, join] = cand.splice(bi, 1)[0];
    if (used[start]) continue;
    // walk upstream along the largest child, queueing big side branches
    const cells: number[] = [];
    let k = start;
    const stop = Math.max(head, area * 0.002);
    for (;;) {
      cells.push(k);
      used[k] = 1;
      let best = -1;
      // (a river that leaves a lake begins at the lake: it is not followed through the water)
      for (let c = kids[k]; c >= 0; c = next[c]) if (!used[c] && !(lake && lake[c] >= 0) && (best < 0 || A[c] > A[best])) best = c;
      if (best < 0 || A[best] < stop) break;
      for (let c = kids[k]; c >= 0; c = next[c]) if (c !== best && !used[c] && !(lake && lake[c] >= 0) && A[c] >= Math.max(minArea * 2, area * 0.06)) cand.push([A[c], c, k]);
      k = best;
    }
    // its head no nearer another river than `sep` (it starts a little lower down instead)
    let cut = cells.length;
    while (cut > 0 && near[cells[cut - 1]]) cut--;
    cells.length = cut;
    if (cells.length < 4) continue;
    for (const c of cells) stamp(c);
    cells.reverse();
    if (join >= 0) cells.push(join);
    // unwrap x so the polyline is continuous
    const pts: [number, number][] = [];
    let prev = world(cells[0]);
    pts.push(prev);
    for (let c = 1; c < cells.length; c++) {
      const p = world(cells[c]);
      let x = p[0];
      if (g.wrap) {
        while (x - prev[0] > g.W / 2) x -= g.W;
        while (x - prev[0] < -g.W / 2) x += g.W;
      }
      prev = [x, p[1]];
      pts.push(prev);
    }
    rivers.push({ points: pts, area });
  }
  return rivers;
}
