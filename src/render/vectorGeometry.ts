import type { Graphics } from 'pixi.js';
import { catmullRom, simplifyPath } from '../core/math';
import type { Vec2 } from '../model/types';

/** Sample a spline adaptively so segments are ~`pxStep` screen pixels long. */
export function sampleSpline(points: Vec2[], zoom: number, closed = false, pxStep = 5): Vec2[] {
  if (points.length < 2) return points.slice();
  let len = 0;
  for (let i = 1; i < points.length; i++) len += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  const segs = closed ? points.length : points.length - 1;
  const perSeg = Math.max(2, Math.min(48, Math.ceil((len * zoom) / pxStep / Math.max(1, segs))));
  return catmullRom(points, perSeg, closed);
}

/** Outlines of more corners than this are traced, not drawn: they are shown as they are, corner to corner. */
export const DENSE_OUTLINE = 300;

/**
 * A territory's outline to draw or measure: a smooth curve through the corners of one drawn by
 * hand; a traced one (filled between borders, or of very many corners) as it is, with the corners
 * that would not show at this zoom left out, so that a coast of thousands of corners stays light.
 */
export function outlineCurve(t: { points: Vec2[]; seed?: Vec2 }, zoom: number, pxStep = 6): Vec2[] {
  if (!fixedOutline(t)) return sampleSpline(t.points, zoom, true, pxStep);
  const pts = t.points;
  // (asked for on every move of the mouse over the map: kept by the zoom, to a third of a doubling)
  const bucket = Math.round(Math.log2(zoom) * 3);
  let kept = thinned.get(pts);
  if (!kept) thinned.set(pts, (kept = new Map()));
  const have = kept.get(bucket);
  if (have) return have;
  // (cut where it is farthest from its first corner, so both halves keep their ends)
  let far = 0;
  let best = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2;
    if (d > best) {
      best = d;
      far = i;
    }
  }
  const tol = 0.4 / 2 ** (bucket / 3);
  const a = simplifyPath(pts.slice(0, far + 1), tol);
  const b = simplifyPath([...pts.slice(far), pts[0]], tol);
  const out = [...a, ...b.slice(1, -1)];
  const res = out.length >= 3 ? out : pts;
  if (kept.size > 6) kept.clear();
  kept.set(bucket, res);
  return res;
}

/** An outline with no corners to move by hand: one filled between borders, or one of very many corners. */
export const fixedOutline = (t: { points: Vec2[]; seed?: Vec2 }) => !!t.seed || t.points.length > DENSE_OUTLINE;

const thinned = new WeakMap<Vec2[], Map<number, Vec2[]>>();

export function polylineLength(pts: Vec2[]): number {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return l;
}

/**
 * Split a polyline into dash segments. `offset`: how far along a longer line this piece of it starts,
 * so that the pieces of one line cut separately keep its rhythm of dashes.
 */
export function dashes(pts: Vec2[], dash: number, gap: number, closed = false, offset = 0): Vec2[][] {
  const path = closed && pts.length > 2 ? [...pts, pts[0]] : pts;
  const out: Vec2[][] = [];
  let cur: Vec2[] = [];
  const period = dash + gap;
  const phase = ((offset % period) + period) % period;
  let on = phase < dash;
  let remain = on ? dash - phase : period - phase;
  for (let i = 1; i < path.length; i++) {
    let [ax, ay] = path[i - 1];
    const [bx, by] = path[i];
    let segLen = Math.hypot(bx - ax, by - ay);
    if (on && cur.length === 0) cur.push([ax, ay]);
    while (segLen > 0) {
      if (segLen <= remain) {
        remain -= segLen;
        if (on) cur.push([bx, by]);
        segLen = 0;
      } else {
        const t = remain / segLen;
        const mx = ax + (bx - ax) * t;
        const my = ay + (by - ay) * t;
        if (on) {
          cur.push([mx, my]);
          out.push(cur);
          cur = [];
        } else cur = [[mx, my]];
        segLen -= remain;
        ax = mx;
        ay = my;
        on = !on;
        remain = on ? dash : gap;
      }
    }
  }
  if (on && cur.length > 1) out.push(cur);
  return out;
}

/** Points spaced evenly along a polyline (for dotted lines); `offset` as in `dashes`. */
export function dots(pts: Vec2[], spacing: number, closed = false, offset = 0): Vec2[] {
  const path = closed && pts.length > 2 ? [...pts, pts[0]] : pts;
  const out: Vec2[] = [];
  let carry = (spacing - (((offset % spacing) + spacing) % spacing)) % spacing;
  for (let i = 1; i < path.length; i++) {
    const [ax, ay] = path[i - 1];
    const [bx, by] = path[i];
    const l = Math.hypot(bx - ax, by - ay);
    let d = carry;
    while (d < l) {
      const t = d / l;
      out.push([ax + (bx - ax) * t, ay + (by - ay) * t]);
      d += spacing;
    }
    carry = d - l;
  }
  return out;
}

export function strokePolyline(g: Graphics, pts: Vec2[], closed = false) {
  if (pts.length < 2) return;
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  if (closed) g.closePath();
}


/** The part of the world in view (x unwrapped around the camera); `wrapW` is the map's width when it repeats east–west, else 0. */
export interface ViewRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  wrapW: number;
}

/**
 * The most dashes or dots a line is cut into as a whole. Their number grows with the zoom (they are
 * a few pixels long), so close up a long border would be millions of them: past this, only the
 * stretch of the line near the view is cut, and cut again when the view leaves it.
 */
export const MOST_MARKS = 20000;

/**
 * The stretch of the world a line is cut in when it is too long to cut whole: the view and two more
 * views on each side, so it is cut again only after the view has moved well away.
 */
export function windowAround(v: ViewRect): ViewRect {
  const w = v.x1 - v.x0;
  const h = v.y1 - v.y0;
  return { x0: v.x0 - 2 * w, x1: v.x1 + 2 * w, y0: v.y0 - 2 * h, y1: v.y1 + 2 * h, wrapW: v.wrapW };
}

/** `x` moved by whole turns of the map to lie nearest `c`. */
function nearX(x: number, c: number, wrapW: number): number {
  return wrapW ? x + Math.round((c - x) / wrapW) * wrapW : x;
}

/** Whether the view lies wholly in the window (on a repeating map, in any of its copies). */
export function viewInside(win: ViewRect, v: ViewRect): boolean {
  const cx = nearX((v.x0 + v.x1) / 2, (win.x0 + win.x1) / 2, win.wrapW);
  const hw = (v.x1 - v.x0) / 2;
  return cx - hw >= win.x0 && cx + hw <= win.x1 && v.y0 >= win.y0 && v.y1 <= win.y1;
}

/** The length of a polyline. */
export function lineLength(pts: Vec2[], closed = false): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  if (closed && pts.length > 2) len += Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]);
  return len;
}

/**
 * The stretches of a polyline that pass through the window, each with how far along the line it
 * starts (for `dashes` and `dots`). A stretch keeps its ends just outside the window.
 */
export function stretchesIn(pts: Vec2[], closed: boolean, win: ViewRect): { pts: Vec2[]; at: number }[] {
  const path = closed && pts.length > 2 ? [...pts, pts[0]] : pts;
  const cx = (win.x0 + win.x1) / 2;
  const out: { pts: Vec2[]; at: number }[] = [];
  let cur: { pts: Vec2[]; at: number } | null = null;
  let along = 0;
  for (let i = 1; i < path.length; i++) {
    const [ax, ay] = path[i - 1];
    const [bx, by] = path[i];
    const len = Math.hypot(bx - ax, by - ay);
    const sx = nearX(ax, cx, win.wrapW) - ax;
    const meets = Math.max(ax, bx) + sx >= win.x0 && Math.min(ax, bx) + sx <= win.x1 && Math.max(ay, by) >= win.y0 && Math.min(ay, by) <= win.y1;
    if (meets) {
      if (!cur) {
        cur = { pts: [path[i - 1]], at: along };
        out.push(cur);
      }
      cur.pts.push(path[i]);
    } else cur = null;
    along += len;
  }
  return out;
}

/**
 * A line cut into dashes (or dots) the way `cut` does it, whole while that makes few enough marks,
 * else only near the view. Returns the window it was cut in (null: cut whole).
 */
export function cutNearView<T>(pts: Vec2[], closed: boolean, period: number, view: ViewRect | null, cut: (pts: Vec2[], closed: boolean, offset: number) => T[]): { marks: T[]; window: ViewRect | null } {
  if (lineLength(pts, closed) / period <= MOST_MARKS) return { marks: cut(pts, closed, 0), window: null };
  // (no view known yet: nothing now, and a window no view lies in, so the line is cut at the next frame)
  if (!view) return { marks: [], window: { x0: 0, y0: 0, x1: 0, y1: 0, wrapW: 0 } };
  const window = windowAround(view);
  const marks: T[] = [];
  for (const s of stretchesIn(pts, closed, window)) for (const m of cut(s.pts, false, s.at)) marks.push(m);
  return { marks, window };
}
