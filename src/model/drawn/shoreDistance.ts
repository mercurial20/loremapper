import type { Lattice } from './fields';

/*
 * How far each point truly lies from the shore.
 *
 * The strokes alone tell it only near the edge of the one stroke that made that edge. A lake
 * painted with five sweeps is deep where the sweeps lie over one another, and each sweep knows
 * only its own edge: its field is shallow along every seam between two of them, and the ripples
 * and the pen, which go by the depth, would draw the way of the hand into the open water. So the
 * strokes are asked only on which side of the shore a point lies and where the shore's line runs;
 * the distance is then measured from that line.
 */

/** The field with true distances, up to `reach` metres; its signs, and so the shore, are as they were. A window's edge knows nothing of shores beyond it: give the lattice a margin of `reach`. */
export function shoreDistance(f: Float32Array, { nx, ny, step }: Pick<Lattice, 'nx' | 'ny' | 'step'>, reach: number): Float32Array {
  const size = nx * ny;
  // (from each point to the nearest point of the shore known so far, in steps)
  const dx = new Float32Array(size);
  const dy = new Float32Array(size);
  const dd = new Float32Array(size).fill(Infinity);
  let any = false;
  /** How far along an edge of the lattice the shore crosses it, with its way; 0: it does not. */
  const cross = (k: number, n: number, way: number): number => {
    const a = f[k];
    const b = f[n];
    return a < 0 === b < 0 ? 0 : way * Math.max(1e-3, a / (a - b));
  };
  const nearer = (a: number, b: number) => (!a ? b : !b ? a : Math.abs(a) < Math.abs(b) ? a : b);
  for (let j = 0, k = 0; j < ny; j++)
    for (let i = 0; i < nx; i++, k++) {
      const x = nearer(i ? cross(k, k - 1, -1) : 0, i < nx - 1 ? cross(k, k + 1, 1) : 0);
      const y = nearer(j ? cross(k, k - nx, -1) : 0, j < ny - 1 ? cross(k, k + nx, 1) : 0);
      if (!x && !y) continue;
      any = true;
      // (the shore goes straight from the one crossing to the other: the nearest point of that line)
      const l = x && y ? 1 / (1 / (x * x) + 1 / (y * y)) : 0;
      dx[k] = !y ? x : !x ? 0 : l / x;
      dy[k] = !x ? y : !y ? 0 : l / y;
      dd[k] = dx[k] * dx[k] + dy[k] * dy[k];
    }
  const out = new Float32Array(size);
  if (!any) {
    for (let k = 0; k < size; k++) out[k] = f[k] < 0 ? -reach : reach;
    return out;
  }
  // (what a neighbour knows to be its nearest shore is tried for one's own; twice over the sheet, there and back, each row both ways)
  const ask = (k: number, n: number, ox: number, oy: number) => {
    if (dd[n] === Infinity) return;
    const x = dx[n] + ox;
    const y = dy[n] + oy;
    const d = x * x + y * y;
    if (d < dd[k]) {
      dd[k] = d;
      dx[k] = x;
      dy[k] = y;
    }
  };
  const sweep = (from: number, to: number, down: number) => {
    for (let j = from; j !== to; j += down) {
      const row = j * nx;
      const up = j !== from;
      const o = -down;
      const p = row + o * nx;
      for (let i = 0; i < nx; i++) {
        const k = row + i;
        if (up) {
          ask(k, p + i, 0, o);
          if (i) ask(k, p + i - 1, -1, o);
          if (i < nx - 1) ask(k, p + i + 1, 1, o);
        }
        if (i) ask(k, k - 1, -1, 0);
      }
      for (let i = nx - 2; i >= 0; i--) ask(row + i, row + i + 1, 1, 0);
    }
  };
  sweep(0, ny, 1);
  sweep(ny - 1, -1, -1);
  for (let k = 0; k < size; k++) {
    const d = Math.min(reach, Math.sqrt(dd[k]) * step);
    out[k] = f[k] < 0 ? -d : d;
  }
  return out;
}
