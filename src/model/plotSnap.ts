import { nearestOnRoad, type RoadLine } from './buildingRules';
import type { Scale } from './buildings';

/*
 * A garden or a field set down by hand lies against what is beside it: side to side with another
 * plot, its corners on that one's corners, its front on the road's edge, a house's wall for its
 * own bound. It is turned as its neighbour is when it is nearly so already.
 */

/** Anything with a rectangular plan, in metres. */
export interface Plan {
  x: number;
  y: number;
  w: number;
  d: number;
  rot: number;
}

/** A plot turned within this of its neighbour's sides is turned to them, radians. */
const TURN = (32 * Math.PI) / 180;
const QUARTER = Math.PI / 2;

/** The least turn that brings `rot` to the sides of something turned `to`. */
const turnTo = (rot: number, to: number) => {
  const a = to - rot;
  return a - Math.round(a / QUARTER) * QUARTER;
};

/** Half the breadth of a plan along a way turned `rot`, and across it. */
function halves(p: Plan, rot: number): [number, number] {
  const c = Math.abs(Math.cos(p.rot - rot));
  const s = Math.abs(Math.sin(p.rot - rot));
  return [(p.w * c + p.d * s) / 2, (p.w * s + p.d * c) / 2];
}

/** Where a plan's middle is in the frame of another. */
const inFrame = (p: { x: number; y: number }, of: Plan): [number, number] => {
  const c = Math.cos(of.rot);
  const s = Math.sin(of.rot);
  const [x, y] = [p.x - of.x, p.y - of.y];
  return [x * c + y * s, y * c - x * s];
};
const outOf = ([u, v]: [number, number], of: Plan) => {
  const c = Math.cos(of.rot);
  const s = Math.sin(of.rot);
  return { x: of.x + u * c - v * s, y: of.y + u * s + v * c };
};

/** The nearest of some values to `v` within `reach`; `v` itself if none is. */
function drawnTo(v: number, to: number[], reach: number): number {
  let best = v;
  let d = reach;
  for (const t of to)
    if (Math.abs(t - v) < d) {
      d = Math.abs(t - v);
      best = t;
    }
  return best;
}

/** A plot drawn to what is within `reach` metres of its sides; as it is, where nothing is. */
export function snapPlot<T extends Plan>(plot: T, beside: Plan[], roads: RoadLine[], s: Scale, reach: number): T {
  type Try = { p: T; off: number; of: Plan | null };
  let best: Try | null = null;
  const offer = (p: T, of: Plan | null) => {
    const off = Math.hypot(p.x - plot.x, p.y - plot.y);
    if (!best || off < best.off) best = { p, off, of };
  };
  for (const o of beside) {
    const turn = turnTo(plot.rot, o.rot);
    if (Math.abs(turn) > TURN) continue;
    const p = { ...plot, rot: plot.rot + turn };
    const [hu, hv] = halves(p, o.rot);
    const [ou, ov] = [o.w / 2, o.d / 2];
    const [u, v] = inFrame(p, o);
    const flush = (at: number, half: number, other: number) => drawnTo(at, [other - half, half - other, 0, other + half, -other - half], reach);
    // (side by side: up against one of its sides, then along it to its corners)
    if (Math.abs(v) < hv + ov + reach) {
      const to = (u < 0 ? -1 : 1) * (ou + hu);
      if (Math.abs(to - u) < reach) offer({ ...p, ...outOf([to, flush(v, hv, ov)], o) }, o);
    }
    if (Math.abs(u) < hu + ou + reach) {
      const to = (v < 0 ? -1 : 1) * (ov + hv);
      if (Math.abs(to - v) < reach) offer({ ...p, ...outOf([flush(u, hu, ou), to], o) }, o);
    }
  }
  for (const r of roads) {
    const n = nearestOnRoad(r, s, plot.x, plot.y, Math.hypot(plot.w, plot.d) / 2 + r.halfM + reach);
    if (!n || n.d < 1e-6) continue;
    const way = Math.atan2(n.ty, n.tx);
    const turn = turnTo(plot.rot, way);
    if (Math.abs(turn) > TURN) continue;
    const p = { ...plot, rot: plot.rot + turn };
    const to = r.halfM + halves(p, way)[1];
    if (Math.abs(to - n.d) < reach) offer({ ...p, x: n.x + ((plot.x - n.x) * to) / n.d, y: n.y + ((plot.y - n.y) * to) / n.d }, null);
  }
  const got = best as Try | null;
  if (!got) return plot;
  // (a second neighbour holds it the other way: a plot set into a corner fills the corner)
  const p = got.p;
  for (const o of beside) {
    if (o === got.of || Math.abs(turnTo(p.rot, o.rot)) > 0.03) continue;
    const axis = got.of ?? p;
    const [hu, hv] = halves(p, axis.rot);
    const [ou, ov] = halves(o, axis.rot);
    const [u, v] = inFrame(p, { ...axis, x: o.x, y: o.y });
    const held = got.of ? inFrame(p, axis) : null;
    const uHeld = !!held && Math.abs(Math.abs(held[0]) - (got.of!.w / 2 + hu)) < 1e-6;
    const along = uHeld || !got.of ? (got.of ? 1 : 0) : 0;
    const [at, half, other, across] = along ? [v, hv, ov, Math.abs(u) - hu - ou] : [u, hu, ou, Math.abs(v) - hv - ov];
    if (across > reach) continue;
    const to = (at < 0 ? -1 : 1) * (half + other);
    if (Math.abs(to - at) < reach) return { ...p, ...outOf(along ? [u, to] : [to, v], { ...axis, x: o.x, y: o.y }) };
  }
  return p;
}
