import { dxKm, dyKm, type Grid } from '../../../gen/grid';
import { HEAD_KM2, SEDIMENT, patch } from '../../../gen/hydrology';

/*
 * The land's valleys and ridges, carved by rivers and rounded by creeping soil together.
 *
 * `steadyState` (hydrology.ts) gives the land's broad relief in one pass, over the water's ways
 * as they first lie. On real land rivers cut down while soil creeps downhill and rivers take each
 * other's water, and the three together decide where valleys lie and how far apart (Perron,
 * Kirchner & Dietrich 2009). So here the land is worked forward step by step (as the regional
 * generator's carving of drawn ranges does, see ../upliftErosion.ts; the implicit stream-power
 * step of Braun & Willett 2013). Each step:
 *
 * 1. The water's ways are found: each cell drains to its steepest lower neighbour; land that
 *    drains to a pit is flooded from its rim inward, lowest first, so the pit fills and spills.
 * 2. The land draining through each cell is added up (with the land beyond the grid, where a
 *    river comes in over its rim).
 * 3. Each cell rises by its uplift and is cut against the (already updated) cell it drains to:
 *      z ← (z + dt·U + F·z_receiver) / (1 + F),   F = dt · A^θ / distance,
 *    A no less than the land that drains to a channel's head: above its head a hillside is as
 *    steep as the channel there and no steeper. Beside a great river the land hardly rises: its
 *    valley has a level floor. No slope stands steeper than land can.
 * 4. Soil creeps: a gentle smoothing over a length on the ground.
 *
 * Its steady state is Flint's law in metres: a channel's cell stands above the one it drains to
 * by U · A^(−θ) per km, U the channel steepness as in `steadyState` (m/km at 1 km²).
 */

export interface CarveInput {
  g: Grid;
  /** The land to start from, metres above its outlets' level (its great valleys already where they run). */
  start: Float32Array;
  /** Channel steepness, m/km at 1 km² of upstream land. */
  uplift: Float32Array;
  /** Rainfall, about 1 (wetter land is cut lower); none: even. */
  rain?: Float32Array | null;
  /**
   * How easily each cell's rock is cut, about 1 (none: even). Rock differs from place to place at
   * every scale, and it is that which keeps land from being regular: beside each other slopes of
   * one size stand steep in hard rock and gentle in soft, valleys bunch and spread, and rivers
   * cut faster through the soft and take their neighbours' water.
   */
  soft?: Float32Array | null;
  /** Cells that keep their height: the sea, lakes, a grid's rim where the water leaves over it. */
  fixed: Uint8Array;
  /** The land beyond the grid whose water comes in at each cell, in cells (none: no water comes in). */
  inflow?: Float32Array | null;
  /** Concavity of river profiles (0.45). */
  theta: number;
  /** How steep a slope of middling rock stands at most, m/km (hard rock half as steep again, soft less). */
  maxSlope: number;
  /**
   * Half the width, km, of the level floor of a valley whose river drains `area` km² through land
   * of steepness `uplift` (none: no floors). A river lays its sediment down beside it and wanders
   * over it: the land within that width of it stops rising above it.
   */
  floorKm?: (area: number, uplift: number) => number;
  /** Take the water's ways between the grid's eight (on a grid a finer one will rework). */
  scatter?: boolean;
  steps: number;
  /**
   * How far soil creeps in a step, km: the land between channels is smoothed over this length.
   * (A length on the ground: on coarse cells it is next to nothing, on fine ones several passes.)
   */
  creepKm: number;
  onStep?: (i: number) => void;
}

class MinHeap {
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
 * Bluffs: how deep a river is cut into a plain, m (BLUFF · A^0.27, A in km²: some 10 m where
 * 10 km² drain, 30 at 1000, BLUFF_MOST at the most); land gentler than BLUFF_LAND (m/km at 1 km²)
 * is such a plain; a stream has bluffs of its own from BLUFF_STREAM_KM2 on; a bluff climbs
 * BLUFF_SLOPE m/km; a tributary's cut eases from the greater river's to its own by BLUFF_FADE m/km.
 */
const BLUFF = 5;
const BLUFF_MOST = 70;
const BLUFF_LAND = 20;
const BLUFF_STREAM_KM2 = 3;
const BLUFF_SLOPE = 45;
const BLUFF_FADE = 2.5;
/** Land as steep as this (m/km at 1 km²) and steeper has its channels' heads at HEAD_KM2; gentler land farther down, up to PLAIN_HEADS times. */
const PLAIN_STEEP = 60;
const PLAIN_HEADS = 400;
/** Land as steep as this (m/km at 1 km²) and steeper is bare: its soil creeps the least; on gentler land as much farther, up to SOIL_MOST times (in area). */
const SOIL_STEEP = 240;
const SOIL_MOST = 8;
/** A river that drains this much land, km², feels half of what the rock under it would do to a brook. */
const GRADED_KM2 = 3;

const DX = [1, -1, 0, 0, 1, 1, -1, -1];
const DY = [0, 0, 1, -1, 1, -1, 1, -1];
/** The two ways beside each of the eight (45° to either side). */
const SIDE = DX.map((dx, q) => DX.map((_, o) => o).filter((o) => o !== q && Math.abs(DX[o] - dx) + Math.abs(DY[o] - DY[q]) === 1));

/** The land after `steps` steps of rivers and creep, metres above its outlets' level. */
export function carve(inp: CarveInput): Float32Array {
  const { g, uplift, fixed, theta } = inp;
  const w = g.w;
  const h = g.h;
  const n = w * h;
  // (double precision: pits are filled by a hair above their outlet, finer than a float's step)
  const z = Float64Array.from(inp.start);
  const rec = new Int32Array(n);
  const order = new Int32Array(n);
  const dist = new Float32Array(n);
  const area = new Float32Array(n);
  const load = new Float32Array(n);
  // (0: land that drains to a pit, not yet flooded; 1: drained; 2: drained and on a pit basin's rim)
  const seen = new Uint8Array(n);
  const tmp = new Float64Array(n);
  const heap = new MinHeap(n);
  const BUCKETS = Math.max(1024, n >> 3);
  const bucket = new Int32Array(BUCKETS);
  const queued = new Int32Array(n);
  // (the donors of each cell, to order every receiver before its donors)
  const first = new Int32Array(n);
  const next = new Int32Array(n);
  const stack = new Int32Array(n);
  // A step of a cell is `cell` km. Flint's law in the grid's own cells: with land counted in cells
  // and distance in cells, a cell rises U · cell^(1 − 2θ) m above its receiver for each A^(−θ).
  const lift = new Float32Array(n);
  const stepKm = new Float32Array(h);
  const diag = new Float32Array(h);
  // Flint's law is the channels'; they begin where enough land drains to one (HEAD_KM2), and above
  // a channel's head a slope is no steeper than the channel there. (On the real Earth, measured on
  // its relief at 120 and 240 m, a slope steepens as less land drains through it all the way down
  // to a few hundredths of a km²: there is no stretch of even hillside to speak of.)
  const head = new Float32Array(n);
  const drop = new Float64Array(8);
  const near = new Int32Array(8);
  // (how much a plain each cell is, 0 … 1; how much of a bluff is still to climb going up from it, m;
  // and from how much land a stream has bluffs of its own, cells)
  const level = new Float32Array(n);
  const owed = new Float32Array(n);
  const stream = new Float32Array(h);
  const graded = new Float32Array(h);
  // (a floor narrower than a cell is no floor: only rivers that drain 1 km² and more have one)
  const least = new Float32Array(h);
  for (let j = 0; j < h; j++) {
    const dx = dxKm(g, j);
    const dy = dyKm(g, j);
    stepKm[j] = Math.sqrt(dx * dy);
    diag[j] = Math.hypot(dx, dy) / stepKm[j];
    least[j] = Math.max(4, 1 / (dx * dy));
    stream[j] = Math.max(3, BLUFF_STREAM_KM2 / (dx * dy));
    graded[j] = GRADED_KM2 / (dx * dy);
    const scale = Math.pow(stepKm[j], 1 - 2 * theta);
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      // (wet land is cut lower: the uplift is the same, the steepness it holds less)
      lift[k] = fixed[k] ? 0 : Math.max(0, uplift[k]) * scale * (inp.rain ? Math.pow(Math.max(inp.rain[k], 1e-3), -theta) : 1);
      // (On level land water gathers a long way before it can cut a channel at all: Montgomery &
      // Dietrich 1992, a channel's source area grows steeply as its slope falls. Hill country and
      // mountains are cut down to a few hundredths of a km², as the Earth's are; a plain has no
      // gullies, only the valleys of its streams, and broad even swells between them.)
      level[k] = fixed[k] ? 0 : Math.min(1, Math.max(0, (BLUFF_LAND - uplift[k]) / (0.6 * BLUFF_LAND)));
      const gentle = PLAIN_STEEP / Math.max(uplift[k], 1e-3);
      head[k] = (HEAD_KM2 * Math.min(PLAIN_HEADS, Math.max(1, gentle * Math.sqrt(gentle)))) / (dx * dy);
    }
  }
  const DT = 5;
  // (creep over a length L smooths as L² / cell² of the neighbours' difference; in passes of an
  // eighth of it at most: a quarter and more leaves a chequered grain. Gentle land is deep in
  // soil and its slopes long and round; steep land is bare rock that holds its edges: soil creeps
  // the farther the gentler the land, up to SOIL_MOST times as far in area)
  const creepAll = 0.8 * (inp.creepKm / dyKm(g, h >> 1)) ** 2;
  const creepPasses = Math.min(12, Math.ceil((creepAll * SOIL_MOST) / 0.125));
  const soil = new Float32Array(n);
  for (let k = 0; k < n; k++) soil[k] = fixed[k] || !creepPasses ? 0 : Math.min(0.125, (creepAll * Math.min(SOIL_MOST, Math.max(1, SOIL_STEEP / Math.max(uplift[k], 1e-3)))) / creepPasses);
  const wrap = g.wrap;
  // (how far inside a valley's floor each cell lies, cells; 0: not on one)
  const floor = inp.floorKm ? new Float32Array(n) : null;

  /** The steepest way down from `c` to a strictly lower neighbour, steeper than `best` (the way it has). */
  const steepest = (c: number, best: number) => {
    const cx = c % w;
    const cy = (c / w) | 0;
    const zc = z[c];
    let way = -1;
    for (let q = 0; q < 8; q++) {
      drop[q] = 0;
      let nx = cx + DX[q];
      const ny = cy + DY[q];
      if (ny < 0 || ny >= h) continue;
      if (nx < 0 || nx >= w) {
        if (!wrap) continue;
        nx = (nx + w) % w;
      }
      const nb = ny * w + nx;
      const sl = (zc - z[nb]) / (q < 4 ? 1 : diag[cy]);
      drop[q] = sl;
      near[q] = nb;
      if (sl > best) {
        best = sl;
        way = q;
      }
    }
    if (way < 0) return;
    // Water runs straight down a slope, which lies along one of the grid's eight ways only by
    // chance. On a grid that a finer one will rework, the way down is taken between the steepest
    // neighbour and the next beside it, as often each as the slope leans to it (Fairfield &
    // Leymarie 1991), always the same for one cell: valleys then run every way and bend, where
    // the steepest way alone rules them along the grid for km on end.
    if (inp.scatter) {
      const other = drop[SIDE[way][0]] > drop[SIDE[way][1]] ? SIDE[way][0] : SIDE[way][1];
      if (drop[other] > 0) {
        const straight = way < 4 ? drop[way] : drop[other];
        const slant = way < 4 ? drop[other] : drop[way];
        const lean = Math.min(1, Math.max(0, Math.atan2(Math.SQRT2 * slant - straight, straight) / (Math.PI / 4)));
        const toSlant = (Math.imul(c ^ 0x2545f491, 0x9e3779b1) >>> 0) / 4294967296 < lean;
        if (toSlant !== way >= 4) way = other;
      }
    }
    rec[c] = near[way];
    dist[c] = way < 4 ? 1 : diag[cy];
  };
  /** Every receiver before its donors, in `order`. */
  const sort = () => {
    first.fill(-1);
    for (let k = 0; k < n; k++) {
      const r = rec[k];
      if (r !== k) {
        next[k] = first[r];
        first[r] = k;
      }
    }
    let count = 0;
    let sp = 0;
    for (let k = 0; k < n; k++) {
      if (rec[k] !== k) continue;
      stack[sp++] = k;
      while (sp) {
        const c = stack[--sp];
        order[count++] = c;
        for (let d = first[c]; d >= 0; d = next[d]) stack[sp++] = d;
      }
    }
  };

  for (let step = 0; step < inp.steps; step++) {
    // 1. the water's ways: the steepest way down
    for (let c = 0; c < n; c++) {
      rec[c] = c;
      dist[c] = 1;
      if (!fixed[c]) steepest(c, 0);
    }
    sort();
    // Land whose water ends in a pit, and not at a cell that keeps its height, has no way out
    // yet. It is flooded from its rim inward, lowest first: a pit fills up to its outlet and its
    // water runs out over it. (Only that land: the rest already drains, and flooding all of the
    // grid every step is most of the work for nothing.)
    let pits = 0;
    for (let o = 0; o < n; o++) {
      const c = order[o];
      const r = rec[c];
      seen[c] = r === c ? (fixed[c] ? 1 : 0) : seen[r];
      if (!seen[c]) pits++;
    }
    if (pits) {
      heap.size = 0;
      bucket.fill(-1);
      let low = Infinity;
      let high = -Infinity;
      for (let c = 0; c < n; c++) {
        if (seen[c]) continue;
        if (z[c] > high) high = z[c];
        const cx = c % w;
        const cy = (c / w) | 0;
        for (let q = 0; q < 8; q++) {
          let nx = cx + DX[q];
          const ny = cy + DY[q];
          if (ny < 0 || ny >= h) continue;
          if (nx < 0 || nx >= w) {
            if (!wrap) continue;
            nx = (nx + w) % w;
          }
          const nb = ny * w + nx;
          if (seen[nb] !== 1) continue;
          seen[nb] = 2;
          if (z[nb] < low) low = z[nb];
          if (z[nb] > high) high = z[nb];
        }
      }
      // (cells wait in buckets by height and only the lowest bucket's are kept in order, in a
      // small heap: the same order as one heap of every cell)
      const perM = low < high ? (BUCKETS - 1) / (high - low) : 0;
      let cur = 0;
      const put = (k: number, key: number) => {
        const b = Math.min(BUCKETS - 1, Math.floor((key - low) * perM));
        if (b <= cur) heap.push(k, key);
        else {
          queued[k] = bucket[b];
          bucket[b] = k;
        }
      };
      for (let k = 0; k < n; k++) if (seen[k] === 2) put(k, z[k]);
      for (;;) {
        if (!heap.size) {
          while (cur < BUCKETS && bucket[cur] < 0) cur++;
          if (cur === BUCKETS) break;
          for (let k = bucket[cur]; k >= 0; k = queued[k]) heap.push(k, z[k]);
          bucket[cur] = -1;
        }
        const c = heap.pop();
        const cx = c % w;
        const cy = (c / w) | 0;
        for (let q = 0; q < 8; q++) {
          let nx = cx + DX[q];
          const ny = cy + DY[q];
          if (ny < 0 || ny >= h) continue;
          if (nx < 0 || nx >= w) {
            if (!wrap) continue;
            nx = (nx + w) % w;
          }
          const nb = ny * w + nx;
          if (seen[nb]) continue;
          seen[nb] = 3;
          rec[nb] = c;
          dist[nb] = q < 4 ? 1 : diag[ny];
          // (a pit fills up to its outlet and a hair, so water always finds its way out; the hair
          // uneven in patches, so the water winds across a level floor instead of crossing it in
          // the flood's straight lines, which the rivers would then cut as a comb of gullies)
          if (z[nb] <= z[c]) z[nb] = z[c] + 1e-5 * Math.exp(3.2 * (0.6 * patch(nx, ny, 3) + 0.4 * patch(nx + 71, ny + 37, 8)));
          put(nb, z[nb]);
        }
      }
      // (flooded land: the steepest way down where there is one now, else the flood's way; land
      // the flood did not reach has no way out and keeps its height)
      for (let c = 0; c < n; c++) {
        if (seen[c] === 3) steepest(c, Math.max(0, (z[c] - z[rec[c]]) / dist[c]));
        else if (!seen[c]) {
          rec[c] = c;
          dist[c] = 1;
        }
      }
      sort();
    }
    // 2. the land draining through each cell, in cells
    // (and its rise, summed with it: the load a river brings, see SEDIMENT; a river that comes in
    // over the rim is taken to drain land like that it enters)
    if (inp.inflow)
      for (let k = 0; k < n; k++) {
        area[k] = 1 + inp.inflow[k];
        load[k] = lift[k] * area[k];
      }
    else {
      area.fill(1);
      load.set(lift);
    }
    for (let o = n - 1; o >= 0; o--) {
      const c = order[o];
      const r = rec[c];
      if (r !== c) {
        area[r] += area[c];
        load[r] += load[c];
      }
    }
    // the valleys' floors: as far from each river as its floor is wide
    if (floor && inp.floorKm) {
      for (let j = 0; j < h; j++) {
        const cell = stepKm[j];
        const km2 = cell * cell;
        const few = least[j];
        for (let i = 0; i < w; i++) {
          const k = j * w + i;
          floor[k] = fixed[k] || area[k] < few ? 0 : inp.floorKm(area[k] * km2, uplift[k]) / cell;
        }
      }
      for (let pass = 0; pass < 2; pass++) {
        for (let j = 0; j < h; j++) {
          const d = diag[j];
          for (let i = 0; i < w; i++) {
            const k = j * w + i;
            let v = floor[k];
            if (i > 0) v = Math.max(v, floor[k - 1] - 1);
            if (j > 0) {
              v = Math.max(v, floor[k - w] - 1);
              if (i > 0) v = Math.max(v, floor[k - w - 1] - d);
              if (i < w - 1) v = Math.max(v, floor[k - w + 1] - d);
            }
            floor[k] = v;
          }
        }
        for (let j = h - 1; j >= 0; j--) {
          const d = diag[j];
          for (let i = w - 1; i >= 0; i--) {
            const k = j * w + i;
            let v = floor[k];
            if (i < w - 1) v = Math.max(v, floor[k + 1] - 1);
            if (j < h - 1) {
              v = Math.max(v, floor[k + w] - 1);
              if (i > 0) v = Math.max(v, floor[k + w - 1] - d);
              if (i < w - 1) v = Math.max(v, floor[k + w + 1] - d);
            }
            floor[k] = v;
          }
        }
      }
    }
    // 3. uplift and the rivers' cut, from the outlets up; a slope steeper than land stands gives
    // way, along the way water runs (limiting every pair of neighbours instead cuts the land into
    // flat, eight-sided facets)
    for (let o = 0; o < n; o++) {
      const c = order[o];
      const r = rec[c];
      if (r === c) continue;
      const j = (c / w) | 0;
      const a = area[c];
      // (a great river runs over its own gravel, graded along its whole course: the rock it
      // crosses tells on it the less the more land it drains)
      const rock = inp.soft ? 1 + (inp.soft[c] - 1) / (1 + a / graded[j]) : 1;
      const F = (DT * rock * Math.pow(a > head[c] ? a : head[c], theta)) / dist[c];
      // (land on a greater river's floor hardly rises above it; the river itself keeps its slope)
      let rise = (lift[c] + (SEDIMENT * load[c]) / a) / (1 + SEDIMENT);
      let onFloor = 0;
      if (floor && floor[c] > 0) {
        const own = a < least[j] ? 0 : inp.floorKm!(a * stepKm[j] * stepKm[j], uplift[c]) / stepKm[j];
        onFloor = Math.min(1, Math.max(0, floor[c] - own));
        rise *= 1 - 0.95 * onFloor;
      }
      // A plain is an older surface than its rivers' valleys: a river has cut down into it, the
      // deeper the greater the river, and runs between bluffs. Beside a stream the land climbs a
      // bluff as high as the stream is cut in, then lies level; a stream that joins a greater
      // river is cut in as deep as that river where they meet, and less and less upstream.
      let base = z[r];
      if (level[c] > 0) {
        const km = dist[c] * stepKm[j];
        if (a >= stream[j] || onFloor > 0.3) owed[c] = Math.max(level[c] * Math.min(BLUFF_MOST, BLUFF * Math.pow(a * stepKm[j] * stepKm[j], 0.27)), owed[r] - BLUFF_FADE * km);
        else {
          const climb = Math.min(owed[r], BLUFF_SLOPE * km);
          base += climb;
          owed[c] = owed[r] - climb;
        }
      } else owed[c] = 0;
      // No slope stands steeper than its rock can: the harder the rock, the steeper. The limit is
      // a soft one (land near it is already giving way), with a hard one a little beyond.
      const most = inp.maxSlope * (inp.soft ? Math.min(1.5, Math.max(0.6, 1 / Math.sqrt(inp.soft[c]))) : 1) * dist[c] * stepKm[j];
      const want = (DT * rise) / F;
      rise /= Math.sqrt(1 + (want / most) * (want / most));
      z[c] = Math.min((z[c] + DT * rise + F * base) / (1 + F), base + 1.25 * most);
    }
    // 4. soil creep: rounds the land between channels and sets how closely valleys can lie
    for (let it = 0; it < creepPasses; it++) {
      for (let y = 0; y < h; y++) {
        const ym = y > 0 ? y - 1 : y;
        const yp = y < h - 1 ? y + 1 : y;
        for (let x = 0; x < w; x++) {
          const k = y * w + x;
          if (fixed[k]) {
            tmp[k] = z[k];
            continue;
          }
          const xm = x > 0 ? x - 1 : wrap ? w - 1 : x;
          const xp = x < w - 1 ? x + 1 : wrap ? 0 : x;
          tmp[k] = z[k] + soil[k] * (z[y * w + xm] + z[y * w + xp] + z[ym * w + x] + z[yp * w + x] - 4 * z[k]);
        }
      }
      z.set(tmp);
    }
    // (soil creeping into a valley's floor must not dam it: every cell stays above the cell it
    // drains to, so the next step finds the water's ways without filling pits anew)
    for (let o = 0; o < n; o++) {
      const c = order[o];
      const r = rec[c];
      if (r !== c && z[c] <= z[r]) z[c] = z[r] + 1e-6;
    }
    inp.onStep?.(step);
  }
  return Float32Array.from(z);
}
