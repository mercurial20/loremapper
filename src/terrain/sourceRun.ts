import { evenSpacing, simplifyPath, smoothstep } from '../core/math';
import { biomeIndex } from '../core/planet';
import { alongCurve, curveLengths, nearestOnCurve, riverCurve, sourceWidth, widthAlongFlow } from '../model/rivers';
import type { PathFeature, Vec2, WaterSource } from '../model/types';
import { meander, oxbowsFrom } from './meander';
import { clearLake, isOpenWater, lakeAt, lakesFollowGround, setLake } from './lakes';
import { cellsAlong, erodeRiver } from './riverErosion';
import { DRY_LAND, isLake, type TerrainModel, type TileChange } from './TerrainModel';
import { aridityAt, climateLatAt, simulateSource, type SimRiver } from './waterSim';
import { buildCatchment, collectRunoff, type Catchment } from './catchment';
import { RiverSegments, selfCrossing } from './riverSegments';
import { sourceOxbows } from './oxbows';
import { lakeChannels } from './lakeChannels';

/** Sources are calculated on a worker's terrain copy, then applied together as one undo step. */
export type Water = { paths: Record<string, PathFeature>; sources: Record<string, WaterSource> };
export interface WaterRun { before: Water; after: Water; changes: TileChange[] }
export interface SourceRunOptions {
  seed: number;
  color: string;
  catchment?: Catchment;
  /** Smallest width used for loops on this grid, cells; finer detail grids can lower it. */
  minLoop?: number;
  progress?: (stage: 'catchment' | 'water' | 'meanders', fraction: number) => void;
}

/** A larger river can cross a deeper sill, without turning a deep basin into a channel. */
export const carvingDepth = (q: number) => 4 + 6 * Math.log10(1 + Math.max(0, q));

/** Local target by valley slope: mountains … foothills … plain … lowlands. */
export function targetSinuosity(slope: number): number {
  const knots = [[0.0001, 1.95], [0.0005, 1.6], [0.001, 1.42], [0.005, 1.25], [0.02, 1.1], [0.03, 1.06]];
  if (slope <= knots[0][0]) return knots[0][1];
  for (let i = 1; i < knots.length; i++) {
    const [a, v] = knots[i - 1];
    const [b, w] = knots[i];
    if (slope <= b) return v + (w - v) * smoothstep(Math.log(a), Math.log(b), Math.log(slope));
  }
  return knots.at(-1)![1];
}

/** With cutting switched off a sill is a dam, even on a broad, flat valley floor. */
export function sourceCarve(s: Pick<WaterSource, 'cuts' | 'catchment'>) {
  return !s.cuts ? 0 : s.catchment ? carvingDepth : 4;
}
/** Cells beyond another river's banks within which the courses join. */
const JOIN = 2;

/** The net evaporation a source's water meets, mm a year: its own, or the climate's at its latitude. */
export function sourceAridity(model: TerrainModel, s: Pick<WaterSource, 'at' | 'aridity'>): number {
  if (s.aridity !== null) return s.aridity;
  return Math.round(aridityAt(climateLatAt(model.planet, model.geo, s.at[1])));
}

/** Whether a cell is marsh: painted with the swamp biome. */
export const marshOf = (model: TerrainModel) => {
  const swamp = biomeIndex('swamp');
  return (k: number) => model.biomeAt((k % model.W) + 0.5, Math.floor(k / model.W) + 0.5) === swamp;
};

/** Cells covered by the rivers, with the river on each (where other water joins them). */
export function riverCells(model: TerrainModel, paths: Record<string, PathFeature>): Map<number, string> {
  const W = model.W;
  const out = new Map<number, string>();
  for (const p of Object.values(paths)) {
    if (p.kind !== 'river' || p.hidden || p.oxbow || p.points.length < 2) continue;
    const r = p.width / 2 + JOIN;
    const R = Math.ceil(r);
    const c = riverCurve(p.points);
    for (let i = 0; i < c.length; i++) {
      const [x, y] = c[i];
      for (let dy = -R; dy <= R; dy++)
        for (let dx = -R; dx <= R; dx++) {
          if (dx * dx + dy * dy > r * r) continue;
          const cy = Math.floor(y + dy);
          if (cy < 0 || cy >= model.H) continue;
          const cx = model.geo.wrapX(Math.floor(x + dx));
          if (cx < 0 || cx >= W) continue;
          out.set(cy * W + cx, p.id);
        }
    }
  }
  return out;
}

/** Over this many cells below a source its river gathers its water (the brooks of its upper basin). */
const HEAD = 30;

/**
 * The course of a simulated river, smoothed and resampled every cell, unwrapped from `x0`, and
 * its discharge at a distance along it. Below the source itself (`head`) the water gathers over
 * the first stretch, so the river starts as a stream and widens.
 */
function toCourse(model: TerrainModel, r: SimRiver, x0: number, head: boolean, smoothing = SMOOTH): { course: Vec2[]; flowAt: (s: number) => number } {
  const raw: Vec2[] = [];
  let prev = x0;
  for (const [x, y] of r.points) {
    let ux = x;
    if (model.geo.wraps) ux = prev + model.geo.deltaX(prev, x);
    raw.push([ux, y]);
    prev = ux;
  }
  const cum = curveLengths(raw);
  const total = cum[cum.length - 1] || 1;
  // water steps from cell to cell; the river's course is that path smoothed over a few cells
  const course = smoothCourse(raw, smoothing);
  const len = curveLengths(course).at(-1) || 1;
  const flowAt = (sc: number) => {
    // (along the smoothed course, as far along the raw one)
    const s = (Math.min(Math.max(sc, 0), len) / len) * total;
    let lo = 1;
    let hi = cum.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] < s) lo = mid + 1;
      else hi = mid;
    }
    const j = Math.max(1, lo);
    const u = Math.min(1, Math.max(0, (s - cum[j - 1]) / Math.max(1e-9, cum[j] - cum[j - 1])));
    const gather = head ? 0.1 + 0.9 * Math.sqrt(Math.min(1, s / Math.min(HEAD, 0.4 * total))) : 1;
    return Math.round((r.flow[j - 1] + (r.flow[j] - r.flow[j - 1]) * u) * gather * 100) / 100;
  };
  return { course, flowAt };
}

/** How far (cells) a river's course is smoothed along its length. */
const SMOOTH = 4;

/**
 * A line smoothed along its length: resampled every cell, each point the Gaussian-weighted mean of
 * its neighbours (`sigma` cells); the ends stay where they are.
 */
export function smoothCourse(line: Vec2[], sigma: number): Vec2[] {
  if (line.length < 3) return line;
  const cum = curveLengths(line);
  const total = cum[cum.length - 1];
  const n = Math.max(2, Math.ceil(total) + 1);
  const pts: Vec2[] = [];
  let j = 1;
  for (let k = 0; k < n; k++) {
    const s = (k / (n - 1)) * total;
    while (j < line.length - 1 && cum[j] < s) j++;
    const u = Math.min(1, Math.max(0, (s - cum[j - 1]) / Math.max(1e-9, cum[j] - cum[j - 1])));
    pts.push([line[j - 1][0] + (line[j][0] - line[j - 1][0]) * u, line[j - 1][1] + (line[j][1] - line[j - 1][1]) * u]);
  }
  const R = Math.ceil(3 * sigma);
  const w = Array.from({ length: R + 1 }, (_, i) => Math.exp(-((i / sigma) ** 2) / 2));
  return pts.map((_, k) => {
    // near an end the window shrinks to stay symmetric, so the end itself does not move
    const r = Math.min(R, k, n - 1 - k);
    let x = 0;
    let y = 0;
    let ws = 0;
    for (let i = -r; i <= r; i++) {
      const wi = w[Math.abs(i)];
      x += pts[k + i][0] * wi;
      y += pts[k + i][1] * wi;
      ws += wi;
    }
    return [x / ws, y / ws];
  });
}

/**
 * A simulated river as it is drawn: its course meanders where its floodplain is flat (the
 * steeper the reach, the straighter), held at its ends and under lakes, never out into the sea or
 * a lake or up the valley side; the loops it once made are left beside it as oxbow lakes.
 */
function winding(model: TerrainModel, r: SimRiver, x0: number, options: {
  head: boolean; key: string; others: Set<number>; widthM: number | null | undefined;
  natural: boolean; minLoop: number; segments?: RiverSegments<string>;
}): { points: Vec2[]; flow: number[]; oxbows: { points: Vec2[]; width: number }[] } {
  const { head, key, others, widthM, natural, minLoop, segments } = options;
  // A sub-grid river must keep the valley's turns; smoothing over four whole cells can
  // move it onto a valley side before migration has even started.
  const { course, flowAt } = toCourse(model, r, x0, head, natural ? Math.max(0.5, 2 * minLoop) : SMOOTH);
  const cellKm = model.geo.kmPerCellY;
  const total = curveLengths(course).at(-1) || 0;
  const n = course.length;
  if (n < 3 || total < 4) return { ...lineOf(course, flowAt, total), oxbows: [] };
  // the ground along the course, and its slope
  const lengths = curveLengths(course);
  const position = (s: number): [number, number] => {
    let lo = 1, hi = n - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (lengths[mid] < s) lo = mid + 1; else hi = mid; }
    return [lo, Math.max(0, Math.min(1, (s - lengths[lo - 1]) / Math.max(1e-9, lengths[lo] - lengths[lo - 1])))];
  };
  const at = (s: number): Vec2 => {
    if (!natural) return course[Math.min(n - 1, Math.max(0, Math.round((s / total) * (n - 1))))];
    const [i, f] = position(s);
    return [course[i - 1][0] + f * (course[i][0] - course[i - 1][0]), course[i - 1][1] + f * (course[i][1] - course[i - 1][1])];
  };
  const ground = course.map(([x, y]) => model.heightAt(model.geo.wrapX(x), y));
  const groundAt = (s: number) => {
    if (!natural) return ground[Math.min(n - 1, Math.max(0, Math.round((s / total) * (n - 1))))];
    const [i, f] = position(s);
    return ground[i - 1] + f * (ground[i] - ground[i - 1]);
  };
  let qmax = 0;
  for (let k = 0; k <= 20; k++) qmax = Math.max(qmax, flowAt((k / 20) * total));
  const wMax = sourceWidth(qmax, cellKm, widthM);
  const width = (s: number) => widthAlongFlow(wMax, flowAt(s), qmax, widthM !== undefined);
  const loops = (s: number) => Math.max(minLoop, width(s));
  const span = 5;
  const slopeAt = (s: number) => {
    const half = Math.max(span, 20 * loops(s));
    const a = at(s - half);
    const b = at(s + half);
    const distance = model.geo.distanceKm(...a, ...b) * 1000;
    return Math.max(0, groundAt(s - half) - groundAt(s + half)) / Math.max(1e-6, distance);
  };
  const mobility = (s: number) => {
    const w = natural ? loops(s) : width(s);
    // held at its ends (the source, a mouth, a join)
    const ends = Math.min(1, s / (3 * w), (total - s) / (3 * w));
    if (ends <= 0) return 0;
    const [x, y] = at(s);
    if (isOpenWater(model, model.geo.wrapX(x), y)) return 0;
    if (natural) return Math.min(1, ends);
    // the steeper the reach, the straighter (lowland rivers wind at slopes below about 0.3 m a km)
    const slope = Math.max(0, groundAt(s - span) - groundAt(s + span)) / (2 * span * cellKm * 1000);
    return Math.min(1, ends) * (1 - smoothstep(3e-4, 3e-3, slope));
  };
  // how far above its course it may wander up the floodplain (more on a coarse map, whose cells
  // hold more relief than a floodplain has)
  const rise = (s: number) => 3 + 1.5e-3 * width(s) * cellKm * 1000;
  // the ground of the cells it may move over (NaN: water), as it is asked for
  const cellGround = new Map<number, number>();
  const W = model.W;
  const groundOf = (x: number, y: number) => {
    const cx = model.geo.wrapX(Math.floor(x));
    const k = Math.floor(y) * W + cx;
    let g = cellGround.get(k);
    if (g === undefined) {
      g = model.height.get(cx, Math.floor(y));
      const lv = model.lake.get(cx, Math.floor(y));
      // (the sea, or a lake's water; dry lowland under the sea's level is ground the water runs over)
      if ((g < model.seaLevel && lv !== DRY_LAND) || (isLake(lv) && lv > g)) g = NaN;
      cellGround.set(k, g);
    }
    return g;
  };
  const allowed = (x: number, y: number, s: number) => {
    if (y < 0 || y >= model.H || (!model.geo.wraps && (x < 0 || x >= W))) return false;
    const g = groundOf(x, y);
    let floor: number;
    if (natural) {
      // Migration also moves a bend up/down its valley. Compare with the valley floor at
      // that position, not the old node's height: otherwise steep reaches cannot bend at all.
      const [i, f] = position(s);
      const base: Vec2 = [course[i - 1][0] + f * (course[i][0] - course[i - 1][0]), course[i - 1][1] + f * (course[i][1] - course[i - 1][1])];
      const dx = course[i][0] - course[i - 1][0], dy = course[i][1] - course[i - 1][1];
      const along = ((x - base[0]) * dx + (y - base[1]) * dy) / Math.max(1e-9, Math.hypot(dx, dy));
      floor = groundAt(s + along);
    } else floor = groundAt(s);
    // (and never over another river or an oxbow lake)
    return g === g && (natural ? model.heightAt(model.geo.wrapX(x), y) : g) <= floor + rise(s) && (natural || !others.has(Math.floor(y) * W + model.geo.wrapX(Math.floor(x))));
  };
  const seed = hashKey(key);
  // Bends lengthen and merge as they mature; start the growing mode at 8.3 widths.
  const resolution = natural ? { minStep: minLoop / 3, wavelength: 8.3 } : {};
  const allowedSegment = segments ? (a: Vec2, b: Vec2) => !segments.first(a, b) : undefined;
  const now = meander({ points: course, width: loops, mobility, allowed, allowedSegment, seed, ...(natural ? { sinuosity: (s) => targetSinuosity(slopeAt(s)) } : {}), ...resolution });
  // New sources leave the loops actually cut off during migration. Legacy sources retain
  // their former-course reconstruction, so rerunning one preserves its established style.
  const former = natural ? null : meander({ points: course, width: loops, mobility, allowed, seed: seed ^ 0x51ed27, sinuosity: 2.8 });
  // control points close enough to keep the loops' shape
  const pts = now.points;
  const keep: number[] = [0];
  for (let k = 1; k < pts.length - 1; k++) {
    const p = pts[keep[keep.length - 1]];
    if (Math.hypot(pts[k][0] - p[0], pts[k][1] - p[1]) >= (natural ? 0.5 * loops(now.along[k]) : Math.max(0.8, 0.9 * width(now.along[k])))) keep.push(k);
  }
  keep.push(pts.length - 1);
  let points = keep.map((k) => pts[k]);
  let along = keep.map((k) => now.along[k]);
  if (natural) {
    // Check the rendered spline too: a safe node polygon can still bow across a neighbour.
    // Shorten only the offending bends towards their original valley course.
    if (segments) for (let pass = 0; pass < 8; pass++) {
      const curve = riverCurve(points), per = (curve.length - 1) / (points.length - 1);
      const move = new Set<number>();
      for (let i = 1; i < curve.length; i++) if (segments.first(curve[i - 1], curve[i])) {
        const k = Math.floor((i - 1) / per);
        for (let j = Math.max(1, k - 1); j <= Math.min(points.length - 2, k + 2); j++) move.add(j);
      }
      if (!move.size) break;
      points = points.map((p, i) => { const base = at(along[i]); return move.has(i) ? [(p[0] + base[0]) / 2, (p[1] + base[1]) / 2] : p; });
    }
    // A neck crossing becomes a cutoff. Removing controls strictly shortens the course;
    // checking again includes the replacement spline, not just its control polygon.
    for (;;) {
      const curve = riverCurve(points), hit = selfCrossing(curve, model.geo);
      if (!hit) break;
      const per = (curve.length - 1) / (points.length - 1);
      const from = Math.floor(hit.from / per), to = Math.ceil((hit.to + 1) / per);
      const first = to > from + 1 ? from + 1 : Math.min(points.length - 2, Math.max(1, from + 1));
      const last = Math.max(first + 1, to);
      points = [...points.slice(0, first), ...points.slice(last)];
      along = [...along.slice(0, first), ...along.slice(last)];
    }
  }
  const occupied = new RiverSegments<string>(model.geo);
  const mark = (line: Vec2[]) => { const c = riverCurve(line); for (let i = 1; i < c.length; i++) occupied.add(c[i - 1], c[i], 'river'); };
  mark(points);
  const oxbows: { points: Vec2[]; width: number }[] = [];
  const oldLoops = former ? oxbowsFrom(former, now.points, width) : sourceOxbows(now.oxbows, points, loops, model.geo, segments);
  for (const o of oldLoops) {
    const line = natural ? o.points : evenSpacing(simplifyPath(o.points, 0.05), Math.max(1, width(o.along))) as Vec2[];
    if (line.length < 3) continue;
    const c = riverCurve(line);
    if (natural && (selfCrossing(c, model.geo) || c.some((p, i) => i > 0 && (occupied.first(c[i - 1], p) || segments?.first(c[i - 1], p))))) continue;
    oxbows.push({ points: line, width: 0.8 * width(o.along) });
    mark(line);
  }
  return { points, flow: along.map(flowAt), oxbows };
}

/** A course as control points and the discharge at each. */
function lineOf(course: Vec2[], flowAt: (s: number) => number, total: number): { points: Vec2[]; flow: number[] } {
  const points = evenSpacing(simplifyPath(course, 0.3), 5) as Vec2[];
  const along = curveLengths(points);
  const all = along[along.length - 1] || 1;
  return { points, flow: points.map((_, i) => flowAt((along[i] / all) * total)) };
}

/** The cells the rivers and oxbow lakes on the map cover, with a cell to spare beside them. */
function taken(model: TerrainModel, paths: Record<string, PathFeature>): Set<number> {
  const W = model.W;
  const out = new Set<number>();
  for (const p of Object.values(paths)) {
    if (p.kind !== 'river' || p.hidden || p.points.length < 2) continue;
    const r = p.width / 2 + 1;
    const R = Math.ceil(r);
    for (const [x, y] of riverCurve(p.points))
      for (let dy = -R; dy <= R; dy++)
        for (let dx = -R; dx <= R; dx++) {
          if (dx * dx + dy * dy > r * r) continue;
          const cy = Math.floor(y + dy);
          const cx = model.geo.wrapX(Math.floor(x + dx));
          if (cy >= 0 && cy < model.H && cx >= 0 && cx < W) out.add(cy * W + cx);
        }
  }
  return out;
}

/** A number from a string, to seed a river's own pattern. */
function hashKey(k: string): number {
  let h = 2166136261;
  for (let i = 0; i < k.length; i++) h = Math.imul(h ^ k.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Smoothing a confluence can bow across its receiving river before the final control.
 * End at the first actual meeting, and recheck the shortened spline. */
function fitConfluence(model: TerrainModel, points: Vec2[], flow: number[], segments: RiverSegments<string>, paths: Record<string, PathFeature>) {
  let join: { id: string; t: number } | undefined;
  for (;;) {
    const curve = riverCurve(points), per = (curve.length - 1) / (points.length - 1);
    let changed = false;
    for (let i = 1; i < curve.length; i++) {
      const hit = segments.first(curve[i - 1], curve[i], (id) => !paths[id].oxbow);
      if (!hit) continue;
      const control = Math.floor((i - 1) / per), f = (i - 1 + hit.t) / per - control;
      const q = flow[control] + f * (flow[control + 1] - flow[control]);
      const keep = Math.max(1, control);
      points = [...points.slice(0, keep), hit.at];
      flow = [...flow.slice(0, keep), q];
      const parent = riverCurve(paths[hit.value].points);
      const ref = parent[0][0];
      // The index returns a point in the tributary's unwrapped copy. Translate to the
      // parent's copy before measuring its outlet fraction.
      join = { id: hit.value, t: nearestOnCurve(parent, [ref + model.geo.deltaX(ref, hit.at[0]), hit.at[1]]).t };
      changed = true;
      break;
    }
    if (!changed) return { points, flow, join };
  }
}

/** Take away what a source made: its rivers and the lakes it filled. */
function unmake(model: TerrainModel, s: WaterSource, paths: Record<string, PathFeature>, changes: TileChange[]) {
  for (const p of Object.values(paths)) if (p.source === s.id) delete paths[p.id];
  const W = model.W;
  for (const k of s.made.lakes) {
    const cells = lakeAt(model, (k % W) + 0.5, Math.floor(k / W) + 0.5);
    const c = cells.length ? clearLake(model, cells) : null;
    if (c) changes.push(c);
  }
}

/** Run a source: its water's course, rivers and lakes. Returns the source with what it made. */
function make(model: TerrainModel, s: WaterSource, paths: Record<string, PathFeature>, changes: TileChange[], options: SourceRunOptions): WaterSource {
  const cells = riverCells(model, paths);
  const W = model.W;
  const joinRiver = (at: Vec2) => {
    const id = cells.get(Math.floor(at[1]) * W + ((Math.floor(at[0]) % W) + W) % W);
    if (!id) return null;
    const p = paths[id];
    const ref = p.points[0][0];
    const n = nearestOnCurve(riverCurve(p.points), [ref + model.geo.deltaX(ref, at[0]), at[1]]);
    return { id, t: n.t };
  };
  const { seed, color } = options;
  const catchment = s.catchment ? options.catchment : undefined;
  const runoff = catchment ? collectRunoff(catchment, s.aridity) : undefined;
  options.progress?.('water', 0);
  const res = simulateSource(model, { at: s.at, q: s.q, aridity: sourceAridity(model, s), seepage: 0, carve: sourceCarve(s), runoff, keepWaterFrom: s.keepWaterFrom, seed, marsh: marshOf(model) }, joinRiver);
  const lakes: number[] = [];
  for (const l of res.lakes) {
    const c = setLake(model, l.cells, l.level);
    if (c) changes.push(c);
    // a cell of it to find it by later: its deepest
    let deep = l.cells[0];
    for (const k of l.cells) if (model.heightAt((k % W) + 0.5, Math.floor(k / W) + 0.5) < model.heightAt((deep % W) + 0.5, Math.floor(deep / W) + 0.5)) deep = k;
    lakes.push(deep);
  }
  const cellKm = model.geo.kmPerCellY;
  let x0 = s.at[0];
  let previousEnd: Vec2 | null = null;
  res.rivers.forEach((r, i) => {
    options.progress?.('meanders', i / res.rivers.length);
    // Routing starts at a terrain cell, but the drawn spring stays where it was placed.
    if (s.catchment && i === 0 && !r.fromLake) r.points[0] = [...s.at];
    // A lake's across-course starts in the entry cell too. Preserve the incoming
    // river's sub-cell position, or it leaves a separate stump beside that river.
    if (s.catchment && r.fromLake && previousEnd) r.points[0] = [...previousEnd];
    let segments: RiverSegments<string> | undefined;
    if (s.catchment && Object.values(paths).some((p) => p.kind === 'river' && !p.hidden)) {
      segments = new RiverSegments(model.geo);
      for (const p of Object.values(paths)) if (p.kind === 'river' && !p.hidden) {
        const c = riverCurve(p.points);
        for (let j = 1; j < c.length; j++) segments.add(c[j - 1], c[j], p.id);
      }
    }
    if (r.join && s.catchment) r.points[r.points.length - 1] = alongCurve(riverCurve(paths[r.join.id].points), r.join.t).at;
    const wound = winding(model, r, x0, {
      head: !s.catchment && i === 0 && !r.fromLake,
      key: s.catchment ? `${seed}:${s.id}-r${i}` : `${s.id}-r${i}`,
      others: s.catchment ? new Set() : taken(model, paths), widthM: s.widthM,
      natural: !!s.catchment, minLoop: s.catchment ? options.minLoop ?? 0.3 : 0.9, segments,
    });
    const fitted = segments && r.join ? fitConfluence(model, wound.points, wound.flow, segments, paths) : null;
    const { points, flow } = fitted ?? wound;
    let { oxbows } = wound;
    if (fitted?.join) r.join = fitted.join;
    if (fitted?.join && oxbows.length) {
      const channel = new RiverSegments<null>(model.geo), curve = riverCurve(points);
      for (let j = 1; j < curve.length; j++) channel.add(curve[j - 1], curve[j], null);
      oxbows = oxbows.filter((o) => { const c = riverCurve(o.points); return !c.some((p, j) => j > 0 && channel.first(c[j - 1], p)); });
    }
    x0 = points[points.length - 1][0];
    previousEnd = points[points.length - 1];
    if (points.length < 2) return;
    const id = `${s.id}-r${i}`;
    oxbows.forEach((o, k) => {
      const oid = `${id}-o${k}`;
      paths[oid] = { id: oid, kind: 'river', points: o.points, width: o.width, physicalWidth: s.widthM !== undefined, color, style: 'solid', taper: false, oxbow: true, source: s.id, name: paths[oid]?.name ?? '', hidden: false, locked: false };
    });
    paths[id] = {
      id,
      kind: 'river',
      points,
      width: sourceWidth(Math.max(...flow), cellKm, s.widthM),
      physicalWidth: s.widthM !== undefined,
      color,
      style: 'solid',
      taper: false,
      outlet: r.join ? { kind: 'path', id: r.join.id, t: r.join.t } : r.to === 'water' ? { kind: 'water' } : undefined,
      source: s.id,
      flow,
      widenBelowTributaries: s.widthM === null,
      name: paths[id]?.name ?? '',
      hidden: false,
      locked: false,
    };
  });
  // A closed lake can fill several pools across shallow saddles. Its inlet ends in
  // the first pool; keep the connections to the others where smoothing dries a sill.
  const courses = Object.values(paths).filter((p) => p.source === s.id && !p.oxbow).map((p) => riverCurve(p.points));
  res.lakes.forEach((lake, i) => lakeChannels(model, lake.cells, courses).forEach((points, j) => {
    const id = `${s.id}-l${i}-c${j}`;
    paths[id] = {
      id, kind: 'river', points, flow: points.map(() => lake.inflow),
      width: sourceWidth(lake.inflow, cellKm, s.widthM), physicalWidth: s.widthM !== undefined,
      color, style: 'solid', taper: false, outlet: { kind: 'water' }, source: s.id,
      name: paths[id]?.name ?? '', hidden: false, locked: false,
    };
  }));
  // where its water goes, so an edit of the ground there runs it again
  let box: [number, number, number, number] = [s.at[0], s.at[1], s.at[0], s.at[1]];
  const grow = (x: number, y: number) => (box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)]);
  for (const p of Object.values(paths)) if (p.source === s.id) for (const [x, y] of p.points) grow(x, y);
  for (const l of res.lakes)
    for (const k of l.cells) {
      const x = (k % W) + 0.5;
      grow(s.at[0] + model.geo.deltaX(s.at[0], x), Math.floor(k / W) + 0.5);
    }
  return { ...s, made: { lakes, end: res.end, box, stoppedAt: res.rivers.at(-1)?.points.at(-1) } };
}

/**
 * Cut a source's rivers into the ground along the course they run now (their beds, and valleys
 * as steep as the hills around): through ground raised across them since, a gorge.
 */
function cutCourses(model: TerrainModel, id: string, paths: Record<string, PathFeature>, changes: TileChange[]) {
  const W = model.W;
  for (const p of Object.values(paths)) {
    if (p.source !== id || p.oxbow || p.points.length < 2) continue;
    const cells = cellsAlong(model, riverCurve(p.points), p.width);
    const end = p.points[p.points.length - 1];
    const c = erodeRiver(model, { fresh: cells.values(), wet: (x, y) => cells.has(y * W + x), mouth: [end[0], end[1]] });
    if (!c) continue;
    changes.push(c);
    const lc = lakesFollowGround(model, c);
    if (lc) changes.push(lc);
  }
}

/**
 * Run sources (and those whose water joins theirs) with the document's sources set to `next`.
 * The rivers of the sources in `cut` are first cut into the ground along their present course.
 */
export function runSources(model: TerrainModel, before: Water, next: Record<string, WaterSource>, run: string[], removed: WaterSource[] = [], cut: string[] = [], options: SourceRunOptions): WaterRun {
  const paths = { ...before.paths };
  const sources = { ...next };
  const changes: TileChange[] = [];
  for (const id of cut) cutCourses(model, id, paths, changes);
  // sources whose rivers join the rivers of those that run again: their joins move, so they run too
  const todo = new Set(run.filter((id) => sources[id]));
  const gone = new Set([...todo, ...removed.map((s) => s.id)]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const p of Object.values(paths)) {
      if (!p.source || gone.has(p.source) || !sources[p.source] || p.outlet?.kind !== 'path') continue;
      const into = paths[p.outlet.id]?.source;
      if (into && gone.has(into)) {
        gone.add(p.source);
        todo.add(p.source);
        grew = true;
      }
    }
  }
  if ([...todo].some((id) => sources[id]?.catchment) && (!options.catchment || cut.length)) {
    options.progress?.('catchment', 0);
    options.catchment = buildCatchment(model, (f) => options.progress?.('catchment', f));
  }
  // what they made goes first (latest first, so lakes laid over others come off cleanly)
  for (const s of removed) unmake(model, s, paths, changes);
  for (const id of todo) unmake(model, before.sources[id] ?? sources[id], paths, changes);
  // then they run again, each joining the rivers that are there
  for (const id of todo) sources[id] = make(model, sources[id], paths, changes, options);
  // Rerouting changes the bed and the discharge, not the cartographer's labels and display choices.
  for (const p of Object.values(paths)) {
    const old = before.paths[p.id];
    if (!p.source || !old || p === old || p.source !== old.source) continue;
    paths[p.id] = {
      ...p, name: old.name, nameAt: old.nameAt, nameGroup: old.nameGroup, nameStyle: old.nameStyle,
      showName: old.showName, locked: old.locked, secret: old.secret, hidden: old.hidden,
      widenBelowTributaries: old.widenBelowTributaries,
    };
  }
  const after: Water = { paths, sources };
  return { before, after, changes };
}
