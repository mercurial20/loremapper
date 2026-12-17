import { clamp, hash2, simplifyPath } from '../../core/math';
import { CellHeap } from '../../core/heap';
import { nearestOn, pointOn } from '../../model/drawn/lines';
import { society } from './society';
import type { Ground } from '../../model/drawn/ground';
import { riverCourses } from '../../model/drawn/riverSnap';
import type { DrawnDoc, DrawnLine, GroundStroke, Pt } from '../../model/drawn/types';
import { placeOf, type Grid } from './grid';
import type { Land } from './land';
import type { Scale } from './scale';
import type { SketchWish } from './wish';

/*
 * Rivers and lakes. Water runs down the thought-out heights to the sea, gathering as it goes; the
 * greatest of the streams are drawn, each from its spring to where it meets the sea or a greater
 * one. A lake is laid on a river's way here and there, and the river is parted by it: by the
 * shores as they are drawn, and by the rules a river drawn by hand is led by.
 */

/** A river thought out: its cells from its spring down, and how broad it has grown at each, metres. */
interface Way {
  pts: Pt[];
  broad: number[];
  seasonal: boolean;
  bends: number;
}

export interface Water {
  /** The greatest first. */
  ways: Way[];
  lakes: GroundStroke[];
  /** How much a river's cell has gathered, 0 … 1; nought where none is drawn. */
  stream: Float32Array;
  /** 1 where a lake lies. */
  lake: Uint8Array;
}

export function waterOf(g: Grid, wish: SketchWish, scale: Scale, land: Land, wet: Float32Array): Water {
  const { nx, ny, step } = g;
  const n = nx * ny;
  const { level, height } = land;
  const stream = new Float32Array(n);
  const lake = new Uint8Array(n);
  const options = society(wish);
  const down = drains(g, level, height, wish.seed % 1000);
  // ---- what each cell gathers
  const order = down.order;
  const got = new Float32Array(n);
  // A coarse cell contains many small catchments. Keep their order separate
  // from their combined discharge so a first order stream stays small.
  const orderOf = new Uint8Array(n).fill(1);
  const incoming = new Uint8Array(n);
  for (let o = order.length - 1; o >= 0; o--) {
    const k = order[o];
    got[k] += 0.06 + wet[k] ** 1.5;
    const parent = down.to[k];
    if (parent >= 0) {
      got[parent] += got[k];
      const rank = orderOf[k];
      orderOf[parent] = Math.max(orderOf[parent], rank + Number(incoming[parent] === rank));
      incoming[parent] = Math.max(rank, incoming[parent]);
    }
  }
  // ---- the greatest streams, the longest way up each
  const from: number[][] = Array.from({ length: n }, () => []);
  for (const k of order) if (down.to[k] >= 0) from[down.to[k]].push(k);
  const least = Math.max(2, (nx * ny) / (5000 + 18000 * options.tributaries) / (0.35 + wish.rivers * 1.6));
  const want = Math.round((wish.rivers * wish.rivers * 85 + wish.rivers * 62) * scale.rivers * (0.6 + options.tributaries * 2.5));
  const mouths = order.filter((k) => (down.to[k] < 0 || level[down.to[k]] <= 0) && got[k] > least).sort((a, b) => got[b] - got[a]);
  const queue = mouths.map((k) => ({ k, end: down.to[k] < 0 ? k : down.to[k] }));
  const ways: { cells: number[]; end: number; got: number }[] = [];
  const greatest = got[mouths[0]] || 1;
  while (queue.length && ways.length < want) {
    // (the greatest first, whether it comes to the sea or to a river)
    let best = 0;
    for (let q = 1; q < queue.length; q++) if (got[queue[q].k] > got[queue[best].k]) best = q;
    const { k, end } = queue.splice(best, 1)[0];
    const cells: number[] = [];
    const side: { k: number; end: number }[] = [];
    let at = k;
    for (;;) {
      cells.push(at);
      const up = from[at].filter((q) => got[q] > least * 0.45).sort((a, b) => got[b] - got[a]);
      if (!up.length) break;
      for (const q of up.slice(1)) if (got[q] > least) side.push({ k: q, end: at });
      at = up[0];
    }
    if (cells.length < 5) continue;
    ways.push({ cells, end, got: got[k] });
    if (options.tributaries > 0) queue.push(...side);
  }
  // ---- lakes on some of them, by the middle of their way
  const lakes: GroundStroke[] = [];
  const long = Math.max(nx, ny);
  const lakesWanted = Math.round(ways.length * 0.16 * options.lakes);
  for (const [w, { cells }] of ways.entries()) {
    if (lakes.length >= lakesWanted || cells.length < 22 || hash2(w + wish.seed, 5) < 0.35) continue;
    const c = cells[Math.floor(cells.length * (0.35 + 0.4 * hash2(w, wish.seed + 9)))];
    const r = Math.min(long * (0.008 + 0.016 * hash2(w + 3, wish.seed)), (scale.lakeM / step) * (0.4 + 0.6 * hash2(w + 4, wish.seed)));
    if (land.inland[c] < r * 1.9 || land.ridge[c] > 0.05) continue;
    const ring = blob(g, c, r, wish.seed + w);
    lakes.push({ id: `lake${lakes.length}`, kind: 'water', ring: true, r: r * step * 0.5, rough: 0.5, pts: ring });
    const [ci, cj] = [c % nx, Math.floor(c / nx)];
    for (let j = Math.max(0, Math.floor(cj - r)); j <= Math.min(ny - 1, cj + r); j++) for (let i = Math.max(0, Math.floor(ci - r)); i <= Math.min(nx - 1, ci + r); i++) if (Math.hypot(i - ci, j - cj) < r * 0.92) lake[j * nx + i] = 1;
  }
  // ---- the ways of them
  // Width scales with drained area (km²) and rainfall. The channel order
  // limits the breadth that an unresolved headwater can contribute.
  const breadth = (k: number) => {
    const area = got[k] * (step / 1000) ** 2;
    return clamp(1.8 * Math.pow(area, 0.405), 0.65, Math.min(1450, (1.55 + got[k] / (got[k] + 2.5 ** orderOf[k])) * 2.13 ** (orderOf[k] - 1)));
  };
  return {
    lakes,
    stream,
    lake,
    ways: ways.map(({ cells, end }) => {
      for (const k of cells) stream[k] = Math.max(stream[k], Math.sqrt(got[k] / greatest));
      const down = cells.slice().reverse();
      const bends = options.bends * (1 - Math.min(0.85, land.ridge[down[0]] * 2));
      const pts = down.map((k) => placeOf(g, k, 0.12 + 0.55 * bends));
      // (a river that leaves the map goes on past its edge)
      const last = down[down.length - 1];
      const [i, j] = [last % nx, Math.floor(last / nx)];
      if (end !== last) pts.push(placeOf(g, end));
      else if (!i || !j || i === nx - 1 || j === ny - 1) pts.push([(i + (i ? +(i === nx - 1) : -1)) * step, (j + (j ? +(j === ny - 1) : -1)) * step]);
      return { pts, bends, seasonal: wet[last] < 0.24 && orderOf[last] < 5, broad: pts.map((_, q) => breadth(down[Math.min(q, down.length - 1)])) };
    }),
  };
}

/** The rivers as lines of the map: each led into the sea, a lake or a greater river by the ground as it is drawn. */
export function riversOf(g: Grid, { ways }: Water, land: Land, doc: DrawnDoc, ground: Ground, deltas: number): DrawnLine[] {
  const { nx, ny, step } = g;
  const isSea = ([x, y]: Pt) => land.level[Math.max(0, Math.min(ny - 1, Math.round(y / step))) * nx + Math.max(0, Math.min(nx - 1, Math.round(x / step)))] <= 0;
  const made: Record<string, DrawnLine> = {};
  const had: DrawnDoc = { ...doc, lines: made };
  for (const way of ways) {
    const width = way.broad[way.broad.length - 1];
    for (const c of riverCourses(had, way.pts, { ground, isSea, radius: step * 1.8, width, asGiven: true, resolution: step / 10 })) {
      const pts = simplifyPath(c.pts, step * (0.45 - 0.26 * way.bends)) as Pt[];
      if (c.pts.length < 3 || pts.length < 2) continue;
      const [x, y] = c.pts[c.pts.length - 1];
      if (c.into) {
        // The drainage mesh may be kilometres across. Follow the final bend
        // on the parent curve at the same resolution as the built-up map.
        const parent = made[c.into];
        const coarse = nearestOn(parent, x, y, step / 60, step);
        if (coarse) {
          const p = pointOn(parent, coarse.t, 0.5);
          const fine = nearestOn(parent, ...p, 0.5, Math.min(100, parent.width * 2));
          pts[pts.length - 1] = fine ? pointOn(parent, fine.t, 0.5) : p;
        }
      }
      let k = 0;
      for (let q = 1; q < way.pts.length; q++) if (Math.hypot(way.pts[q][0] - x, way.pts[q][1] - y) < Math.hypot(way.pts[k][0] - x, way.pts[k][1] - y)) k = q;
      const id = `r${Object.keys(made).length}`;
      // (a tributary is no broader than the river it runs into)
      const broad = Math.min(way.broad[k], c.broad ? c.broad * 0.72 : Infinity);
      const river: DrawnLine = { id, kind: 'river', generated: 'river', pts, width: broad, wind: way.bends * 0.58,
        seasonal: way.seasonal, showAt: Math.max(32, broad ** 1.6 * 5, pts.length * g.step / 115),
        ...(c.fromLake ? { even: true } : {}), ...(c.into ? { into: c.into } : {}) };
      made[id] = river;
      if (!c.into && broad > 24 && pts.length >= 4 && isSea([x, y]) && hash2(k, pts.length) < deltas) {
        // Distributaries must leave the same channel and reach another wet mouth.
        const start = pointOn(river, 1 - 1.6 / (pts.length - 1), 1);
        const dx = x - start[0], dy = y - start[1];
        const length = Math.hypot(dx, dy) || 1;
        for (const side of [-1, 1]) {
          const shift = side * Math.min(0.55, 2 * step / length);
          const end: Pt = [x - shift * dy, y + shift * dx];
          const mid: Pt = [start[0] + dx * 0.53 - dy * shift * 0.7, start[1] + dy * 0.53 + dx * shift * 0.7];
          if (ground.at(...mid) <= 0 || ground.at(...end) >= 0 || !isSea(end)) continue;
          const branch = 'r' + Object.keys(made).length;
          made[branch] = { ...river, id: branch, pts: [start, mid, end], width: broad * 0.33, even: true };
        }
      }
    }
  }
  const rivers = Object.values(made);
  for (let i = rivers.length - 1; i >= 0; i--) {
    const l = rivers[i];
    if (l.into) made[l.into].showAt = Math.max(made[l.into].showAt ?? 0, l.showAt ?? 0);
  }
  return rivers;
}

/** A round of water with bays, about a cell. */
export function blob(g: Grid, c: number, r: number, seed: number, squash = 0.72): Pt[] {
  const [x, y] = placeOf(g, c, 0);
  const turn = hash2(c, seed) * Math.PI;
  return Array.from({ length: 26 }, (_, i) => {
    const a = (i / 26) * Math.PI * 2;
    const k = r * g.step * (0.78 + 0.2 * Math.sin(a * 2 + seed) + 0.14 * Math.sin(a * 3 + seed * 1.7) + 0.12 * (hash2(i, seed) - 0.5));
    const [u, v] = [Math.cos(a) * k, Math.sin(a) * k * squash];
    return [x + u * Math.cos(turn) - v * Math.sin(turn), y + u * Math.sin(turn) + v * Math.cos(turn)] as Pt;
  });
}

/** Where the water of every cell of land goes next, and the cells in an order in which each comes after the one it goes to. */
function drains({ nx, ny, round }: Grid, level: Float32Array, height: Float32Array, wish: number): { to: Int32Array; order: number[] } {
  const n = nx * ny;
  const to = new Int32Array(n).fill(-1);
  const seen = new Uint8Array(n);
  const order: number[] = [];
  const heap = new CellHeap(n);
  const filled = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const i = k % nx;
    const j = (k - i) / nx;
    // (a planet's seam is no side of it: no river runs out there)
    const rim = (!round && (!i || i === nx - 1)) || !j || j === ny - 1;
    if (level[k] > 0 && !rim) continue;
    seen[k] = 1;
    filled[k] = level[k] > 0 ? height[k] : -1;
    heap.push(k, filled[k]);
  }
  while (heap.size) {
    const k = heap.pop();
    if (level[k] > 0) order.push(k);
    const i = k % nx;
    const j = (k - i) / nx;
    for (let b = -1; b <= 1; b++)
      for (let a = -1; a <= 1; a++) {
        if ((!a && !b) || i + a < 0 || j + b < 0 || i + a >= nx || j + b >= ny) continue;
        const q = k + b * nx + a;
        if (seen[q]) continue;
        seen[q] = 1;
        to[q] = k;
        // (ground that lies lower than its way out is filled up to it, and a little over)
        filled[q] = Math.max(height[q] + 0.02 * hash2(q, 3), filled[k] + 1e-5 * (a && b ? 1.4 : 1) * (0.15 + 4 * hash2(q, wish))); // (by chance, that a river over a plain bends)
        heap.push(q, filled[q]);
      }
  }
  return { to, order };
}
