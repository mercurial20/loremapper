import type { Vec2 } from '../model/types';

/*
 * The lakes made in a detail area, as shapes: what the world keeps of them (see AreaLake in the
 * model). From the cells of the area's grid that hold a lake's level: each lake's place, area,
 * depth, and its shore as a few points.
 */

export interface LakeShape {
  /** A place on its water (its deepest cell's middle), in the area's cells. */
  at: Vec2;
  level: number;
  /** How many cells it covers. */
  cells: number;
  /** Its greatest depth, metres. */
  maxDepth: number;
  /** Its shore: closed rings (x, y, x, y, …) in the area's cells; the outer one first (the longest), then islands. */
  shore: number[][];
  /** A cell of it, to tell it by (see `has`). */
  has(cell: number): boolean;
}

/** How far (cells) a shore's points may stand off the cells' own edge when it is thinned to a few. */
const TOLERANCE = 0.6;

/**
 * The lakes among `levels` (cell → the lake's level there; cells of a grid `W` wide, joined by
 * their sides, of one level a lake), with `ground` the height at a cell.
 */
export function lakeShapes(levels: Map<number, number>, W: number, ground: (cell: number) => number): LakeShape[] {
  const out: LakeShape[] = [];
  const seen = new Set<number>();
  for (const [start, level] of levels) {
    if (seen.has(start)) continue;
    // the lake: its cells, joined by their sides
    const own = new Set<number>([start]);
    const queue = [start];
    seen.add(start);
    let deepest = start;
    let floor = ground(start);
    for (let n = 0; n < queue.length; n++) {
      const k = queue[n];
      const g = ground(k);
      if (g < floor) {
        floor = g;
        deepest = k;
      }
      const x = k % W;
      for (const q of [x > 0 ? k - 1 : -1, x < W - 1 ? k + 1 : -1, k - W, k + W]) {
        if (q < 0 || seen.has(q) || levels.get(q) !== level) continue;
        seen.add(q);
        own.add(q);
        queue.push(q);
      }
    }
    out.push({
      at: [(deepest % W) + 0.5, Math.floor(deepest / W) + 0.5],
      level,
      cells: own.size,
      maxDepth: Math.max(0, level - floor),
      shore: rings(own, W),
      has: (cell) => own.has(cell),
    });
  }
  // (the greatest first)
  return out.sort((a, b) => b.cells - a.cells);
}

/** The edges of a set of cells, followed round into closed rings, smoothed and thinned. */
function rings(own: Set<number>, W: number): number[][] {
  // every side of a cell that is not shared with another of the set, as a step from one corner of
  // the grid to the next, the set on its right hand: the steps chain into closed rings
  const V = W + 1;
  const next = new Map<number, number[]>();
  const step = (ax: number, ay: number, bx: number, by: number) => {
    const a = ay * V + ax;
    const list = next.get(a);
    if (list) list.push(by * V + bx);
    else next.set(a, [by * V + bx]);
  };
  for (const k of own) {
    const x = k % W;
    const y = Math.floor(k / W);
    if (!own.has(k - W)) step(x, y, x + 1, y);
    if (x === W - 1 || !own.has(k + 1)) step(x + 1, y, x + 1, y + 1);
    if (!own.has(k + W)) step(x + 1, y + 1, x, y + 1);
    if (x === 0 || !own.has(k - 1)) step(x, y + 1, x, y);
  }
  const out: number[][] = [];
  for (const [first] of next) {
    while (next.get(first)?.length) {
      const corners: number[] = [];
      let at = first;
      do {
        corners.push(at);
        const list = next.get(at);
        if (!list?.length) break;
        at = list.pop()!;
      } while (at !== first);
      if (corners.length < 4) continue;
      // the middles of its steps (the cells' staircase becomes a line with its corners cut), then thinned
      const pts: Vec2[] = corners.map((c, i) => {
        const d = corners[(i + 1) % corners.length];
        return [((c % V) + (d % V)) / 2, (Math.floor(c / V) + Math.floor(d / V)) / 2];
      });
      const thin = thinned(pts, TOLERANCE);
      if (thin.length >= 3) out.push(thin.flatMap(([x, y]) => [x, y]));
    }
  }
  return out.sort((a, b) => b.length - a.length);
}

/** A closed ring with the points left out that lie within `tolerance` of the line through their neighbours kept (Douglas and Peucker's way). */
function thinned(pts: Vec2[], tolerance: number): Vec2[] {
  if (pts.length <= 4) return pts;
  // (cut at its two farthest-apart points, each half thinned as an open line)
  let far = 0;
  let most = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2;
    if (d > most) {
      most = d;
      far = i;
    }
  }
  const keep = new Uint8Array(pts.length + 1);
  const line = [...pts, pts[0]];
  keep[0] = keep[far] = keep[pts.length] = 1;
  const stack: [number, number][] = [
    [0, far],
    [far, pts.length],
  ];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = line[a];
    const dx = line[b][0] - ax;
    const dy = line[b][1] - ay;
    const len = Math.hypot(dx, dy) || 1;
    let worst = -1;
    let off = tolerance;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((line[i][0] - ax) * dy - (line[i][1] - ay) * dx) / len;
      if (d > off) {
        off = d;
        worst = i;
      }
    }
    if (worst < 0) continue;
    keep[worst] = 1;
    stack.push([a, worst], [worst, b]);
  }
  return pts.filter((_, i) => keep[i]);
}
