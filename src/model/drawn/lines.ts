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
  // (a curve swings past its points by a part of their distance, and winds by a part of its breadth)
  if (!b) {
    const raw = boxOf(l.pts);
    const over = Math.max(raw.x1 - raw.x0, raw.y1 - raw.y0) * 0.12;
    boxes.set(l, (b = boxOf(l.pts, over + l.width * (1 + 4 * l.wind))));
  }
  return b;
}

/** A point of the curve between points `i` and `i + 1` (Catmull–Rom). */
function curve(p: Pt[], i: number, t: number, closed = false): Pt {
  const n = p.length;
  const b = p[i];
  const c = p[(i + 1) % n];
  const a = p[i - 1] ?? (closed ? p[n - 1] : [2 * b[0] - c[0], 2 * b[1] - c[1]]);
  const d = p[i + 2] ?? (closed ? p[(i + 2) % n] : [2 * c[0] - b[0], 2 * c[1] - b[1]]);
  const t2 = t * t;
  const t3 = t2 * t;
  const f = (n: 0 | 1) => 0.5 * (2 * b[n] + (c[n] - a[n]) * t + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t2 + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t3);
  return [f(0), f(1)];
}

/** How many spans a line has between its points. */
const spansOf = (l: DrawnLine) => (l.closed ? l.pts.length : l.pts.length - 1);

/**
 * The stretches of a line that come into a window, its points about `gap` metres apart. Null: none.
 * `whole`: out of the window it is told coarsely instead of left out, so a ring stays one.
 */
export function wayOf(l: DrawnLine, win: Box, gap: number, whole = false): Run[] | null {
  const n = l.pts.length;
  const spans = spansOf(l);
  if (n < 2 || !meets(lineBox(l), win)) return null;
  const pad = l.width * 2 + gap * 4;
  const w: Box = { x0: win.x0 - pad, y0: win.y0 - pad, x1: win.x1 + pad, y1: win.y1 + pad };
  const runs: Run[] = [];
  let run: Run | null = null;
  // (it winds by a noise some widths long, so a brook wriggles and a great river sweeps)
  const r = l.width * 5;
  const put = (p: Pt, t: number) => {
    if (l.wind > 0) {
      const [dx, dy] = swingAt(p[0], p[1], r, gap);
      p = [p[0] + dx * l.wind, p[1] + dy * l.wind];
    }
    if (!run) runs.push((run = { pts: [], t: [] }));
    run.pts.push(p);
    run.t.push(t);
  };
  const sway = r * l.wind * 1.2;
  const piece = (i: number, t0: number, t1: number, a: Pt, b: Pt, deep: number) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const over = len * 0.5 + sway;
    if (Math.max(a[0], b[0]) + over < w.x0 || Math.min(a[0], b[0]) - over > w.x1 || Math.max(a[1], b[1]) + over < w.y0 || Math.min(a[1], b[1]) - over > w.y1) {
      if (whole) put(b, (i + t1) / spans);
      else run = null;
      return;
    }
    if (len <= gap || deep > 22) {
      if (!run) put(a, (i + t0) / spans);
      put(b, (i + t1) / spans);
      return;
    }
    const tm = (t0 + t1) / 2;
    const m = curve(l.pts, i, tm, l.closed);
    piece(i, t0, tm, a, m, deep + 1);
    piece(i, tm, t1, m, b, deep + 1);
  };
  for (let i = 0; i < spans; i++) piece(i, 0, 1, l.pts[i], l.pts[(i + 1) % n], 0);
  return runs.length ? runs : null;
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
        const p = curve(l.pts, i, q / MARKS, l.closed);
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

/** The nearest point of a line to a point: how far, and between which of its points. */
export function nearestOn(l: DrawnLine, x: number, y: number, gap: number, within: number): { d: number; i: number } | null {
  const runs = wayOf(l, { x0: x - within, y0: y - within, x1: x + within, y1: y + within }, gap);
  let best: { d: number; i: number } | null = null;
  for (const run of runs ?? [])
    for (let k = 0; k < run.pts.length - 1; k++) {
      const [ax, ay] = run.pts[k];
      const [bx, by] = run.pts[k + 1];
      const ex = bx - ax;
      const ey = by - ay;
      const ll = ex * ex + ey * ey || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / ll));
      const d = Math.hypot(x - ax - ex * t, y - ay - ey * t);
      if (d <= within && (!best || d < best.d)) best = { d, i: Math.min(spansOf(l) - 1, Math.floor(run.t[k] * spansOf(l) + 1e-9)) };
    }
  return best;
}
