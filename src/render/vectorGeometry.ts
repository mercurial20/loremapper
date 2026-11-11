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

/** Split a polyline into dash segments. */
export function dashes(pts: Vec2[], dash: number, gap: number, closed = false): Vec2[][] {
  const path = closed && pts.length > 2 ? [...pts, pts[0]] : pts;
  const out: Vec2[][] = [];
  let cur: Vec2[] = [];
  let on = true;
  let remain = dash;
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

/** Points spaced evenly along a polyline (for dotted lines). */
export function dots(pts: Vec2[], spacing: number, closed = false): Vec2[] {
  const path = closed && pts.length > 2 ? [...pts, pts[0]] : pts;
  const out: Vec2[] = [];
  let carry = 0;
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

