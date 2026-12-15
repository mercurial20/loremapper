import { clamp, hash2, simplifyPath } from '../../core/math';
import { CellHeap } from '../../core/heap';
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
  const down = drains(g, level, height, wish.seed % 1000);
  // ---- what each cell gathers
  const order = down.order;
  const got = new Float32Array(n);
  for (let o = order.length - 1; o >= 0; o--) {
    const k = order[o];
    got[k] += 0.25 + wet[k];
    if (down.to[k] >= 0) got[down.to[k]] += got[k];
  }
  // ---- the greatest streams, the longest way up each
  const from: number[][] = Array.from({ length: n }, () => []);
  for (const k of order) if (down.to[k] >= 0) from[down.to[k]].push(k);
  const least = (nx * ny) / 2600 / (0.35 + wish.rivers * 1.6);
  const want = Math.round((wish.rivers * wish.rivers * 42 + wish.rivers * 14) * scale.rivers);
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
    if (cells.length < 9) continue;
    ways.push({ cells, end, got: got[k] });
    queue.push(...side);
  }
  // ---- lakes on some of them, by the middle of their way
  const lakes: GroundStroke[] = [];
  const long = Math.max(nx, ny);
  const lakesWanted = Math.round(ways.length * 0.22);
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
  const broad = long * step;
  const breadth = (k: number) => clamp((broad / 2100) * (0.3 + 0.85 * Math.sqrt(got[k] / greatest)), 3, 2500);
  return {
    lakes,
    stream,
    lake,
    ways: ways.map(({ cells, end }) => {
      for (const k of cells) stream[k] = Math.max(stream[k], Math.sqrt(got[k] / greatest));
      const down = cells.slice().reverse();
      const pts = down.map((k) => placeOf(g, k));
      // (a river that leaves the map goes on past its edge)
      const last = down[down.length - 1];
      const [i, j] = [last % nx, Math.floor(last / nx)];
      if (end !== last) pts.push(placeOf(g, end));
      else if (!i || !j || i === nx - 1 || j === ny - 1) pts.push([(i + (i ? +(i === nx - 1) : -1)) * step, (j + (j ? +(j === ny - 1) : -1)) * step]);
      return { pts, broad: pts.map((_, q) => breadth(down[Math.min(q, down.length - 1)])) };
    }),
  };
}

/** The rivers as lines of the map: each led into the sea, a lake or a greater river by the ground as it is drawn. */
export function riversOf(g: Grid, { ways }: Water, land: Land, doc: DrawnDoc, ground: Ground): DrawnLine[] {
  const { nx, ny, step } = g;
  const isSea = ([x, y]: Pt) => land.level[Math.max(0, Math.min(ny - 1, Math.round(y / step))) * nx + Math.max(0, Math.min(nx - 1, Math.round(x / step)))] <= 0;
  const made: Record<string, DrawnLine> = {};
  const had: DrawnDoc = { ...doc, lines: made };
  for (const way of ways) {
    const width = way.broad[way.broad.length - 1];
    for (const c of riverCourses(had, way.pts, { ground, isSea, radius: step * 2.5, width, asGiven: true })) {
      const pts = simplifyPath(c.pts, step * 0.45) as Pt[];
      if (c.pts.length < 5 || pts.length < 3) continue;
      const [x, y] = c.pts[c.pts.length - 1];
      let k = 0;
      for (let q = 1; q < way.pts.length; q++) if (Math.hypot(way.pts[q][0] - x, way.pts[q][1] - y) < Math.hypot(way.pts[k][0] - x, way.pts[k][1] - y)) k = q;
      const id = `r${Object.keys(made).length}`;
      // (a tributary is no broader than the river it runs into)
      made[id] = { id, kind: 'river', pts, width: Math.min(way.broad[k], c.broad ? Math.max(1, c.broad * 0.7) : Infinity), wind: 0.5, ...(c.fromLake ? { even: true } : {}), ...(c.into ? { into: c.into } : {}) };
    }
  }
  return Object.values(made);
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
