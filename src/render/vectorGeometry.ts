import type { Graphics } from 'pixi.js';
import type { Vec2 } from '../model/types';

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
  /** The picture is to be whole at this very frame (one drawn to be kept: an exported image), not made up over the frames that follow. */
  whole?: boolean;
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

/** A rectangle of the world, cells. */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The rectangle that holds these points (x, y, x, y, …), `pad` cells wider on every side; null: there are none. */
export function boxOf(flat: ArrayLike<number>, pad = 0): Box | null {
  if (flat.length < 2) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i + 1 < flat.length; i += 2) {
    const x = flat[i];
    const y = flat[i + 1];
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad };
}

/**
 * Whether any of a rectangle shows in the view, the view taken `pad` cells wider on every side
 * (on a repeating map, in any of its copies). What does not is neither made nor drawn: a map of
 * thousands of roads and of hundreds of places has a few of them on the screen close up.
 */
export function boxInView(b: Box, v: ViewRect, pad = 0): boolean {
  if (b.y1 < v.y0 - pad || b.y0 > v.y1 + pad) return false;
  // (the copy of it nearest the view's middle; a view as wide as the map shows every copy)
  const shift = v.wrapW ? nearX((b.x0 + b.x1) / 2, (v.x0 + v.x1) / 2, v.wrapW) - (b.x0 + b.x1) / 2 : 0;
  if (v.wrapW && v.x1 - v.x0 + 2 * pad >= v.wrapW) return true;
  return b.x1 + shift >= v.x0 - pad && b.x0 + shift <= v.x1 + pad;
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

/** A strip along a line, as triangles: its points (two to each point of the line, left and right), and for each how far along the line it is and how far to the side, m. */
export interface StripMesh {
  positions: Float32Array;
  road: Float32Array;
  indices: Uint32Array;
}

/** The strip along each stretch of a line (`at`: how far along the whole line the stretch starts, cells), `out` cells to each side; `cellM`: a cell's breadth, m. */
export function stripMesh(stretches: { pts: Vec2[]; at: number }[], out: number, cellM: number): StripMesh {
  let n = 0;
  for (const s of stretches) if (s.pts.length >= 2) n += s.pts.length;
  const positions = new Float32Array(n * 4);
  const road = new Float32Array(n * 4);
  const indices: number[] = [];
  let v = 0;
  for (const s of stretches) {
    const pts = s.pts;
    if (pts.length < 2) continue;
    let along = s.at;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const l = Math.hypot(dx, dy) || 1;
      const nx = (-dy / l) * out;
      const ny = (dx / l) * out;
      if (i > 0) along += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      positions.set([pts[i][0] + nx, pts[i][1] + ny, pts[i][0] - nx, pts[i][1] - ny], v * 4);
      road.set([along * cellM, out * cellM, along * cellM, -out * cellM], v * 4);
      if (i > 0) {
        const k = v * 2;
        indices.push(k - 2, k - 1, k, k - 1, k + 1, k);
      }
      v++;
    }
  }
  return { positions, road, indices: new Uint32Array(indices) };
}

/** A stretch of a line that lies over water: from where to where along the line (cells), and its middle on the map. */
export interface WaterSpan {
  from: number;
  to: number;
  mid: Vec2;
}

/**
 * Where a line crosses water: the stretches of it over water, each reaching `approach` cells onto
 * the land at both ends, those nearer than `join` to one another made one. `bank`: how far a place
 * is from the nearest bank, cells, negative on the water. The line's points may lie further apart
 * than a stream is wide: where a bank is near, the line is asked every `fine` cells.
 */
export function waterSpans(stretches: { pts: Vec2[]; at: number }[], bank: (x: number, y: number) => number, fine: number, approach: number, join: number): WaterSpan[] {
  const out: WaterSpan[] = [];
  for (const s of stretches) {
    const pts = s.pts;
    if (pts.length < 2) continue;
    let along = s.at;
    let wet: { from: number; pts: Vec2[] } | null = null;
    let dPrev = bank(pts[0][0], pts[0][1]);
    if (dPrev < 0) wet = { from: along, pts: [pts[0]] };
    const close = (to: number) => {
      if (!wet) return;
      const m = wet.pts[Math.floor(wet.pts.length / 2)];
      out.push({ from: wet.from - approach, to: to + approach, mid: m });
      wet = null;
    };
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1];
      const [bx, by] = pts[i];
      const len = Math.hypot(bx - ax, by - ay);
      const dEnd = bank(bx, by);
      // (asked finely only where a bank may lie between the two points)
      const n = Math.min(dPrev, dEnd) < len ? Math.max(1, Math.ceil(len / fine)) : 1;
      for (let k = 1; k <= n; k++) {
        const t = k / n;
        const d = k === n ? dEnd : bank(ax + (bx - ax) * t, ay + (by - ay) * t);
        const here = along + len * t;
        const step = len / n;
        // (the bank between two askings: where the distance comes to nothing, taken as even between them)
        const cross = here - step + (dPrev === d ? 0 : (step * dPrev) / (dPrev - d));
        if (d < 0 && !wet) wet = { from: dPrev >= 0 ? cross : here, pts: [] };
        if (d < 0) wet!.pts.push([ax + (bx - ax) * t, ay + (by - ay) * t]);
        if (d >= 0 && wet) {
          if (!wet.pts.length) wet.pts.push([ax + (bx - ax) * t, ay + (by - ay) * t]);
          close(cross);
        }
        dPrev = d;
      }
      along += len;
    }
    if (wet) {
      if (!wet.pts.length) wet.pts.push(pts[pts.length - 1]);
      close(along);
    }
  }
  out.sort((a, b) => a.from - b.from);
  const joined: WaterSpan[] = [];
  for (const sp of out) {
    const last = joined[joined.length - 1];
    if (last && sp.from - last.to < join) last.to = Math.max(last.to, sp.to);
    else joined.push({ ...sp });
  }
  return joined;
}
