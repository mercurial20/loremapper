import { catmullRom, simplifyPath } from '../core/math';
import type { Vec2 } from './types';

/*
 * The line a feature's points stand for. A path, a crest or an outline drawn by hand is kept as
 * a few points; what is drawn, measured, picked and carved is the smooth curve through them.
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
