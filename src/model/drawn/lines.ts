import { swingAt } from './fields';
import { boxOf, meets, type Box, type DrawnLine, type Pt } from './types';

/*
 * The way of a drawn line: a smooth curve through its points, told as finely as the picture
 * needs and only where the picture is. A river drawn across a continent has a bend for every
 * metre one comes to look at, and costs no more than the stretch in view.
 */

/** A stretch of a line in view: its points, and each one's share of the whole way. */
export interface Run {
  pts: Pt[];
  t: number[];
}

const boxes = new WeakMap<DrawnLine, Box>();
export function lineBox(l: DrawnLine): Box {
  let b = boxes.get(l);
  // (a curve swings past its points, farther the less evenly they lie; and winds by a part of its breadth)
  if (!b) {
    const all = [...l.pts];
    for (let i = 0, n = l.pts.length < 2 ? 0 : spansOf(l); i < n; i++) all.push(...reins(l, i));
    boxes.set(l, (b = boxOf(all, l.width * (1 + WIND_WIDTHS * 0.8 * l.wind))));
  }
  return b;
}

type Pointed = Pick<DrawnLine, 'pts' | 'closed' | 'sharp'>;

/**
 * The four points a span of the curve is led by: the one before it, its two ends, the one after.
 * The two beyond it are taken as no nearer and no farther than the span is long, so through each
 * point the line goes by the middle of the bend there, however unevenly the points lie: a short
 * span beside a long one was thrown into a loop by it. A sharp line goes straight from point to point.
 */
function around({ pts: p, closed, sharp }: Pointed, i: number): [Pt, Pt, Pt, Pt] {
  const n = p.length;
  const b = p[i];
  const c = p[(i + 1) % n];
  if (sharp) return [[2 * b[0] - c[0], 2 * b[1] - c[1]], b, c, [2 * c[0] - b[0], 2 * c[1] - b[1]]];
  const long = Math.hypot(c[0] - b[0], c[1] - b[1]);
  const held = (at: Pt, q: Pt | undefined, other: Pt): Pt => {
    const l = q ? Math.hypot(q[0] - at[0], q[1] - at[1]) : 0;
    return q && l > 0 ? [at[0] + ((q[0] - at[0]) * long) / l, at[1] + ((q[1] - at[1]) * long) / l] : [2 * at[0] - other[0], 2 * at[1] - other[1]];
  };
  return [held(b, p[i - 1] ?? (closed ? p[n - 1] : undefined), c), b, c, held(c, p[i + 2] ?? (closed ? p[(i + 2) % n] : undefined), b)];
}

/** The two points that with a span's ends hold all of the curve between them (as a Bézier curve's do). */
function reins(l: Pointed, i: number): [Pt, Pt] {
  const [a, b, c, d] = around(l, i);
  return [[b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6], [c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6]];
}

/** How sharply a span bends at the most: a piece of it, a share `q` of the span long, leaves the straight way between its ends by no more than `q * q` of this. */
function bendOf(l: Pointed, i: number): number {
  const [a, b, c, d] = around(l, i);
  const at = (t: number) => {
    const f = (n: 0 | 1) => 2 * a[n] - 5 * b[n] + 4 * c[n] - d[n] + 3 * t * (3 * b[n] - a[n] - 3 * c[n] + d[n]);
    return Math.hypot(f(0), f(1));
  };
  return Math.max(at(0), at(1)) / 8;
}

/** A point of the curve between points `i` and `i + 1` (Catmull–Rom). */
function curve(l: Pointed, i: number, t: number): Pt {
  const [a, b, c, d] = around(l, i);
  const t2 = t * t;
  const t3 = t2 * t;
  const f = (n: 0 | 1) => 0.5 * (2 * b[n] + (c[n] - a[n]) * t + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t2 + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t3);
  return [f(0), f(1)];
}

/** A line winds by a noise so many of its widths long, so a brook wriggles and a great river sweeps. */
const WIND_WIDTHS = 9;
/** How far a point of a line's way lies aside for its winding. Its ends stay where they were set: a road comes to its gate, a river to its spring. `gap`: how finely the line is told. */
export function windOf(l: DrawnLine, p: Pt, t: number, gap: number): Pt {
  const [dx, dy] = swingAt(p[0] - (l.east ?? 0), p[1], l.width * WIND_WIDTHS, gap);
  let k = l.wind;
  if (!l.closed) {
    const along = alongOf(l);
    const s = along(t);
    const near = Math.min(1, Math.min(s, along(1) - s) / (l.width * WIND_WIDTHS));
    k *= near * near * (3 - 2 * near);
  }
  return [dx * k, dy * k];
}

/** The way of one span between two of a line's points, from one share of it to another, with its winding: points about `gap` apart, each with its share of the whole way. */
export function spanWay(l: DrawnLine, i: number, from: number, to: number, gap: number): Run {
  const a = curve(l, i, from);
  const b = curve(l, i, to);
  const m = curve(l, i, (from + to) / 2);
  const n = Math.max(2, Math.ceil((Math.hypot(m[0] - a[0], m[1] - a[1]) + Math.hypot(b[0] - m[0], b[1] - m[1])) / gap));
  const run: Run = { pts: [], t: [] };
  for (let k = 0; k <= n; k++) {
    const u = from + ((to - from) * k) / n;
    const p = curve(l, i, u);
    const t = (i + u) / spansOf(l);
    const [dx, dy] = l.wind > 0 ? windOf(l, p, t, gap) : [0, 0];
    run.pts.push([p[0] + dx, p[1] + dy]);
    run.t.push(t);
  }
  return run;
}

/** How many spans a line has between its points. */
export const spansOf = (l: DrawnLine) => (l.closed ? l.pts.length : l.pts.length - 1);

/**
 * The stretches of a line that come into a window, its points about `gap` metres apart. Null: none.
 * `whole`: out of the window it is told coarsely instead of left out, so a ring stays one.
 * `off`: how far the told way may leave the true one between two points, metres.
 */
export function wayOf(l: DrawnLine, win: Box, gap: number, whole = false, off = gap): Run[] | null {
  const n = l.pts.length;
  const spans = spansOf(l);
  if (n < 2 || !meets(lineBox(l), win)) return null;
  const pad = l.width * 2 + gap * 4;
  const w: Box = { x0: win.x0 - pad, y0: win.y0 - pad, x1: win.x1 + pad, y1: win.y1 + pad };
  const runs: Run[] = [];
  let run: Run | null = null;
  const put = (p: Pt, t: number) => {
    if (l.wind > 0) {
      const [dx, dy] = windOf(l, p, t, gap);
      p = [p[0] + dx, p[1] + dy];
    }
    if (!run) runs.push((run = { pts: [], t: [] }));
    run.pts.push(p);
    run.t.push(t);
  };
  const sway = l.width * WIND_WIDTHS * l.wind * 0.8;
  let bend = 0;
  const piece = (i: number, t0: number, t1: number, a: Pt, b: Pt, deep: number) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const aside = bend * (t1 - t0) ** 2;
    const over = aside + sway;
    if (Math.max(a[0], b[0]) + over < w.x0 || Math.min(a[0], b[0]) - over > w.x1 || Math.max(a[1], b[1]) + over < w.y0 || Math.min(a[1], b[1]) - over > w.y1) {
      if (whole) put(b, (i + t1) / spans);
      else run = null;
      return;
    }
    if ((len <= gap && aside <= off) || deep > 22) {
      if (!run) put(a, (i + t0) / spans);
      put(b, (i + t1) / spans);
      return;
    }
    const tm = (t0 + t1) / 2;
    const m = curve(l, i, tm);
    piece(i, t0, tm, a, m, deep + 1);
    piece(i, tm, t1, m, b, deep + 1);
  };
  for (let i = 0; i < spans; i++) {
    bend = bendOf(l, i);
    piece(i, 0, 1, l.pts[i], l.pts[(i + 1) % n], 0);
  }
  return runs.length ? runs : null;
}

/**
 * The same, for a picture whose points lie `step` metres apart: told no more closely than it
 * bends. The windings of a broad line are broad, so near a great river its way is as true to the
 * picture with a point every few metres as with one every few centimetres, of which there would
 * be a hundred thousand.
 */
export function broadWay(l: DrawnLine, win: Box, step: number, whole = false): Run[] | null {
  return wayOf(l, win, bendGap(l, step), whole, step);
}
/** How far apart the points of a line may lie to leave its windings by far less than `step`. */
export const bendGap = (l: DrawnLine, step: number) => (step < l.width / 2 ? Math.sqrt((step * l.width) / 2) : step);

/**
 * A line laid beside a run, `aside` from it (below nought: on its other side). On the inner side of
 * a bend tighter than that the points would go back over themselves: those are left out, and the
 * line cuts the corner as a cart does.
 */
export function beside(r: Run, aside: (i: number) => number): Pt[] {
  const n = r.pts.length;
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = r.pts[Math.max(0, i - 1)];
    const b = r.pts[Math.min(n - 1, i + 1)];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const h = aside(i);
    const p: Pt = [r.pts[i][0] - ((b[1] - a[1]) / l) * h, r.pts[i][1] + ((b[0] - a[0]) / l) * h];
    const last = out[out.length - 1];
    if (last && (p[0] - last[0]) * (b[0] - a[0]) + (p[1] - last[1]) * (b[1] - a[1]) <= 0) continue;
    out.push(p);
  }
  return out;
}

/** Samples to a span in the measure of a line's way. */
const MARKS = 16;
const measures = new WeakMap<DrawnLine, Float64Array>();
/**
 * How far along its way a line has come at a share of it, metres, its winding left out: told by
 * the line alone, so what is set along it (a road's dashes) falls alike in every picture of it.
 */
export function alongOf(l: DrawnLine): (t: number) => number {
  const spans = spansOf(l);
  let m = measures.get(l);
  if (!m) {
    m = new Float64Array(spans * MARKS + 1);
    let last = l.pts[0];
    for (let i = 0, k = 1; i < spans; i++)
      for (let q = 1; q <= MARKS; q++, k++) {
        const p = curve(l, i, q / MARKS);
        m[k] = m[k - 1] + Math.hypot(p[0] - last[0], p[1] - last[1]);
        last = p;
      }
    measures.set(l, m);
  }
  const at = m;
  return (t) => {
    const v = Math.max(0, Math.min(1, t)) * (at.length - 1);
    const i = Math.min(at.length - 2, Math.floor(v));
    return at[i] + (at[i + 1] - at[i]) * (v - i);
  };
}

/** A line's point at a share of its way, its winding told `gap` finely. */
export function pointOn(l: DrawnLine, t: number, gap: number): Pt {
  const u = Math.max(0, Math.min(1, t)) * spansOf(l);
  const i = Math.min(spansOf(l) - 1, Math.floor(u));
  const p = curve(l, i, u - i);
  const [dx, dy] = l.wind > 0 ? windOf(l, p, t, gap) : [0, 0];
  return [p[0] + dx, p[1] + dy];
}

/** A line's point near another point. */
export interface OnLine {
  /** How far it is. */
  d: number;
  /** Between which of the line's points it lies. */
  i: number;
  /** Its share of the whole way. */
  t: number;
  at: Pt;
  /** Which way the line goes there. */
  dir: Pt;
}

/** The nearest point of a line to a point. */
export function nearestOn(l: DrawnLine, x: number, y: number, gap: number, within: number): OnLine | null {
  const runs = broadWay(l, { x0: x - within, y0: y - within, x1: x + within, y1: y + within }, gap);
  let best: OnLine | null = null;
  for (const run of runs ?? [])
    for (let k = 0; k < run.pts.length - 1; k++) {
      const [ax, ay] = run.pts[k];
      const [bx, by] = run.pts[k + 1];
      const ex = bx - ax;
      const ey = by - ay;
      const ll = ex * ex + ey * ey || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / ll));
      const d = Math.hypot(x - ax - ex * t, y - ay - ey * t);
      if (d <= within && (!best || d < best.d)) best = { d, i: Math.min(spansOf(l) - 1, Math.floor(run.t[k] * spansOf(l) + 1e-9)), t: run.t[k] + (run.t[k + 1] - run.t[k]) * t, at: [ax + ex * t, ay + ey * t], dir: [ex / Math.sqrt(ll), ey / Math.sqrt(ll)] };
    }
  return best;
}
