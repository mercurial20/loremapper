import { catmullRom, simplifyPath } from '../core/math';
import type { Vec2 } from './types';

/*
 * The line a feature's points stand for. A path, a crest or an outline drawn by hand is kept as
 * a few points; what is drawn, measured, picked and carved is the smooth curve through them, or,
 * for a road laid straight, the straight lines from point to point (see pathLine).
 * (How that curve is then dashed, dotted and stroked is the picture's: render/vectorGeometry.)
 */

/** Sample a spline adaptively so segments are ~`pxStep` screen pixels long. */
export function sampleSpline(points: Vec2[], zoom: number, closed = false, pxStep = 5): Vec2[] {
  if (points.length < 2) return points.slice();
  let len = 0;
  for (let i = 1; i < points.length; i++) len += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  const segs = closed ? points.length : points.length - 1;
  const perSeg = Math.max(2, Math.min(48, Math.ceil((len * zoom) / pxStep / Math.max(1, segs))));
  return catmullRom(points, perSeg, closed);
}

/** Straight lines from point to point, each cut into pieces of about `pxStep` screen pixels (as many as sampleSpline gives a curve), so what walks along a line walks along it alike. */
export function sampleStraight(points: Vec2[], zoom: number, pxStep = 5): Vec2[] {
  if (points.length < 2) return points.slice();
  let len = 0;
  for (let i = 1; i < points.length; i++) len += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  const perSeg = Math.max(2, Math.min(48, Math.ceil((len * zoom) / pxStep / (points.length - 1))));
  const out: Vec2[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    for (let k = 1; k <= perSeg; k++) out.push([ax + ((bx - ax) * k) / perSeg, ay + ((by - ay) * k) / perSeg]);
  }
  return out;
}

/** The line of a path, to draw, measure, pick or build by: the smooth curve through its points, or for a road laid straight (`corners`) the straight lines between them. */
export function pathLine(p: { points: Vec2[]; corners?: boolean }, zoom: number, pxStep = 5): Vec2[] {
  return p.corners ? sampleStraight(p.points, zoom, pxStep) : sampleSpline(p.points, zoom, false, pxStep);
}

/** The rectangle a line's points lie in and how far its curve may swing past them (a part of the longest step between two): kept by the points, which are others once the line is changed. */
const reaches = new WeakMap<Vec2[], { x0: number; y0: number; x1: number; y1: number; swing: number }>();
function reachOf(points: Vec2[]) {
  let r = reaches.get(points);
  if (!r) {
    r = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, swing: 0 };
    for (let i = 0; i < points.length; i++) {
      const [x, y] = points[i];
      r.x0 = Math.min(r.x0, x);
      r.x1 = Math.max(r.x1, x);
      r.y0 = Math.min(r.y0, y);
      r.y1 = Math.max(r.y1, y);
      if (i) r.swing = Math.max(r.swing, 0.25 * Math.hypot(x - points[i - 1][0], y - points[i - 1][1]));
    }
    reaches.set(points, r);
  }
  return r;
}

/**
 * Whether the curve through these points may pass within `within` of a place: told by the
 * rectangle of the points, before the curve is laid out. Of the thousands of lines of a map a few
 * are near a place, and what asks at every move of the pointer passes the rest over by this.
 */
export function curveNear(points: Vec2[], x: number, y: number, within: number): boolean {
  const r = reachOf(points);
  const off = within + r.swing;
  return x >= r.x0 - off && x <= r.x1 + off && y >= r.y0 - off && y <= r.y1 + off;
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
