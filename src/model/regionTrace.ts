import { settleOnZero, simplifyPath } from '../core/math';
import type { Vec2 } from './types';

/**
 * Realms filled between borders. The land is cut by border lines into regions; the region around
 * a point becomes a territory's outline. Along a border the outline runs over the border's own
 * points, the same ones for the neighbour on the other side: no gap between them and no overlap.
 */

/** The land as a grid: `step` map cells to a grid cell, 1 where there is land. */
export interface TraceGrid {
  w: number;
  h: number;
  step: number;
  land: Uint8Array;
  /**
   * How high the land stands over the sea at a point (map cells; under nought: sea), where that is
   * known. An outline's shore then runs where the height comes down to the sea, between the grid's
   * cells, as the map draws the shore; without it, half-way between a land cell and a sea cell.
   */
  level?: (x: number, y: number) => number;
}

export interface TracedRegion {
  /** The outline, in map cells. */
  points: Vec2[];
  /** Its area in map cells. */
  area: number;
  /** The first of the asked points lying in this very region (itself when it is the first). */
  first: number;
}

/** How far past its end a border is carried on to meet the shore or another border, in grid cells. */
const REACH = 8;
/** A shore between two grid cells is looked for this many times by halves (the ground between two middles is no straight line), then along a straight line. */
const HALVINGS = 4;
/** An outline's points are kept to this share of a map cell. */
const FINE = 100;
/** Along a shore an outline has a point this often at the least, in grid cells: an islet a cell across is then round as the map draws it, not a diamond of four points. */
const SHORE_STEP = 0.34;

/** A line's points at even steps along it, both ends kept. */
export function resample(pts: Vec2[], spacing: number): Vec2[] {
  if (pts.length < 2) return pts.slice();
  const out: Vec2[] = [pts[0]];
  let left = spacing;
  for (let i = 1; i < pts.length; i++) {
    let [ax, ay] = pts[i - 1];
    const [bx, by] = pts[i];
    let d = Math.hypot(bx - ax, by - ay);
    while (d >= left) {
      const k = left / d;
      ax += (bx - ax) * k;
      ay += (by - ay) * k;
      out.push([ax, ay]);
      d -= left;
      left = spacing;
    }
    left -= d;
  }
  const last = pts[pts.length - 1];
  const tail = out[out.length - 1];
  // (the end itself, in place of a point that fell just short of it)
  if (Math.hypot(last[0] - tail[0], last[1] - tail[1]) < spacing * 0.5 && out.length > 1) out[out.length - 1] = last;
  else out.push(last);
  return out;
}

/**
 * The tracing's working arrays, kept from one tracing to the next: on a map read cell for cell
 * they are over a hundred megabytes, and realms are traced again after every change of a border.
 */
let scratch: { cells: number; wall: Uint8Array; label: Uint16Array; stack: Int32Array } | null = null;
function scratchFor(cells: number) {
  if (scratch?.cells !== cells) scratch = { cells, wall: new Uint8Array(cells), label: new Uint16Array(cells), stack: new Int32Array(cells) };
  else {
    scratch.wall.fill(0);
    scratch.label.fill(0);
  }
  return scratch;
}

function line(x0: number, y0: number, x1: number, y1: number, each: (x: number, y: number) => void) {
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  for (;;) {
    each(x0, y0);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      y0 += sy;
    }
  }
}

/**
 * The regions around `seeds` (map cells), cut out of the land by `borders` (lines in map cells,
 * as drawn). A border that stops a little short of the shore or of another border is carried on
 * to it. Null for a point in the sea or on a border.
 */
export function traceRegions(grid: TraceGrid, borders: Vec2[][], seeds: Vec2[], tolerance = 0.1): (TracedRegion | null)[] {
  const { w, h, step, land, level } = grid;
  const { wall, label, stack } = scratchFor(w * h);
  const cell = (v: number) => Math.floor(v / step);
  // the points outlines are drawn through along a border: the border's own, at even steps
  const lines = borders.filter((b) => b.length >= 2).map((b) => resample(b, 2 * step));
  for (const pts of lines)
    for (let i = 1; i < pts.length; i++)
      line(cell(pts[i - 1][0]), cell(pts[i - 1][1]), cell(pts[i][0]), cell(pts[i][1]), (x, y) => {
        if (x >= 0 && y >= 0 && x < w && y < h) wall[y * w + x] = 1;
      });
  // a loose end: on along its own direction to the sea, the map's edge or another border, if any is near
  for (const pts of lines) {
    for (const end of [0, 1]) {
      const tip = end ? pts[pts.length - 1] : pts[0];
      const back = end ? pts[Math.max(0, pts.length - 3)] : pts[Math.min(pts.length - 1, 2)];
      const len = Math.hypot(tip[0] - back[0], tip[1] - back[1]);
      if (!len) continue;
      const ux = (tip[0] - back[0]) / len;
      const uy = (tip[1] - back[1]) / len;
      const walked: number[] = [];
      const added: Vec2[] = [];
      let met = false;
      const tx = cell(tip[0]);
      const ty = cell(tip[1]);
      let px = tx;
      let py = ty;
      for (let s = 1; s <= REACH * 2 && !met; s++) {
        const wx = tip[0] + ux * s * step * 0.5;
        const wy = tip[1] + uy * s * step * 0.5;
        const x = cell(wx);
        const y = cell(wy);
        if (x === px && y === py) continue;
        // (a diagonal step leaves a corner a fill could slip through: close it)
        if (x !== px && y !== py) walked.push(py * w + x);
        px = x;
        py = y;
        if (x < 0 || y < 0 || x >= w || y >= h || !land[y * w + x]) met = true;
        else if (wall[y * w + x] && Math.max(Math.abs(x - tx), Math.abs(y - ty)) > 1) met = true;
        else {
          walked.push(y * w + x);
          if (s % 4 === 0) added.push([wx, wy]);
        }
      }
      if (!met) continue;
      for (const i of walked) if (i >= 0 && i < wall.length) wall[i] = 1;
      if (end) pts.push(...added);
      else pts.unshift(...added.reverse());
    }
  }

  // the border points by where they lie, to find the one nearest an outline's corner
  const reach = 2.1 * step;
  const buckets = new Map<number, Vec2[]>();
  const key = (x: number, y: number) => Math.floor(y / reach) * 65536 + Math.floor(x / reach);
  for (const pts of lines)
    for (const p of pts) {
      const k = key(p[0], p[1]);
      const b = buckets.get(k);
      if (b) b.push(p);
      else buckets.set(k, [p]);
    }
  // where borders end, on another border or at the shore, every outline around takes that very point
  const tips: Vec2[] = lines.flatMap((pts) => [pts[0], pts[pts.length - 1]]);
  const tipReach = (1.6 * step) ** 2;
  const nearest = (x: number, y: number): Vec2 | null => {
    let best: Vec2 | null = null;
    let td = tipReach;
    for (const p of tips) {
      const d = (p[0] - x) ** 2 + (p[1] - y) ** 2;
      if (d < td) (td = d), (best = p);
    }
    if (best) return best;
    let bd = reach * reach;
    for (let oy = -1; oy <= 1; oy++)
      for (let ox = -1; ox <= 1; ox++) {
        const b = buckets.get(key(x + ox * reach, y + oy * reach));
        if (!b) continue;
        for (const p of b) {
          const d = (p[0] - x) ** 2 + (p[1] - y) ** 2;
          if (d < bd) {
            bd = d;
            best = p;
          }
        }
      }
    return best;
  };

  const out: (TracedRegion | null)[] = [];
  const start: number[] = [];
  seeds.forEach((s, n) => {
    let at = -1;
    // the point itself, or land right beside it (a point set on the border line)
    for (let r = 0; r <= 2 && at < 0; r++)
      for (let oy = -r; oy <= r && at < 0; oy++)
        for (let ox = -r; ox <= r && at < 0; ox++) {
          const x = cell(s[0]) + ox;
          const y = cell(s[1]) + oy;
          if (x < 0 || y < 0 || x >= w || y >= h) continue;
          const i = y * w + x;
          if (land[i] && !wall[i]) at = i;
        }
    if (at < 0) {
      out.push(null);
      start.push(-1);
      return;
    }
    if (label[at]) {
      const first = label[at] - 1;
      out.push(out[first] ? { ...out[first]!, first } : null);
      start.push(-1);
      return;
    }
    const id = n + 1;
    let top = 0;
    let min = at;
    stack[top++] = at;
    label[at] = id;
    while (top) {
      const i = stack[--top];
      if (i < min) min = i;
      const x = i % w;
      if (x > 0 && land[i - 1] && !wall[i - 1] && !label[i - 1]) (label[i - 1] = id), (stack[top++] = i - 1);
      if (x < w - 1 && land[i + 1] && !wall[i + 1] && !label[i + 1]) (label[i + 1] = id), (stack[top++] = i + 1);
      if (i >= w && land[i - w] && !wall[i - w] && !label[i - w]) (label[i - w] = id), (stack[top++] = i - w);
      if (i < w * (h - 1) && land[i + w] && !wall[i + w] && !label[i + w]) (label[i + w] = id), (stack[top++] = i + w);
    }
    start.push(min);
    out.push({ points: outline(min, id), area: 0, first: n });
  });

  /**
   * Where the shore lies between a region's cell and the cell beyond it: null where there is no
   * shore between them (that cell is land too, and a border runs there; or it lies off the map,
   * whose edge runs along the cells' own corners). Between two cells' middles the height comes
   * down to the sea at one point: the shore as the map draws it.
   */
  function shoreAt(ix: number, iy: number, ox: number, oy: number): Vec2 | null {
    if (ox < 0 || oy < 0 || ox >= w || oy >= h || land[oy * w + ox]) return null;
    const ax = (ix + 0.5) * step;
    const ay = (iy + 0.5) * step;
    const bx = (ox + 0.5) * step;
    const by = (oy + 0.5) * step;
    let t = 0.5;
    if (level) {
      let lo = 0;
      let hi = 1;
      let above = level(ax, ay);
      let under = level(bx, by);
      if (above >= 0 && under < 0) {
        for (let q = 0; q < HALVINGS; q++) {
          const m = (lo + hi) / 2;
          const v = level(ax + (bx - ax) * m, ay + (by - ay) * m);
          if (v >= 0) {
            lo = m;
            above = v;
          } else {
            hi = m;
            under = v;
          }
        }
        t = lo + ((hi - lo) * above) / (above - under);
      }
    }
    return [Math.round((ax + (bx - ax) * t) * FINE) / FINE, Math.round((ay + (by - ay) * t) * FINE) / FINE];
  }

  /**
   * Round the region clockwise from the corner of its first cell. Along a border, a point at every
   * cell's corner (the border's own points are found from them); along the shore, a point where
   * the shore itself lies beside each cell: the outline runs with the shore, not round the cells.
   */
  function outline(first: number, id: number): Vec2[] {
    const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && label[y * w + x] === id;
    const x0 = first % w;
    const y0 = (first - x0) / w;
    const ring: Vec2[] = [];
    let x = x0;
    let y = y0;
    let d = 0;
    const DX = [1, 0, -1, 0];
    const DY = [0, 1, 0, -1];
    // the cells ahead of a corner, to the right and to the left of the way we go
    const RX = [0, -1, -1, 0];
    const RY = [0, 0, -1, -1];
    const LX = [0, 0, -1, -1];
    const LY = [-1, 0, 0, -1];
    const limit = 4 * w * h + 8;
    for (let n = 0; n < limit; n++) {
      if (!inside(x + RX[d], y + RY[d])) d = (d + 1) % 4;
      else if (inside(x + LX[d], y + LY[d])) d = (d + 3) % 4;
      // (the side now walked along: the region's cell on its right, what lies beyond on its left)
      ring.push(shoreAt(x + RX[d], y + RY[d], x + LX[d], y + LY[d]) ?? [x * step, y * step]);
      x += DX[d];
      y += DY[d];
      if (x === x0 && y === y0) break;
    }
    return ring;
  }

  for (const r of out) {
    if (!r || r.area) continue;
    r.points = fit(r.points);
    let a = 0;
    const p = r.points;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += p[j][0] * p[i][1] - p[i][0] * p[j][1];
    r.area = Math.abs(a) / 2;
  }
  // (regions shared with an earlier point were copied before they were fitted)
  return out.map((r) => (r && out[r.first] && r !== out[r.first] ? { ...out[r.first]!, first: r.first } : r));

  /** A stretch of shore, as fine as the shore the map draws: points set between its own and laid on the shore (where the land's height is known). */
  function shoreline(line: Vec2[], closed: boolean): Vec2[] {
    if (!level) return line;
    return settleOnZero(line, closed, level, SHORE_STEP * step, 0.5 * step).map((p): Vec2 => [Math.round(p[0] * FINE) / FINE, Math.round(p[1] * FINE) / FINE]);
  }

  /** Corners beside a border go onto the border's points; the rest, the shore, is thinned. */
  function fit(ring: Vec2[]): Vec2[] {
    const pts: Vec2[] = [];
    const on: boolean[] = [];
    for (const [x, y] of ring) {
      const b = nearest(x, y);
      const p: Vec2 = b ?? [x, y];
      const n = pts.length;
      if (n && pts[n - 1][0] === p[0] && pts[n - 1][1] === p[1]) continue;
      // there and straight back (round the tip of a border that ends inland): nothing lies between
      if (b && n > 1 && on[n - 1] && pts[n - 2][0] === p[0] && pts[n - 2][1] === p[1]) {
        pts.pop();
        on.pop();
        continue;
      }
      pts.push(p);
      on.push(!!b);
    }
    while (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) {
      pts.pop();
      on.pop();
    }
    const n = pts.length;
    if (n < 4) return pts;
    const tol = tolerance * step;
    const from = on.indexOf(true);
    if (from < 0) {
      // all shore: cut the ring in two where it is farthest from its start
      const fine = shoreline(pts, true);
      let far = 1;
      let best = -1;
      for (let i = 1; i < fine.length; i++) {
        const d = (fine[i][0] - fine[0][0]) ** 2 + (fine[i][1] - fine[0][1]) ** 2;
        if (d > best) (best = d), (far = i);
      }
      const a = simplifyPath(fine.slice(0, far + 1), tol);
      const b = simplifyPath([...fine.slice(far), fine[0]], tol);
      return [...a, ...b.slice(1, -1)];
    }
    const res: Vec2[] = [];
    let run: Vec2[] = [];
    for (let k = 0; k <= n; k++) {
      const i = (from + k) % n;
      if (on[i]) {
        if (run.length) {
          // the stretch of shore between two border points, its ends kept
          const s = simplifyPath(shoreline([res[res.length - 1], ...run, pts[i]], false), tol);
          res.push(...s.slice(1, -1));
          run = [];
        }
        if (k < n) res.push(pts[i]);
      } else run.push(pts[i]);
    }
    return res;
  }
}
