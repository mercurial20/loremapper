import { isFence, isFenceRun, outline, toPlan, toWorld, type Building, type Scale } from './buildings';
import { planOf, type Plot } from './plots';
import { wallEnds, type WallAnchor } from './walls';

/*
 * A fence laid by hand: lengths of it from corner to corner, as a wall is laid (see walls.ts).
 * What it takes hold of is its own: the end of another fence, so that a ring is closed, or the
 * post of a gate; and, if
 * that is asked, the corner of a house or a yard, or the nearest point of a house's wall, of a
 * yard's side or of another fence.
 */

/** How near the pointer must be to what a fence takes hold of: so many pixels on the screen, no less and no more than so many metres. */
const REACH_PX = 12;
const REACH_M = [0.5, 6];
export const fenceReach = (mPerPx: number): number => Math.min(REACH_M[1], Math.max(REACH_M[0], REACH_PX * mPerPx));
/** A side is taken hold of from nearer than a corner is, so that the corner at its end can be. */
const SIDE_SHARE = 0.6;

type Pt = [number, number];
const open = (x: number, y: number): WallAnchor => ({ x, y, joint: null, end: null });

/** Where a fence would begin or turn at a point: at a fence's end within `reach` metres; else, with `snap`, at the nearest corner, or failing that the nearest side, of what is there; else at the point itself. */
export function fenceAnchor(x: number, y: number, buildings: Iterable<Building>, plots: Iterable<Plot>, s: Scale, reach: number, snap: boolean): WallAnchor {
  const far = (p: Pt) => Math.hypot((p[0] - x) * s.mx, (p[1] - y) * s.my);
  let end: { at: Pt; b: Building } | null = null;
  let corner: Pt | null = null;
  let side: Pt | null = null;
  const bySide = (p: Pt) => {
    if (far(p) <= reach * SIDE_SHARE && (!side || far(p) < far(side))) side = p;
  };
  const about = (b: Building) => {
    const r = Math.hypot(b.w, b.d) / 2 + reach;
    if (Math.abs(b.x - x) * s.mx > r || Math.abs(b.y - y) * s.my > r) return;
    const ring = outline(b).map(([u, v]) => toWorld(b, s, u, v));
    ring.forEach((p, i) => {
      if (b.figure !== 'round' && far(p) <= reach && (!corner || far(p) < far(corner))) corner = p;
      bySide(nearestOn(p, ring[(i + 1) % ring.length], x, y, s));
    });
  };
  for (const b of buildings) {
    if (!isFence(b)) {
      if (snap) about(b);
      continue;
    }
    for (const at of wallEnds(b, s)) if (far(at) <= reach && (!end || far(at) < far(end.at))) end = { at, b };
    if (snap && isFenceRun(b)) bySide(toWorld(b, s, Math.min(b.w / 2, Math.max(-b.w / 2, toPlan(b, s, x, y)[0])), 0));
  }
  if (end) return { ...open(...end.at), end: end.b };
  if (snap) for (const p of plots) about(planOf(p));
  return open(...(corner ?? side ?? ([x, y] as Pt)));
}

/** The point of a line from one point to another that is nearest a third. */
function nearestOn(a: Pt, b: Pt, x: number, y: number, s: Scale): Pt {
  const dx = (b[0] - a[0]) * s.mx;
  const dy = (b[1] - a[1]) * s.my;
  const len = dx * dx + dy * dy;
  const t = len < 1e-9 ? 0 : Math.min(1, Math.max(0, ((x - a[0]) * s.mx * dx + (y - a[1]) * s.my * dy) / len));
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
