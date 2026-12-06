/**
 * The detail kernel, version 1: the relief of a detail area made from the world's.
 *
 * 1. The world's heights enlarged smoothly (Catmull-Rom through the cell centres): a hill close up
 *    is the hill seen from afar, with no bumps added.
 * 2. The beds of the rivers that cross the area, cut along their lines at their true widths.
 *
 * It is a function of the place on the map, not of the area's frame: a world point gets the same
 * height whichever area covers it. Water carving the finer valleys is left to a later version (it is
 * part of the generator's rethink); `seed` is taken now so the areas made with this version say so.
 *
 * Only +, −, ×, ÷ and √ where the result is decided, so it comes out the same in every browser.
 * Never change what this file computes: a change is a new version, kept beside this one.
 */

export const KERNEL_V1 = 1;

/** Where an area's grid lies in the world: its cell (0, 0)'s corner and the area cells per world cell. */
export interface AreaFrame {
  /** The world position (cells) of the area grid's corner. */
  x: number;
  y: number;
  /** Area cells per world cell, east–west and north–south. */
  sx: number;
  sy: number;
}

/** A river as the kernel cuts it: its line in area cells, and its full width (area cells) at each point. */
export interface KernelRiver {
  points: [number, number][];
  widths: number[];
  /** The width of a cell of the area, metres (the depth of a bed follows its width in metres). */
  cellM: number;
}

/** The weights of the four cells in a row around a point `f` of the way from the second's middle to the third's, written to `out` from `o`. */
export type Weights = (f: number, out: Float64Array, o: number) => void;

/** Catmull-Rom weights of the four cells around a point `f` of the way from the second to the third. */
function weights(f: number, out: Float64Array, o: number) {
  const f2 = f * f;
  const f3 = f2 * f;
  out[o] = -0.5 * f3 + f2 - 0.5 * f;
  out[o + 1] = 1.5 * f3 - 2.5 * f2 + 1;
  out[o + 2] = -1.5 * f3 + 2 * f2 + 0.5 * f;
  out[o + 3] = 0.5 * f3 - 0.5 * f2;
}

/**
 * The world's heights enlarged onto an area's grid of `W` × `H` cells. `world(ix, iy)` is the world's
 * height at a cell (wrapping and clamping as the world does). With `i0`, `j0`: a window of the
 * grid alone, `W` × `H` cells from the grid's cell (`i0`, `j0`); each cell of it comes out as it
 * does in the grid made whole, to the bit (a cell's place is worked out from the grid's corner
 * either way).
 */
export function enlarge(world: (ix: number, iy: number) => number, frame: AreaFrame, W: number, H: number, i0 = 0, j0 = 0): Float32Array {
  return enlargeBy(weights, world, frame, W, H, i0, j0);
}

/**
 * The enlarging itself, by the weights given for the four cells around a point each way (this
 * version's are Catmull-Rom's; a later version enlarges by its own: see v2.ts).
 */
export function enlargeBy(weights: Weights, world: (ix: number, iy: number) => number, frame: AreaFrame, W: number, H: number, i0 = 0, j0 = 0): Float32Array {
  // the world cells the grid reaches, read once
  const wx0 = Math.floor(frame.x + (i0 + 0.5) / frame.sx - 0.5) - 1;
  const wy0 = Math.floor(frame.y + (j0 + 0.5) / frame.sy - 0.5) - 1;
  const wx1 = Math.floor(frame.x + (i0 + W - 0.5) / frame.sx - 0.5) + 2;
  const wy1 = Math.floor(frame.y + (j0 + H - 0.5) / frame.sy - 0.5) + 2;
  const ww = wx1 - wx0 + 1;
  const wh = wy1 - wy0 + 1;
  const win = new Float64Array(ww * wh);
  for (let j = 0; j < wh; j++) for (let i = 0; i < ww; i++) win[j * ww + i] = world(wx0 + i, wy0 + j);
  // each column's and each row's four cells and weights, worked out once
  const colI = new Int32Array(W);
  const colW = new Float64Array(W * 4);
  for (let i = 0; i < W; i++) {
    const u = frame.x + (i0 + i + 0.5) / frame.sx - 0.5;
    const iu = Math.floor(u);
    colI[i] = iu - 1 - wx0;
    weights(u - iu, colW, i * 4);
  }
  const rowW = new Float64Array(4);
  const out = new Float32Array(W * H);
  const tmp = new Float64Array(ww);
  for (let j = 0; j < H; j++) {
    const v = frame.y + (j0 + j + 0.5) / frame.sy - 0.5;
    const iv = Math.floor(v);
    weights(v - iv, rowW, 0);
    const r0 = (iv - 1 - wy0) * ww;
    // the row blended first, then each column of it
    for (let i = 0; i < ww; i++) tmp[i] = rowW[0] * win[r0 + i] + rowW[1] * win[r0 + ww + i] + rowW[2] * win[r0 + 2 * ww + i] + rowW[3] * win[r0 + 3 * ww + i];
    const o = j * W;
    for (let i = 0; i < W; i++) {
      const c = colI[i];
      const k = i * 4;
      out[o + i] = colW[k] * tmp[c] + colW[k + 1] * tmp[c + 1] + colW[k + 2] * tmp[c + 2] + colW[k + 3] * tmp[c + 3];
    }
  }
  return out;
}

/** How deep a river's bed is below its banks, metres, for its width in metres: 0.3 · w^⅝ (1.3 m at 10 m wide, 5.3 m at 100 m, 22 m at 1 km). */
export function bedDepthM(widthM: number): number {
  // (w^⅝ = √w · w^⅛, taken with square roots alone)
  const r2 = Math.sqrt(widthM);
  return 0.3 * r2 * Math.sqrt(Math.sqrt(r2));
}

/**
 * Cut the beds of rivers into an area's heights (in place): across a bed the ground sinks by the
 * bed's depth at its middle, less towards its banks, and never rises.
 */
export function cutBeds(h: Float32Array, W: number, H: number, rivers: KernelRiver[], i0 = 0, j0 = 0) {
  // (`i0`, `j0`: `h` is a window of the area's grid, `W` × `H` cells from that cell of it; the
  // rivers' lines are told in the grid's cells either way, and a cell is cut as in the grid whole)
  // the deepest cut at each cell, taken off once (the stretches of a line overlap at its bends)
  let cut: Float32Array | null = null;
  for (const r of rivers) {
    const pts = r.points;
    for (let s = 1; s < pts.length; s++) {
      const [ax, ay] = pts[s - 1];
      const [bx, by] = pts[s];
      const wa = r.widths[s - 1];
      const wb = r.widths[s];
      const hw = Math.max(wa, wb) / 2;
      const dx = bx - ax;
      const dy = by - ay;
      const len2 = dx * dx + dy * dy;
      const x0 = Math.max(i0, Math.floor(Math.min(ax, bx) - hw - 1));
      const x1 = Math.min(i0 + W - 1, Math.ceil(Math.max(ax, bx) + hw + 1));
      const y0 = Math.max(j0, Math.floor(Math.min(ay, by) - hw - 1));
      const y1 = Math.min(j0 + H - 1, Math.ceil(Math.max(ay, by) + hw + 1));
      if (x0 > x1 || y0 > y1) continue;
      cut ??= new Float32Array(W * H);
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const px = x + 0.5 - ax;
          const py = y + 0.5 - ay;
          let t = len2 > 0 ? (px * dx + py * dy) / len2 : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const ex = px - t * dx;
          const ey = py - t * dy;
          const half = (wa + (wb - wa) * t) / 2;
          if (half <= 0) continue;
          const q = (ex * ex + ey * ey) / (half * half);
          if (q >= 1) continue;
          const depth = bedDepthM(half * 2 * r.cellM) * (1 - q);
          const k = (y - j0) * W + (x - i0);
          if (depth > cut[k]) cut[k] = depth;
        }
    }
  }
  if (cut) for (let k = 0; k < h.length; k++) h[k] -= cut[k];
}
