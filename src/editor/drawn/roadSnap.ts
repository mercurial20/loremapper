import { corners, isGatehouse, type Building } from '../../model/buildings';
import { wayOf } from '../../model/drawn/lines';
import { FLAT } from '../../model/drawn/places';
import type { Pt } from '../../model/drawn/types';
import { useDrawn } from '../../store/drawn';
import { buildingsNear } from './build';

/*
 * What a road is drawn to while it is laid: a gate, through which it is to go straight, the end
 * of another road, which it goes on, or another road's side, which it parts from.
 */

export interface RoadCatch {
  at: Pt;
  gate?: Building;
  /** The road it is on. */
  road?: string;
}

/** How near the pointer must be: css pixels, and metres for a gate, which is a thing one aims at. */
const REACH_PX = 14;
const GATE_M = 9;
/** A road runs straight so far before a gate, metres. */
const STRAIGHT_M = 16;

/** What a road's point at (x, y) is drawn to; null: nothing is near. `but`: the road itself. */
export function catchRoad(x: number, y: number, but?: string): RoadCatch | null {
  const { doc, mpp } = useDrawn.getState();
  if (!doc) return null;
  const reach = REACH_PX * mpp;
  let gate: { b: Building; d: number } | null = null;
  for (const b of buildingsNear(x, y, Math.max(reach, GATE_M) + 12, doc)) {
    if (!isGatehouse(b)) continue;
    const d = Math.hypot(b.x - x, b.y - y);
    if (d < Math.max(reach, GATE_M) && (!gate || d < gate.d)) gate = { b, d };
  }
  if (gate) return { at: [gate.b.x, gate.b.y], gate: gate.b };
  let end: { at: Pt; d: number; road: string } | null = null;
  let side: { at: Pt; d: number; road: string } | null = null;
  const win = { x0: x - reach, y0: y - reach, x1: x + reach, y1: y + reach };
  for (const l of Object.values(doc.lines)) {
    if (l.kind !== 'road' || l.id === but) continue;
    for (const p of [l.pts[0], l.pts[l.pts.length - 1]]) {
      const d = Math.hypot(p[0] - x, p[1] - y);
      if (d < reach && (!end || d < end.d)) end = { at: p, d, road: l.id };
    }
    for (const r of wayOf(l, win, Math.max(0.5, mpp * 3)) ?? [])
      for (let i = 1; i < r.pts.length; i++) {
        const [ax, ay] = r.pts[i - 1];
        const [ex, ey] = [r.pts[i][0] - ax, r.pts[i][1] - ay];
        const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1)));
        const at: Pt = [ax + ex * t, ay + ey * t];
        const d = Math.hypot(at[0] - x, at[1] - y);
        if (d < reach && (!side || d < side.d)) side = { at, d, road: l.id };
      }
  }
  return end ?? side;
}

/** A road's points with its ends brought to what they are near: at a gate it comes up square to the wall and ends under the arch. */
export function caughtEnds(pts: Pt[]): Pt[] {
  const one = (list: Pt[]): Pt[] => {
    const [first, ...rest] = list;
    const c = catchRoad(...first);
    if (!c) return list;
    if (!c.gate) return [c.at, ...rest];
    const g = c.gate;
    const [a, , , d] = corners(g, FLAT);
    // (through the gate is across its ridge)
    const l = Math.hypot(d[0] - a[0], d[1] - a[1]) || 1;
    const n: Pt = [(d[0] - a[0]) / l, (d[1] - a[1]) / l];
    const far = rest.find((p) => Math.hypot(p[0] - g.x, p[1] - g.y) > l) ?? rest[rest.length - 1] ?? first;
    const way = (far[0] - g.x) * n[0] + (far[1] - g.y) * n[1] < 0 ? -1 : 1;
    // (straight from under the arch to some way before the wall, and only then towards where it goes)
    const ahead = (d: number): Pt => [g.x + n[0] * way * d, g.y + n[1] * way * d];
    const before = l / 2 + STRAIGHT_M;
    // (what was drawn between the gate and that point is the hand feeling for the gate)
    const on = rest.findIndex((p) => ((p[0] - g.x) * n[0] + (p[1] - g.y) * n[1]) * way > before + 4);
    return [c.at, ahead(l / 2 + 2), ahead(before), ...(on < 0 ? rest.slice(-1) : rest.slice(on))];
  };
  if (pts.length < 2) return pts;
  return one(one(pts).reverse()).reverse();
}
