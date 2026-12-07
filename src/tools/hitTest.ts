import { pathLayerOf, pathShown } from '../model/layers';
import { roadLook } from '../model/roads';
import type { Geo } from '../core/geo';
import { distToSegment, pointInPolygon } from '../core/math';
import { objectHandles, toLocal } from '../assets/objectGeometry';
import type { MapDocument, SelectionRef, Vec2 } from '../model/types';
import type { ResolvedPeak } from '../terrain/peaks';
import { outlineCurve, sampleSpline } from '../model/curves';
import { objectSize } from '../assets/objectGeometry';

/** Shift x so it is the copy of `x` nearest to `ref` (longitude wrap). */
export function nearX(geo: Geo, ref: number, x: number): number {
  return ref + geo.deltaX(ref, x);
}

export interface HitContext {
  geo: Geo;
  zoom: number;
  doc: MapDocument;
  peaks: ResolvedPeak[];
  labelBounds: (id: string) => { w: number; h: number } | null;
  peakMin: number;
  layersVisible: { objects: boolean; territories: boolean; labels: boolean; peaks: boolean };
  /**
   * How far the nearest river's bank is from a place, cells (below nothing: on its water), as
   * the map draws its rivers. Without it a river is hit within half its greatest breadth of its
   * line all along, which upstream, where it is narrow, is the land beside it.
   */
  riverBank?: (x: number, y: number) => number;
}

export function hitObject(ctx: HitContext, x: number, y: number): string | null {
  if (!ctx.layersVisible.objects) return null;
  const layers = new Map(ctx.doc.objectLayers.map((l, i) => [l.id, { l, i }]));
  const objs = Object.values(ctx.doc.objects)
    // objects on hidden or locked layers can't be picked
    .filter((o) => !o.hidden && layers.get(o.layerId)?.l.visible !== false && !layers.get(o.layerId)?.l.locked)
    .sort((a, b) => (layers.get(b.layerId)?.i ?? 0) - (layers.get(a.layerId)?.i ?? 0) || b.z - a.z);
  for (const o of objs) {
    const px = nearX(ctx.geo, o.x, x);
    const [lx, ly] = toLocal(o, px, y);
    const { w, h } = objectSize(o);
    const pad = 3 / ctx.zoom;
    if (Math.abs(lx) <= w / 2 + pad && Math.abs(ly) <= h / 2 + pad) return o.id;
  }
  return null;
}

export function hitLabel(ctx: HitContext, x: number, y: number): string | null {
  if (!ctx.layersVisible.labels) return null;
  for (const l of Object.values(ctx.doc.labels)) {
    if (l.hidden) continue;
    const b = ctx.labelBounds(l.id);
    if (!b) continue;
    const px = nearX(ctx.geo, l.x, x);
    const a = (-l.rotation * Math.PI) / 180;
    const dx = px - l.x;
    const dy = y - l.y;
    const lx = dx * Math.cos(a) - dy * Math.sin(a);
    const ly = dx * Math.sin(a) + dy * Math.cos(a);
    if (Math.abs(lx) <= b.w / 2 + 3 / ctx.zoom && Math.abs(ly) <= b.h / 2) return l.id;
  }
  return null;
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

export function hitPath(ctx: HitContext, x: number, y: number): string | null {
  let best: string | null = null;
  let bestD = Infinity;
  for (const p of Object.values(ctx.doc.paths)) {
    // (a line on a hidden or locked layer can't be picked: the rivers' layer, the roads', the territories' for a border)
    if (p.points.length < 2 || !pathShown(ctx.doc, p) || ctx.doc.systemLayers[pathLayerOf(p.kind)].locked) continue;
    const px = nearX(ctx.geo, p.points[0][0], x);
    // (a road is as wide as it is drawn: its line, no thicker than its class allows, or itself close up)
    let w = p.width;
    if (p.kind === 'road') {
      const look = roadLook(p, ctx.zoom, ctx.geo.kmPerCellY);
      w = look.surface > 0.5 ? look.real : look.line;
    }
    const tol = Math.max(w / 2, 6 / ctx.zoom);
    // (asked at every move of the pointer, of every line of the map: one the pointer is nowhere
    // near is passed over before its curve is laid out, and of thousands of roads a few are near)
    const r = reachOf(p.points);
    const off = tol + r.swing;
    if (px < r.x0 - off || px > r.x1 + off || y < r.y0 - off || y > r.y1 + off) continue;
    const pts = sampleSpline(p.points, ctx.zoom, false, 8);
    // (a river is hit on its water as it is drawn there, and a few pixels beside it: it narrows
    // upstream, and a click on the land by a narrow reach is a click on the land)
    if (p.kind === 'river' && ctx.riverBank && ctx.riverBank(px, y) > 6 / ctx.zoom) continue;
    for (let i = 1; i < pts.length; i++) {
      const d = distToSegment(px, y, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
      if (d < tol && d < bestD) {
        bestD = d;
        best = p.id;
      }
    }
  }
  return best;
}

export function hitTerritory(ctx: HitContext, x: number, y: number): string | null {
  if (!ctx.layersVisible.territories) return null;
  const ts = Object.values(ctx.doc.territories).filter((t) => !t.hidden && t.points.length >= 3);
  // smallest containing territory wins (enclaves)
  let best: string | null = null;
  let bestArea = Infinity;
  for (const t of ts) {
    const px = nearX(ctx.geo, t.points[0][0], x);
    const poly = outlineCurve(t, ctx.zoom, 10);
    if (!pointInPolygon(px, y, poly)) continue;
    let area = 0;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) area += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
    area = Math.abs(area);
    if (area < bestArea) {
      bestArea = area;
      best = t.id;
    }
  }
  return best;
}

export function hitPeak(ctx: HitContext, x: number, y: number, radiusPx = 12): ResolvedPeak | null {
  if (!ctx.layersVisible.peaks) return null;
  let best: ResolvedPeak | null = null;
  let bestD = radiusPx / ctx.zoom;
  for (const p of ctx.peaks) {
    if (!p.designated && p.elevation < ctx.peakMin) continue;
    const d = Math.hypot(ctx.geo.deltaX(p.x, x), p.y - 4 / ctx.zoom - y);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

/** Topmost selectable item at a point. */
export function hitAny(ctx: HitContext, x: number, y: number): SelectionRef | null {
  const peak = hitPeak(ctx, x, y, 9);
  if (peak) return { kind: 'peak', id: peak.id };
  const label = hitLabel(ctx, x, y);
  if (label) return { kind: 'label', id: label };
  const obj = hitObject(ctx, x, y);
  if (obj) return { kind: 'object', id: obj };
  const path = hitPath(ctx, x, y);
  if (path) return { kind: 'path', id: path };
  const terr = hitTerritory(ctx, x, y);
  if (terr) return { kind: 'territory', id: terr };
  return null;
}

/** Index of the control point near (x, y), if any. */
export function hitVertex(geo: Geo, points: Vec2[], x: number, y: number, zoom: number, tolPx = 8): number {
  if (!points.length) return -1;
  const px = nearX(geo, points[0][0], x);
  let best = -1;
  let bestD = tolPx / zoom;
  points.forEach(([vx, vy], i) => {
    const d = Math.hypot(vx - px, vy - y);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

/** The stretch of a polyline (closed = polygon) nearest to (x, y): the index a new control point there would take, and how far the stretch is. */
function nearestStretch(points: Vec2[], x: number, y: number, closed: boolean): { index: number; distance: number } {
  let best = points.length;
  let bestD = Infinity;
  const n = points.length;
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    const d = distToSegment(x, y, a[0], a[1], b[0], b[1]);
    if (d < bestD) {
      bestD = d;
      best = i + 1;
    }
  }
  return { index: best, distance: bestD };
}

/** Insertion index for a new control point near (x, y) on a polyline (closed = polygon). */
export function insertionIndex(points: Vec2[], x: number, y: number, closed: boolean): number {
  return nearestStretch(points, x, y, closed).index;
}

/** How far (x, y) lies from a polyline through its control points (closed = polygon), cells. */
export function lineDistance(points: Vec2[], x: number, y: number, closed: boolean): number {
  return nearestStretch(points, x, y, closed).distance;
}

export function objectHandleHit(ctx: HitContext, id: string, x: number, y: number, rotate: Vec2): 'rotate' | number | null {
  const o = ctx.doc.objects[id];
  if (!o) return null;
  const px = nearX(ctx.geo, o.x, x);
  const tol = 8 / ctx.zoom;
  if (Math.hypot(px - rotate[0], y - rotate[1]) < tol) return 'rotate';
  const c = objectHandles(o, 2 / ctx.zoom);
  // (the corners first: where a small symbol's handles crowd, a corner wins)
  for (let i = 0; i < 8; i++) if (Math.hypot(px - c[i][0], y - c[i][1]) < tol) return i;
  return null;
}
