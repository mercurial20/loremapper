import { hash2, smoothstep } from '../../core/math';
import { outlines } from '../../model/drawn/outlines';
import type { Pt } from '../../model/drawn/types';

/*
 * The lattice a drawn map is thought out on before it is drawn. What it holds, heights, warmth
 * and wet among them, is only for choosing what lies where; none of it comes into the map.
 */

export interface Grid {
  nx: number;
  ny: number;
  /** Metres to a step. */
  step: number;
  /** A planet's lattice: so many columns go all round it, and those past them are the first ones once more, so that what is drawn of them reaches over the seam. */
  round?: number;
}

/** Cells along the map's longer side; a planet's, all round it. */
const ACROSS = 360;
const ROUND = 480;
/** Columns of a planet told twice. */
const OVER = 8;

export function gridOf(w: number, h: number, round = false): Grid {
  const step = Math.max(w, h) / (round ? ROUND : ACROSS);
  if (round) return { nx: ROUND + OVER, ny: Math.ceil(h / step) + 1, step, round: ROUND };
  return { nx: Math.ceil(w / step) + 1, ny: Math.ceil(h / step) + 1, step };
}

/** The place of a cell on the map, off the lattice by chance, so that a way along it does not run in eight directions only. */
export function placeOf({ nx, step }: Grid, k: number, loose = 0.7): Pt {
  const i = k % nx;
  const j = (k - i) / nx;
  return [(i + (hash2(i * 3 + 1, j * 5 + 2) - 0.5) * loose) * step, (j + (hash2(i * 7 + 5, j * 3 + 8) - 0.5) * loose) * step];
}

/** A field told by a formula, made to meet itself after a turn of a planet (`x` from 0 to 1 goes round it once): near the seam it goes over into what lies a turn farther. `mean`: what it swings about. */
export function allRound(g: Grid, f: (x: number, y: number) => number, mean = 0.5): (x: number, y: number) => number {
  if (!g.round) return f;
  const over = 0.16;
  return (x, y) => {
    const u = ((x % 1) + 1) % 1;
    if (u >= over) return f(u, y);
    const t = smoothstep(0, over, u);
    // (the mean of two unlike fields is flatter than either: its swing is given back)
    const [a, b] = [f(u, y), f(u + 1, y)];
    return (a * t + b * (1 - t) - mean) / Math.sqrt(t * t + (1 - t) * (1 - t)) + mean;
  };
}

/** Steps to the nearest cell where `is` holds, along the lattice and aslant, for every cell. */
export function stepsTo({ nx, ny }: Grid, is: (k: number) => boolean): Float32Array {
  const n = nx * ny;
  const d = new Float32Array(n).fill(1e6);
  for (let k = 0; k < n; k++) if (is(k)) d[k] = 0;
  const pass = (k: number, i: number, j: number, s: 1 | -1) => {
    let v = d[k];
    const a = i + s;
    const b = j + s;
    const inA = a >= 0 && a < nx;
    if (inA) v = Math.min(v, d[k + s] + 1);
    if (b >= 0 && b < ny) {
      v = Math.min(v, d[k + s * nx] + 1);
      if (inA) v = Math.min(v, d[k + s * nx + s] + 1.414);
      if (i - s >= 0 && i - s < nx) v = Math.min(v, d[k + s * nx - s] + 1.414);
    }
    d[k] = v;
  };
  for (let j = 0, k = 0; j < ny; j++) for (let i = 0; i < nx; i++, k++) pass(k, i, j, -1);
  for (let j = ny - 1, k = n - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--, k--) pass(k, i, j, 1);
  return d;
}

/** A field with each cell the mean of those about it, `times` over. */
export function smoothed({ nx, ny }: Grid, f: Float32Array, times: number): Float32Array {
  let a = f;
  for (let t = 0; t < times; t++) {
    const b = new Float32Array(a.length);
    for (let j = 0, k = 0; j < ny; j++)
      for (let i = 0; i < nx; i++, k++) {
        const w = i ? k - 1 : k;
        const e = i < nx - 1 ? k + 1 : k;
        const n = j ? -nx : 0;
        const s = j < ny - 1 ? nx : 0;
        b[k] = (a[k] * 4 + (a[w] + a[e] + a[k + n] + a[k + s]) * 2 + a[w + n] + a[e + n] + a[w + s] + a[e + s]) / 16;
      }
    a = b;
  }
  return a;
}

/** The value that a share of some numbers lie under. */
export function quantile(values: ArrayLike<number>, share: number): number {
  const s = Float32Array.from(values).sort();
  return s.length ? s[Math.max(0, Math.min(s.length - 1, Math.floor(share * s.length)))] : 0;
}

/** Cells that hang together, each by the number of its body; -1 where `is` does not hold. And how many cells each has. */
export function bodies({ nx, ny }: Grid, is: (k: number) => boolean): { of: Int32Array; size: number[] } {
  const of = new Int32Array(nx * ny).fill(-1);
  const size: number[] = [];
  const stack: number[] = [];
  for (let s = 0; s < of.length; s++) {
    if (of[s] >= 0 || !is(s)) continue;
    const id = size.length;
    let n = 0;
    of[s] = id;
    stack.push(s);
    while (stack.length) {
      const k = stack.pop()!;
      n++;
      const i = k % nx;
      for (const q of [i ? k - 1 : -1, i < nx - 1 ? k + 1 : -1, k - nx, k + nx])
        if (q >= 0 && q < of.length && of[q] < 0 && is(q)) {
          of[q] = id;
          stack.push(q);
        }
    }
    size.push(n);
  }
  return { of, size };
}

/** The outlines of where a field is above nought, on the map; without those narrower than `least` steps. */
export const ringsOf = (g: Grid, f: ArrayLike<number>, least = 1.5): Pt[][] =>
  outlines(g.nx, g.ny, (k) => f[k])
    .filter((r) => spanOf(r) >= least)
    .map((r) => r.map(([i, j]): Pt => [i * g.step, j * g.step]));

function spanOf(r: Pt[]): number {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of r) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  return Math.min(x1 - x0, y1 - y0);
}
