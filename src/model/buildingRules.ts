import { BUILDING_MAX_M, BUILDING_MIN_M, groundUnder, isFence, isFenceGate, isGatehouse, isWall, isWallJoint, toPlan, toWorld, type Building, type BuildingShape, type Scale } from './buildings';

/*
 * Where a building may stand, and how it takes its place by a road. A building is drawn to a road
 * near it: it stands beside the road, its ridge along it, a step back from its edge. It does not
 * stand on a road, nor into another building, nor on ground too steep for it.
 */

/** A road as buildings see it: its drawn line in the world's cells, and half its true breadth, metres. */
export interface RoadLine {
  id: string;
  pts: [number, number][];
  halfM: number;
}

/** How far a building's wall stands back from a road's edge, metres. */
export const SETBACK_M = 1.5;
/** How near a road's edge the pointer must be for a building to be drawn to the road, metres. */
export const SNAP_REACH_M = 28;
/** The least gap between two buildings, metres. */
export const GAP_M = 1;
/** The least gap between two buildings set down by hand: none, they may stand wall to wall (a hair less than none, so that two set flush are not told to meet by the last digit). */
export const HAND_GAP_M = -0.02;
/** How near a neighbour draws a building set down by hand to itself, metres. */
export const BESIDE_REACH_M = 2.5;
/** A building drawn to a neighbour's side comes into line with it where its own side is within this of the neighbour's, metres. */
const IN_LINE_M = 1;

/** How far onto a road's edge a fence may come, metres. */
const VERGE_M = 0.6;

/** Why a building may not stand as it is. */
export type Refusal = 'steep' | 'overlap' | 'road' | 'water';

/*
 * A town's buildings are asked about its roads thousands of times each, and a road's line has
 * hundreds of points: asked point by point, a great city's plan was mostly this. So a line keeps
 * the box about the whole of it and about every run of its points (cells of the world), and a
 * question about a place far from a box does not walk the points in it. The answers are the very
 * same: a box only tells where no point could matter.
 */

/** A run is this many of a line's pieces. */
const RUN = 8;

interface RoadBoxes {
  /** How many points the line had when the boxes were made. */
  n: number;
  /** About the whole line: west, north, east, south. */
  all: [number, number, number, number];
  /** About each run, four numbers a run: the points from the run's first to the first of the next. */
  runs: Float64Array;
  /** How long the line is up to each run's beginning, metres, for the scale they were told for (see nearestOnRoad). */
  before: Float64Array | null;
  mx: number;
  my: number;
}

/** By a line's points: a line is not changed once made (a street made longer is given new points). */
const boxesOf = new WeakMap<[number, number][], RoadBoxes>();

function roadBoxes(pts: [number, number][]): RoadBoxes {
  let b = boxesOf.get(pts);
  if (b && b.n === pts.length) return b;
  const count = Math.max(1, Math.ceil(pts.length / RUN));
  const runs = new Float64Array(count * 4);
  const all: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let r = 0; r < count; r++) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = r * RUN; i <= Math.min(pts.length - 1, (r + 1) * RUN); i++) {
      const [x, y] = pts[i];
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    runs.set([x0, y0, x1, y1], r * 4);
    all[0] = Math.min(all[0], x0);
    all[1] = Math.min(all[1], y0);
    all[2] = Math.max(all[2], x1);
    all[3] = Math.max(all[3], y1);
  }
  b = { n: pts.length, all, runs, before: null, mx: 0, my: 0 };
  boxesOf.set(pts, b);
  return b;
}

/** How far a point is from a box at the least, metres (0: within it); a hair under, so that rounding never tells a box farther than a point in it. */
function boxFar(x: number, y: number, x0: number, y0: number, x1: number, y1: number, s: Scale): number {
  const dx = Math.max(0, x0 - x, x - x1) * s.mx;
  const dy = Math.max(0, y0 - y, y - y1) * s.my;
  return Math.hypot(dx, dy) * (1 - 1e-9) - 1e-9;
}

/** The point of a road's line nearest a point of the world: how far it is (metres), where, which way the road runs there (a unit vector, east and south, metres), how far along the line (metres), and on which side the point lies (1: to the right of the way the line runs). `within`: the asker has a use for it only if it is nearer than this, metres: a line or a run of it wholly farther is passed over, and an answer no nearer than this is not to be relied on. */
export function nearestOnRoad(road: RoadLine, s: Scale, x: number, y: number, within = Infinity): { d: number; x: number; y: number; tx: number; ty: number; along: number; side: 1 | -1 } | null {
  const pts = road.pts;
  const boxes = roadBoxes(pts);
  if (boxFar(x, y, boxes.all[0], boxes.all[1], boxes.all[2], boxes.all[3], s) >= within) return null;
  const before = lengthsBefore(boxes, pts, s);
  let best: { d: number; x: number; y: number; tx: number; ty: number; along: number; side: 1 | -1 } | null = null;
  let run = 0;
  for (let r = 0; r * RUN < pts.length - 1; r++) {
    // (a run no point of which could be nearer than what is found, or than is asked for: only its length is counted)
    const far = boxFar(x, y, boxes.runs[r * 4], boxes.runs[r * 4 + 1], boxes.runs[r * 4 + 2], boxes.runs[r * 4 + 3], s);
    if (far >= within || (best && far >= best.d)) {
      run = before[r + 1];
      continue;
    }
    for (let i = r * RUN + 1; i <= Math.min(pts.length - 1, (r + 1) * RUN); i++) {
      const [ax, ay] = pts[i - 1];
      const [bx, by] = pts[i];
      const dx = (bx - ax) * s.mx;
      const dy = (by - ay) * s.my;
      const len = Math.hypot(dx, dy);
      if (len < 1e-9) continue;
      const px = (x - ax) * s.mx;
      const py = (y - ay) * s.my;
      const t = Math.min(1, Math.max(0, (px * dx + py * dy) / (len * len)));
      const ex = px - t * dx;
      const ey = py - t * dy;
      const d = Math.hypot(ex, ey);
      if (!best || d < best.d) best = { d, x: ax + (bx - ax) * t, y: ay + (by - ay) * t, tx: dx / len, ty: dy / len, along: run + t * len, side: dx * ey - dy * ex >= 0 ? 1 : -1 };
      run += len;
    }
  }
  return best;
}

/** How long a line is up to the beginning of each of its runs, metres: added up piece by piece as nearestOnRoad adds it, so a run passed over leaves the very number that walking it would. */
function lengthsBefore(boxes: RoadBoxes, pts: [number, number][], s: Scale): Float64Array {
  if (boxes.before && boxes.mx === s.mx && boxes.my === s.my) return boxes.before;
  const count = boxes.runs.length / 4;
  const before = new Float64Array(count + 1);
  let run = 0;
  for (let r = 0; r <= count; r++) {
    before[r] = run;
    for (let i = r * RUN + 1; i <= Math.min(pts.length - 1, (r + 1) * RUN); i++) {
      const len = Math.hypot((pts[i][0] - pts[i - 1][0]) * s.mx, (pts[i][1] - pts[i - 1][1]) * s.my);
      if (len < 1e-9) continue;
      run += len;
    }
  }
  boxes.before = before;
  boxes.mx = s.mx;
  boxes.my = s.my;
  return before;
}

/** The length of a road's line, metres. */
export function roadLength(road: RoadLine, s: Scale): number {
  let run = 0;
  for (let i = 1; i < road.pts.length; i++) run += Math.hypot((road.pts[i][0] - road.pts[i - 1][0]) * s.mx, (road.pts[i][1] - road.pts[i - 1][1]) * s.my);
  return run;
}

/** How long a line is to the end of each of its pieces of some length, metres, for the scale they were told for: added up piece by piece as pointAlong added them, so the very same numbers. */
interface Alongs {
  n: number;
  mx: number;
  my: number;
  /** The pieces of some length (their end point's place among the line's points), and how long the line is to the end of each. */
  seg: Int32Array;
  end: Float64Array;
}

const alongsOf = new WeakMap<[number, number][], Alongs>();

function alongs(pts: [number, number][], s: Scale): Alongs {
  let a = alongsOf.get(pts);
  if (a && a.n === pts.length && a.mx === s.mx && a.my === s.my) return a;
  const seg: number[] = [];
  const end: number[] = [];
  let run = 0;
  for (let i = 1; i < pts.length; i++) {
    const len = Math.hypot((pts[i][0] - pts[i - 1][0]) * s.mx, (pts[i][1] - pts[i - 1][1]) * s.my);
    if (len < 1e-9) continue;
    run += len;
    seg.push(i);
    end.push(run);
  }
  a = { n: pts.length, mx: s.mx, my: s.my, seg: Int32Array.from(seg), end: Float64Array.from(end) };
  alongsOf.set(pts, a);
  return a;
}

/** The point of a road's line a distance along it (metres), and the way the road runs there. (The piece it is on is found by halves: a row of houses along a street of a great city asks it at every house, and walked from the street's beginning each time it was the most of that city's plan.) */
export function pointAlong(road: RoadLine, s: Scale, along: number): { x: number; y: number; tx: number; ty: number } | null {
  const pts = road.pts;
  const { seg, end } = alongs(pts, s);
  if (!seg.length) return null;
  // (the first piece whose end is as far along as asked, or none)
  let lo = 0;
  let hi = seg.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (along <= end[mid]) hi = mid;
    else lo = mid + 1;
  }
  // (past the end: the last piece, if it is the line's last; a line whose last piece has no length has no point there)
  if (lo === seg.length) {
    if (seg[lo - 1] !== pts.length - 1) return null;
    lo -= 1;
  }
  const i = seg[lo];
  const run = lo ? end[lo - 1] : 0;
  const [ax, ay] = pts[i - 1];
  const [bx, by] = pts[i];
  const dx = (bx - ax) * s.mx;
  const dy = (by - ay) * s.my;
  const len = Math.hypot(dx, dy);
  const t = Math.min(1, Math.max(0, (along - run) / len));
  return { x: ax + (bx - ax) * t, y: ay + (by - ay) * t, tx: dx / len, ty: dy / len };
}

/** A building standing by a road at a point of its line, on a side of it: its ridge along the road, its wall SETBACK_M (and `back` more) from the road's edge. */
export function besideRoad(b: Building, road: RoadLine, s: Scale, at: { x: number; y: number; tx: number; ty: number }, side: 1 | -1, back = 0): Building {
  const off = road.halfM + SETBACK_M + back + b.d / 2;
  // (to the right of the way the line runs: the way turned a quarter towards the map's south-west)
  const nx = -at.ty * side;
  const ny = at.tx * side;
  return { ...b, x: at.x + (nx * off) / s.mx, y: at.y + (ny * off) / s.my, rot: Math.atan2(at.ty, at.tx) };
}

/**
 * A building drawn to the road nearest a point (the pointer's): beside that road, on the point's
 * side of it, where the point is along it. Null: no road is near enough (see SNAP_REACH_M).
 */
export function snapToRoad(b: Building, roads: RoadLine[], s: Scale, x: number, y: number): { b: Building; road: RoadLine; side: 1 | -1; along: number } | null {
  let best: { road: RoadLine; n: NonNullable<ReturnType<typeof nearestOnRoad>> } | null = null;
  for (const road of roads) {
    const n = nearestOnRoad(road, s, x, y);
    if (n && n.d - road.halfM <= SNAP_REACH_M && (!best || n.d - road.halfM < best.n.d - best.road.halfM)) best = { road, n };
  }
  if (!best) return null;
  return { b: besideRoad(b, best.road, s, best.n, best.n.side), road: best.road, side: best.n.side, along: best.n.along };
}

/** The corners of a building's plan, metres, east and south of a point of the world. */
function cornersM(b: Building, s: Scale, ox: number, oy: number, pad: number): [number, number][] {
  const hw = b.w / 2 + pad;
  const hd = b.d / 2 + pad;
  return ([[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]] as const).map(([u, v]) => {
    const [x, y] = toWorld(b, s, u, v);
    return [(x - ox) * s.mx, (y - oy) * s.my];
  });
}

/** Whether two buildings' plans come nearer than `gap` metres to each other (0: whether they overlap). */
export function overlaps(a: Building, b: Building, s: Scale, gap = GAP_M): boolean {
  // (two farther apart than the reach of their corners cannot meet: told first, for a town asks it of its neighbours millions of times; a hair more, so that it never passes over two the sides below would tell meet)
  const pad = Math.abs(gap) / 2;
  const reach = Math.hypot(a.w / 2 + pad, a.d / 2 + pad) + Math.hypot(b.w / 2 + pad, b.d / 2 + pad) + 1e-6;
  const dx = (b.x - a.x) * s.mx;
  const dy = (b.y - a.y) * s.my;
  if (dx > reach || dx < -reach || dy > reach || dy < -reach || dx * dx + dy * dy > reach * reach) return false;
  // (the plans are turned rectangles: they are apart if some side of either separates them)
  const pa = cornersM(a, s, a.x, a.y, gap / 2);
  const pb = cornersM(b, s, a.x, a.y, gap / 2);
  for (const rot of [a.rot, a.rot + Math.PI / 2, b.rot, b.rot + Math.PI / 2]) {
    const ax = Math.cos(rot);
    const ay = Math.sin(rot);
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const [x, y] of pa) {
      const p = x * ax + y * ay;
      a0 = Math.min(a0, p);
      a1 = Math.max(a1, p);
    }
    for (const [x, y] of pb) {
      const p = x * ax + y * ay;
      b0 = Math.min(b0, p);
      b1 = Math.max(b1, p);
    }
    if (a1 <= b0 || b1 <= a0) return false;
  }
  return true;
}

/** Whether a building stands on a road: a point of the road's line lies on its plan, or within the road's half breadth of it. */
export function onRoad(b: Building, roads: RoadLine[], s: Scale): boolean {
  const reach = Math.hypot(b.w, b.d) / 2;
  if (roads.length < GRID_FROM) {
    for (const road of roads) if (onOne(b, road, s, reach)) return true;
    return false;
  }
  const grid = roadGrid(roads, s);
  for (const i of grid.near(b.x, b.y, reach + grid.halfMost)) if (onOne(b, roads[i], s, reach)) return true;
  return false;
}

function onOne(b: Building, road: RoadLine, s: Scale, reach: number): boolean {
  const pts = road.pts;
  const boxes = roadBoxes(pts);
  // (how far from the building's middle a point of the line may matter, cells: a hair more, so
  // that a box is never passed over for a point the points' own test below would take)
  const rx = ((reach + road.halfM) / s.mx) * (1 + 1e-9) + 1e-12;
  const ry = ((reach + road.halfM) / s.my) * (1 + 1e-9) + 1e-12;
  if (b.x < boxes.all[0] - rx || b.x > boxes.all[2] + rx || b.y < boxes.all[1] - ry || b.y > boxes.all[3] + ry) return false;
  for (let r = 0; r * RUN < pts.length; r++) {
    if (b.x < boxes.runs[r * 4] - rx || b.x > boxes.runs[r * 4 + 2] + rx || b.y < boxes.runs[r * 4 + 1] - ry || b.y > boxes.runs[r * 4 + 3] + ry) continue;
    for (let i = r * RUN; i < Math.min(pts.length, (r + 1) * RUN); i++) {
      const [x, y] = pts[i];
      // (the line's points and, between two far apart, points every couple of metres)
      const steps = i + 1 < pts.length ? Math.max(1, Math.ceil(Math.hypot((pts[i + 1][0] - x) * s.mx, (pts[i + 1][1] - y) * s.my) / 2)) : 1;
      for (let k = 0; k < steps; k++) {
        const f = k / steps;
        const px = i + 1 < pts.length ? x + (pts[i + 1][0] - x) * f : x;
        const py = i + 1 < pts.length ? y + (pts[i + 1][1] - y) * f : y;
        if (Math.abs(px - b.x) * s.mx > reach + road.halfM || Math.abs(py - b.y) * s.my > reach + road.halfM) continue;
        const [u, v] = toPlan(b, s, px, py);
        if (Math.abs(u) < b.w / 2 + road.halfM && Math.abs(v) < b.d / 2 + road.halfM) return true;
      }
    }
  }
  return false;
}

/*
 * A great city has hundreds of streets, and each of its thousands of buildings is asked whether it
 * stands on one and which is nearest it: asked of every street in turn, the city's plan grew as the
 * square of its size (a town drawn some kilometres long took minutes). So a list of roads that long
 * keeps a lattice of the runs of their points, and a question is asked of the roads with a run near
 * it alone, in the list's order: the very same answers, for a road with no run near could not have
 * been the answer. A list is only added to; a road of it given new points (a street led on) is put in
 * again where they lie (see roadGrid).
 */

/** A list of roads at least this long is asked through its lattice. */
const GRID_FROM = 24;
/** The side of a cell of the lattice, metres. */
const GRID_M = 64;
/** A run whose box covers more cells than this is kept apart, and is near every place. */
const GRID_MOST = 1024;

class RoadGrid {
  readonly mx: number;
  readonly my: number;
  /** How many of the list's roads are in it, and the points each had when it was put in. */
  n = 0;
  readonly pts: [number, number][][] = [];
  /** The broadest of them: half its breadth, metres. */
  halfMost = 0;
  private cells = new Map<number, number[]>();
  private wide: number[] = [];
  /** The cells any run is in: a question reaching farther looks no farther. */
  private gx0 = Infinity;
  private gy0 = Infinity;
  private gx1 = -Infinity;
  private gy1 = -Infinity;
  private seen: Uint32Array = new Uint32Array(64);
  private stamp = 0;

  constructor(s: Scale) {
    this.mx = s.mx;
    this.my = s.my;
  }

  add(road: RoadLine) {
    const i = this.n++;
    this.pts.push(road.pts);
    if (this.seen.length < this.n) {
      const more = new Uint32Array(this.seen.length * 2);
      more.set(this.seen);
      this.seen = more;
    }
    this.put(road, i);
  }

  /** A road of the list given new points: put in where they lie (where the old ones lay it is still found, and passed over by the asker as any road not near). */
  moved(road: RoadLine, i: number) {
    this.pts[i] = road.pts;
    this.put(road, i);
  }

  private put(road: RoadLine, i: number) {
    this.halfMost = Math.max(this.halfMost, road.halfM);
    const boxes = roadBoxes(road.pts);
    let wide = false;
    for (let r = 0; r * 4 < boxes.runs.length; r++) {
      const x0 = Math.floor((boxes.runs[r * 4] * this.mx) / GRID_M);
      const y0 = Math.floor((boxes.runs[r * 4 + 1] * this.my) / GRID_M);
      const x1 = Math.floor((boxes.runs[r * 4 + 2] * this.mx) / GRID_M);
      const y1 = Math.floor((boxes.runs[r * 4 + 3] * this.my) / GRID_M);
      if (!(x1 >= x0 && y1 >= y0)) continue;
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > GRID_MOST) {
        if (!wide && !this.wide.includes(i)) this.wide.push(i);
        wide = true;
        continue;
      }
      this.gx0 = Math.min(this.gx0, x0);
      this.gy0 = Math.min(this.gy0, y0);
      this.gx1 = Math.max(this.gx1, x1);
      this.gy1 = Math.max(this.gy1, y1);
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const k = x * 2097152 + y;
          const list = this.cells.get(k);
          if (!list) this.cells.set(k, [i]);
          else if (list[list.length - 1] !== i) list.push(i);
        }
    }
  }

  /** The roads (their places in the list, in its order) with a run that comes within so many metres of a point of the world, at the least; a few more may be among them. */
  near(x: number, y: number, reachM: number): number[] {
    const r = reachM + 1;
    const x0 = Math.max(this.gx0, Math.floor((x * this.mx - r) / GRID_M));
    const x1 = Math.min(this.gx1, Math.floor((x * this.mx + r) / GRID_M));
    const y0 = Math.max(this.gy0, Math.floor((y * this.my - r) / GRID_M));
    const y1 = Math.min(this.gy1, Math.floor((y * this.my + r) / GRID_M));
    const stamp = ++this.stamp;
    const out: number[] = [];
    for (const i of this.wide) {
      this.seen[i] = stamp;
      out.push(i);
    }
    for (let cy = y0; cy <= y1; cy++)
      for (let cx = x0; cx <= x1; cx++) {
        const list = this.cells.get(cx * 2097152 + cy);
        if (list)
          for (const i of list)
            if (this.seen[i] !== stamp) {
              this.seen[i] = stamp;
              out.push(i);
            }
      }
    return out.sort((a, b) => a - b);
  }
}

const gridsOf = new WeakMap<RoadLine[], RoadGrid>();

/** A list's lattice, the roads added to the list since put in, and those given new points put in again; made anew if a road was taken out of the list. */
function roadGrid(roads: RoadLine[], s: Scale): RoadGrid {
  let grid = gridsOf.get(roads);
  if (!grid || grid.mx !== s.mx || grid.my !== s.my || grid.n > roads.length) {
    grid = new RoadGrid(s);
    gridsOf.set(roads, grid);
  }
  for (let i = 0; i < grid.n; i++) if (roads[i].pts !== grid.pts[i]) grid.moved(roads[i], i);
  while (grid!.n < roads.length) grid!.add(roads[grid!.n]);
  return grid!;
}

/** The places in a list of roads (in its order) of those that may come within so many metres of a point of the world: those with a run near it, if the list is long; else all. */
export function roadsNear(roads: RoadLine[], s: Scale, x: number, y: number, reachM: number): number[] {
  if (roads.length < GRID_FROM) return roads.map((_, i) => i);
  return roadGrid(roads, s).near(x, y, reachM);
}

/** The road of a list nearest a point of the world, and the point of its line nearest (see nearestOnRoad); of two as near, the first in the list. Null: the list has none. */
export function nearestRoad(roads: RoadLine[], s: Scale, x: number, y: number): { road: RoadLine; n: NonNullable<ReturnType<typeof nearestOnRoad>> } | null {
  const scan = (at: Iterable<number>) => {
    let near: { road: RoadLine; n: NonNullable<ReturnType<typeof nearestOnRoad>> } | null = null;
    for (const i of at) {
      // (only a road nearer than the nearest found is of use)
      const n = nearestOnRoad(roads[i], s, x, y, near?.n.d);
      if (n && (!near || n.d < near.n.d)) near = { road: roads[i], n };
    }
    return near;
  };
  if (roads.length < GRID_FROM) return scan(roads.keys());
  // (asked of the roads near, farther and farther: the nearest found within the reach asked is the nearest of all)
  const grid = roadGrid(roads, s);
  for (let reach = GRID_M; reach < 200000; reach *= 2) {
    const near = scan(grid.near(x, y, reach));
    if (near && near.n.d <= reach) return near;
  }
  return scan(roads.keys());
}

/** Whether a house would stand on ground that high water covers (see VillageEnv.floodAt): at a corner of its plan, the middle of a side, or its middle. */
export function flooded(b: Building, s: Scale, floodAt?: (x: number, y: number) => boolean): boolean {
  return !!floodAt && inWater(b, s, floodAt);
}

/** Whether water lies under a building: at a corner of its plan, the middle of a side, or its middle (`wetAt`: whether a point of the world is water). */
export function inWater(b: Building, s: Scale, wetAt: (x: number, y: number) => boolean): boolean {
  for (const fu of [-1, 0, 1]) for (const fv of [-1, 0, 1]) if (wetAt(...toWorld(b, s, (fu * b.w) / 2, (fv * b.d) / 2))) return true;
  return false;
}

/** Whether a fence runs through water: asked along the whole of it, for it may be long and a stream narrow. */
function ditched(b: Building, s: Scale, wetAt: (x: number, y: number) => boolean): boolean {
  const n = Math.max(1, Math.ceil(b.w / 3));
  for (let i = 0; i <= n; i++) if (wetAt(...toWorld(b, s, (i / n - 0.5) * b.w, 0))) return true;
  return false;
}

/**
 * A building set down by hand drawn to its neighbour. Where it comes within `reach` metres of
 * another's side, or a little into it, it is moved to stand wall to wall with it; and where a
 * side of it then lies within a metre of being in line with the neighbour's, into line (a row of
 * houses has one front). `turn`: it is first turned as the neighbour is, the nearest of the
 * neighbour's four ways to its own; without, it keeps its turn (it is by a road, which gave it)
 * and is drawn only to a neighbour that lies nearly square to it. Of several neighbours, the one
 * that moves it least. Null: none is near, or the nearest is met corner to corner.
 */
export function snapBeside(b: Building, others: Iterable<Building>, s: Scale, turn = true, reach = BESIDE_REACH_M): Building | null {
  const quarter = Math.PI / 2;
  let best: { b: Building; moved: number } | null = null;
  for (const o of others) {
    if (o.id === b.id || isFence(o)) continue;
    const [cu, cv] = toPlan(o, s, b.x, b.y);
    // (too far for any side of it to be near, however it is turned)
    const span = Math.hypot(b.w, b.d) / 2 + reach;
    if (Math.abs(cu) > o.w / 2 + span || Math.abs(cv) > o.d / 2 + span) continue;
    // (which of the neighbour's four ways is nearest its own)
    const k = Math.round((b.rot - o.rot) / quarter);
    const off = b.rot - (o.rot + k * quarter);
    if (!turn && Math.abs(off) > 0.21) continue;
    const across = (((k % 2) + 2) % 2) === 1;
    const hu = across ? b.d / 2 : b.w / 2;
    const hv = across ? b.w / 2 : b.d / 2;
    const gu = Math.abs(cu) - (o.w / 2 + hu);
    const gv = Math.abs(cv) - (o.d / 2 + hv);
    if (gu > reach || gv > reach || (gu >= 0 && gv >= 0)) continue;
    // (beside it along the way it is less far into it, or nearer to it)
    const alongU = gu > gv;
    let u = cu;
    let v = cv;
    const inLine = (c: number, half: number, mine: number) => {
      for (const to of [-half + mine, half - mine]) if (Math.abs(c - to) < IN_LINE_M) return to;
      return c;
    };
    if (alongU) {
      u = Math.sign(cu || 1) * (o.w / 2 + hu);
      v = inLine(cv, o.d / 2, hv);
    } else {
      v = Math.sign(cv || 1) * (o.d / 2 + hv);
      u = inLine(cu, o.w / 2, hu);
    }
    const [x, y] = toWorld(o, s, u, v);
    const moved = Math.hypot((x - b.x) * s.mx, (y - b.y) * s.my);
    if (!best || moved < best.moved) best = { b: { ...b, x, y, rot: turn ? o.rot + k * quarter : b.rot }, moved };
  }
  return best ? best.b : null;
}

/** Whether a round building, as the round it is (as broad as its plan is long), comes nearer than `gap` metres to another's plan. */
function roundMeets(round: Building, other: Building, s: Scale, gap: number): boolean {
  const [u, v] = toPlan(other, s, round.x, round.y);
  return Math.hypot(Math.max(0, Math.abs(u) - other.w / 2), Math.max(0, Math.abs(v) - other.d / 2)) < Math.max(round.w, round.d) / 2 + gap;
}

/**
 * Whether two buildings are in each other's way: their plans come nearer than `gap` metres (see
 * overlaps). Two lengths of wall are not: a wall's corner is one length run into another. A wall
 * and a round tower are asked of the tower as the round it is, not of the square about it: a
 * wall stands against a round tower from any side, and the square's corners would refuse it
 * from all but four. A fence is in nobody's way when it is set down by hand, nor anyone in its:
 * it ends at a house's wall or goes in under its eaves.
 */
function inWay(a: Building, b: Building, s: Scale, gap: number): boolean {
  if (gap <= 0 && (isFence(a) || isFence(b))) return false;
  if (isWall(a) && isWall(b)) return false;
  if (isWall(a) && isWallJoint(b) && b.figure === 'round') return roundMeets(b, a, s, gap);
  if (isWall(b) && isWallJoint(a) && a.figure === 'round') return roundMeets(a, b, s, gap);
  return overlaps(a, b, s, gap);
}

/**
 * Why a building may not stand as it is (null: it may): into another building (`others`: those
 * there, itself left out; see inWay), on a road, in water (`wetAt`: whether a point of the world
 * is water: a river, a lake, the sea), or on ground too steep for it. A gatehouse stands on a
 * road, and a fence's gate: the road goes through it.
 */
export function refusal(
  b: Building,
  s: Scale,
  others: Iterable<Building>,
  roads: RoadLine[],
  heightAt: (x: number, y: number) => number,
  wetAt: (x: number, y: number) => boolean = () => false,
  gap = GAP_M,
): Refusal | null {
  for (const o of others) if (o.id !== b.id && inWay(b, o, s, gap)) return 'overlap';
  // (a fence runs along a road's very edge and ends at it, and goes up and down any slope: only one across the road or in the water is refused)
  const fence = isFence(b);
  if (!isGatehouse(b) && !isFenceGate(b) && onRoad(fence ? { ...b, w: b.w - 2 * VERGE_M, d: -2 * VERGE_M } : b, roads, s)) return 'road';
  if (fence) return ditched(b, s, wetAt) ? 'water' : null;
  if (inWater(b, s, wetAt)) return 'water';
  if (groundUnder(b, s, heightAt).steep) return 'steep';
  return null;
}

/**
 * A building by a road moved along it, as little as may be, to where it may stand: beside its
 * neighbours and not into them. `at`: where it was put along the road, metres. Null: there is no
 * room within `reach` metres either way.
 */
export function settleBeside(
  b: Building,
  road: RoadLine,
  side: 1 | -1,
  along: number,
  s: Scale,
  free: (b: Building) => boolean,
  reach = 40,
): Building | null {
  for (let off = 0; off <= reach; off += 0.5)
    for (const dir of off === 0 ? [1] : [1, -1]) {
      const at = pointAlong(road, s, along + dir * off);
      if (!at) continue;
      const c = besideRoad(b, road, s, at, side);
      if (free(c)) return c;
    }
  return null;
}

/** A number in 0 … 1 after another, the same run for the same seed. */
export function runOf(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

/**
 * Buildings in a row along each side of a road, from `from` to `to` metres along it: of about
 * the given shape, their sizes and the gaps between them a little uneven, each a step back from
 * the road and some a little more, some turned gable to the road. `free`: whether a building may
 * stand as it is (asked of each, those of the row already set among the rest); `most`: no more
 * than this many; `loose`: the most a gap between two is wider than the least, metres (a town's
 * street is built close, a village's houses stand apart, each in its yard); `least`: the least
 * gap; `turned`: the share that stand gable to the road; `sides`: which sides of the road are
 * built (1: to the right of the way its line runs), both where not told.
 */
export function rowAlong(
  road: RoadLine,
  shape: BuildingShape,
  s: Scale,
  rnd: () => number,
  newId: () => string,
  free: (b: Building, row: Building[]) => boolean,
  from = 0,
  to = roadLength(road, s),
  most = 600,
  loose = 5,
  least = GAP_M + 1,
  turned = 0.18,
  sides: readonly (1 | -1)[] = [1, -1],
): Building[] {
  const side = (m: number) => Math.min(BUILDING_MAX_M, Math.max(BUILDING_MIN_M, m));
  const row: Building[] = [];
  for (const sideOf of sides) {
    let pos = from + 2 + rnd() * 6;
    while (pos < to && row.length < most) {
      const w = side(shape.w * (0.8 + 0.45 * rnd()));
      const d = side(shape.d * (0.85 + 0.3 * rnd()));
      // (some stand gable to the road: the plan turned a quarter, its depth along the road)
      const across = rnd() < turned;
      const front = across ? d : w;
      const at = pointAlong(road, s, pos + front / 2);
      if (!at || pos + front > to) break;
      const storeys = Math.max(1, shape.storeys + (rnd() < 0.15 ? 1 : 0));
      const lying = besideRoad({ id: newId(), x: 0, y: 0, ...shape, storeys, w: front, d: across ? w : d }, road, s, at, sideOf, rnd() * 2);
      const b: Building = across ? { ...lying, w, d, rot: lying.rot + Math.PI / 2 } : lying;
      if (!free(b, row)) {
        pos += 2;
        continue;
      }
      row.push(b);
      pos += front + least + rnd() * loose;
    }
  }
  return row;
}

/** The buildings near a building, found quickly: a town has hundreds and a map thousands, and each new one is asked of its neighbours alone (asked of them all, a village of forty houses took longer to plan than a town of five hundred). */
export class Near {
  /** The buildings that were there before (see `add`), and those of the list being built (see `about`), each in the cell of the lattice it stands in. */
  private fixed = new Map<number, Building[]>();
  private own = new Map<number, Building[]>();
  private taken = 0;
  private last: Building | undefined;
  private readonly s: Scale;
  private readonly side = 48;

  constructor(s: Scale) {
    this.s = s;
  }

  private key(b: { x: number; y: number }, dx = 0, dy = 0): number {
    return (Math.floor((b.x * this.s.mx) / this.side) + dx) * 2097152 + Math.floor((b.y * this.s.my) / this.side) + dy;
  }

  private put(into: Map<number, Building[]>, b: Building) {
    const k = this.key(b);
    const list = into.get(k);
    if (list) list.push(b);
    else into.set(k, [b]);
  }

  /** A building that stands there already. */
  add(b: Building) {
    this.put(this.fixed, b);
  }

  /**
   * The buildings that may meet `b`, those within `reach` metres of it middle to middle (the
   * least: a cell of the lattice): of those that were there, and of the list being built, whose
   * new ones are taken in first (and all of it again, where some were taken out of it).
   */
  about(b: { x: number; y: number }, list: Building[], reach = 0): Building[] {
    // (some were taken out of the list since: what was the last taken in is no longer where it was)
    if (this.taken && list[this.taken - 1] !== this.last) {
      this.own.clear();
      this.taken = 0;
    }
    for (; this.taken < list.length; this.taken++) this.put(this.own, list[this.taken]);
    this.last = list[this.taken - 1];
    const n = Math.max(1, Math.ceil(reach / this.side));
    const out: Building[] = [];
    for (let dy = -n; dy <= n; dy++)
      for (let dx = -n; dx <= n; dx++) {
        const k = this.key(b, dx, dy);
        const there = this.fixed.get(k);
        if (there) out.push(...there);
        const mine = this.own.get(k);
        if (mine) out.push(...mine);
      }
    return out;
  }
}
