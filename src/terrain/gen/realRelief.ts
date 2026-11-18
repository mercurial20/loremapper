import type { ReliefKind, ReliefLibrary, ReliefPatch } from '../reliefDetail';
import { dyKm, type Grid } from './grid';

/*
 * The relief of real land over a map's broad land.
 *
 * The generator works out the broad land by the laws of plates and rivers: where a range stands
 * and how high, where a plateau, where a plain, which way the great rivers run. What a range's
 * ridges and valleys look like at the scale of km is not for a formula: every formula draws its
 * own pattern, and beside the Earth it is seen at once (a stream-power solver on a grid draws
 * angular fans of gullies as fine as the grid). So below some tens of km the land takes the
 * relief of real land: patches of real relief (the library, see ../reliefDetail.ts) laid over the
 * broad land, each of the kind of land where it lies, turned to fall the way the land falls.
 *
 * How strong the relief is at a place is the physics' to say, not the patch's: each patch is
 * brought to a strength of one, and the map gives the strength cell by cell (`amount`, from the
 * steepness of the land's channels: nothing on a plain, tens of metres in hills, hundreds in a
 * range). So a plain is level to the foot of a range, as plains are.
 *
 * Patches lie on a lattice set out in km, so the same relief lies on the same ground whatever
 * the map's detail (a coarser grid reads a patch's averaged copy).
 */

export interface RealReliefInput {
  /** The map's own grid (a flat map's: its cells are the same size everywhere). */
  g: Grid;
  /** The broad land, metres above the sea (sea: ≤ 0). */
  base: Float32Array;
  /** How strong the relief is at each cell, metres (standard deviation), for each scale of the library. */
  amount: Float32Array[];
  /** How much of each kind of land a place is (world cells): shares of mountains and of tableland, 0 … 1; the rest is hills. */
  kindAt: (wx: number, wy: number) => { alpine: number; plateau: number };
  seed: number;
}

const hash = (i: number, j: number, seed: number, k: number): number => {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(seed, 2246822519) ^ Math.imul(k, 3266489917);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * How much of a scale of the library a grid of `cellKm` shows: all of it while the scale's own
 * cells are no finer than half the grid's, none once they are six times finer (it is below what
 * the grid holds).
 */
export const scaleShare = (lib: ReliefLibrary, scale: number, cellKm: number) => 1 - smooth(2 * lib.scales[scale], 6 * lib.scales[scale], cellKm * 1000);

/** Bilinear sample of a grid at (x, y) cells (cell centres at i + 0.5). */
function sample(a: Float32Array, w: number, h: number, x: number, y: number): number {
  const fx = Math.min(w - 1, Math.max(0, x - 0.5));
  const fy = Math.min(h - 1, Math.max(0, y - 0.5));
  const i = Math.min(w - 2, Math.floor(fx));
  const j = Math.min(h - 2, Math.floor(fy));
  if (i < 0 || j < 0) return a[0];
  const tx = fx - i;
  const ty = fy - j;
  return (a[j * w + i] * (1 - tx) + a[j * w + i + 1] * tx) * (1 - ty) + (a[(j + 1) * w + i] * (1 - tx) + a[(j + 1) * w + i + 1] * tx) * ty;
}

/** Bilinear sample of a patch (clamped at its edges). */
function patchAt(d: ArrayLike<number>, S: number, x: number, y: number): number {
  const fx = Math.min(S - 1.001, Math.max(0, x));
  const fy = Math.min(S - 1.001, Math.max(0, y));
  const i = Math.floor(fx);
  const j = Math.floor(fy);
  const tx = fx - i;
  const ty = fy - j;
  return (d[j * S + i] * (1 - tx) + d[j * S + i + 1] * tx) * (1 - ty) + (d[(j + 1) * S + i] * (1 - tx) + d[(j + 1) * S + i + 1] * tx) * ty;
}

/**
 * A patch read smoothly (a cubic B-spline over its cells): for a grid much finer than the patch,
 * where the patch's own cells, and the steps of its whole numbers, would show as terraces.
 */
function patchSmooth(d: ArrayLike<number>, S: number, x: number, y: number): number {
  const fx = Math.min(S - 1.001, Math.max(0, x));
  const fy = Math.min(S - 1.001, Math.max(0, y));
  const i = Math.floor(fx);
  const j = Math.floor(fy);
  const tx = fx - i;
  const ty = fy - j;
  const wx = [((1 - tx) * (1 - tx) * (1 - tx)) / 6, (4 - 6 * tx * tx + 3 * tx * tx * tx) / 6, (1 + 3 * tx + 3 * tx * tx - 3 * tx * tx * tx) / 6, (tx * tx * tx) / 6];
  const wy = [((1 - ty) * (1 - ty) * (1 - ty)) / 6, (4 - 6 * ty * ty + 3 * ty * ty * ty) / 6, (1 + 3 * ty + 3 * ty * ty - 3 * ty * ty * ty) / 6, (ty * ty * ty) / 6];
  let sum = 0;
  for (let b = 0; b < 4; b++) {
    const row = Math.min(S - 1, Math.max(0, j - 1 + b)) * S;
    let r = 0;
    for (let a = 0; a < 4; a++) r += wx[a] * d[row + Math.min(S - 1, Math.max(0, i - 1 + a))];
    sum += wy[b] * r;
  }
  return sum;
}

/** The real relief over a grid, metres (0 at sea): to be added to the broad land. */
export function realRelief(lib: ReliefLibrary, inp: RealReliefInput): Float32Array {
  const { g, base } = inp;
  const w = g.w;
  const h = g.h;
  const N = w * h;
  const out = new Float32Array(N);
  const cellKm = dyKm(g);
  // (the land the patches are turned by: the broad land, then with the broader relief on it, so
  // the finest gullies run down the real slopes)
  const ground = base.slice();
  const S = lib.size;
  // the broader scale first
  for (let s = lib.scales.length - 1; s >= 0; s--) {
    const amount = inp.amount[s];
    const sideKm = (S * lib.scales[s]) / 1000;
    // (a patch is drawn where the grid gives it eight cells and more)
    if (!amount || sideKm < 8 * cellKm) continue;
    const side = sideKm / cellKm;
    const half = side / 2;
    const spacingKm = sideKm / 2;
    // the grid's place on the ground, km (the lattice is the ground's, not the grid's)
    const x0 = (g.x0 / g.step) * cellKm;
    const y0 = (g.y0 / g.step) * cellKm;
    const sumWV = new Float32Array(N);
    const sumW2 = new Float32Array(N);
    const n0 = Math.floor(x0 / spacingKm) - 1;
    const m0 = Math.floor(y0 / spacingKm) - 1;
    const n1 = Math.ceil((x0 + w * cellKm) / spacingKm) + 1;
    const m1 = Math.ceil((y0 + h * cellKm) / spacingKm) + 1;
    for (let m = m0; m <= m1; m++)
      for (let n = n0; n <= n1; n++) {
        // the patch's middle (jittered), in the grid's cells
        const cx = ((n + 0.5 + (hash(n, m, inp.seed, 1 + 10 * s) - 0.5) * 0.6) * spacingKm - x0) / cellKm;
        const cy = ((m + 0.5 + (hash(n, m, inp.seed, 2 + 10 * s) - 0.5) * 0.6) * spacingKm - y0) / cellKm;
        if (cx < -half || cy < -half || cx > w + half || cy > h + half) continue;
        // the kind of land there
        const kinds = inp.kindAt(g.x0 + cx * g.step, g.y0 + cy * g.step);
        const u = hash(n, m, inp.seed, 3 + 10 * s);
        const kind: ReliefKind = u < kinds.alpine ? 'alpine' : u < kinds.alpine + kinds.plateau ? 'plateau' : 'hills';
        const list: ReliefPatch[] | undefined = lib.byKind.get(`${s}:${kind}`) ?? lib.byKind.get(`${s}:hills`);
        if (!list?.length) continue;
        const p = list[Math.floor(hash(n, m, inp.seed, 4 + 10 * s) * list.length)];
        // the way the land falls there (over half a patch), and the patch turned to fall that way
        const gx = sample(ground, w, h, cx + side / 4, cy) - sample(ground, w, h, cx - side / 4, cy);
        const gy = sample(ground, w, h, cx, cy + side / 4) - sample(ground, w, h, cx, cy - side / 4);
        const mirror = hash(n, m, inp.seed, 5 + 10 * s) < 0.5;
        const own = mirror ? -p.downhill : p.downhill;
        const falls = Math.hypot(gx, gy) > 1e-3 ? Math.atan2(-gy, -gx) : hash(n, m, inp.seed, 6 + 10 * s) * Math.PI * 2;
        const ang = falls - own + (hash(n, m, inp.seed, 7 + 10 * s) - 0.5) * 0.6;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        // (a patch is kept at a strength of one, in the library's units: the map's `amount` says
        // how strong it is here)
        const unit = 1 / lib.unit;
        const i0 = Math.max(0, Math.floor(cx - half));
        const i1 = Math.min(w - 1, Math.ceil(cx + half));
        const j0 = Math.max(0, Math.floor(cy - half));
        const j1 = Math.min(h - 1, Math.ceil(cy + half));
        const toPatch = S / side;
        // a grid coarser than the patch reads its averaged copy (no shimmer of finer detail)
        const level = Math.min(p.mips.length, Math.max(0, Math.floor(Math.log2(toPatch))));
        const src: ArrayLike<number> = level === 0 ? p.data : p.mips[level - 1];
        const LS = S >> level;
        const lf = LS / S;
        // (the grid much finer than the patch: read smoothly)
        const fine = toPatch < 0.75;
        for (let j = j0; j <= j1; j++)
          for (let i = i0; i <= i1; i++) {
            const o = j * w + i;
            if (amount[o] <= 0) continue;
            const dx = i + 0.5 - cx;
            const dy = j + 0.5 - cy;
            const d = Math.hypot(dx, dy) / half;
            if (d >= 1) continue;
            // into the patch's own frame (turned back, mirrored), in its cells
            let px = (dx * ca + dy * sa) * toPatch;
            const py = (-dx * sa + dy * ca) * toPatch;
            if (mirror) px = -px;
            const v = fine ? patchSmooth(src, LS, (px + S / 2) * lf - 0.5, (py + S / 2) * lf - 0.5) : patchAt(src, LS, (px + S / 2) * lf - 0.5, (py + S / 2) * lf - 0.5);
            // (each place is mostly one patch's: real ridges and valleys run on whole across a
            // patch, and two patches meet over a narrow band, not all the way)
            const c = Math.cos(d * Math.PI * 0.5);
            const wt = c * c * c * c * c * c;
            sumWV[o] += wt * v * unit;
            sumW2[o] += wt * wt;
          }
      }
    for (let k = 0; k < N; k++)
      if (sumW2[k] > 0 && base[k] > 0) {
        const v = (amount[k] * sumWV[k]) / Math.sqrt(sumW2[k]);
        out[k] += v;
        ground[k] += v;
      }
  }
  return out;
}
