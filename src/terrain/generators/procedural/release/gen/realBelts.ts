import { smoothstep } from '../../../../../core/math';
import { Simplex3 } from '../../../../../core/noise3';
import type { Grid } from './grid';

/*
 * A real mountain system laid along a line on the map. Its heights are taken whole from a mosaic of
 * elevation tiles: for every map cell near the line, how far along the line it lies and how far off
 * it, and the same place along and off the real system's own axis. So its valleys, spurs and
 * drainage stay what they are on Earth, and only bend with the line.
 */

export interface RealBelt {
  /** The line on the map, world cells, in the direction of travel. */
  axis: [number, number][];
  /** Heights in metres, row by row, in web-mercator pixels at zoom `z` from tile (x0, y0). */
  src: { data: Float32Array; w: number; h: number; z: number; x0: number; y0: number };
  /** The real system's axis, [longitude, latitude], in the same direction of travel. */
  path: [number, number][];
  /** Multiplies the real heights. */
  heightScale: number;
  /** How far the belt reaches to the left and to the right of its line, km. */
  halfL: number;
  halfR: number;
  /** Over how many km it fades out at its ends. */
  endKm: number;
  /** Take the real system's left for the map's right. */
  mirror?: boolean;
}

const RAD = Math.PI / 180;

function catmull(pts: [number, number][], stepOf: (a: [number, number], b: [number, number]) => number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const n = Math.max(2, Math.ceil(stepOf(p1, p2)));
    for (let s = 0; s < n; s++) {
      const t = s / n;
      const f = (a: number, b: number, c: number, d: number) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** Lengths along a line, and its heading at each point, taken over a stretch so bends do not tear the land. */
function frames(xy: [number, number][], windowKm: number) {
  const n = xy.length;
  const cum = new Float64Array(n);
  for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(xy[i][0] - xy[i - 1][0], xy[i][1] - xy[i - 1][1]);
  const tx = new Float64Array(n);
  const ty = new Float64Array(n);
  let a = 0;
  let b = 0;
  for (let i = 0; i < n; i++) {
    while (a < i && cum[i] - cum[a] > windowKm) a++;
    while (b < n - 1 && cum[b] - cum[i] < windowKm) b++;
    const dx = xy[b][0] - xy[a][0];
    const dy = xy[b][1] - xy[a][1];
    const l = Math.max(1e-6, Math.hypot(dx, dy));
    tx[i] = dx / l;
    ty[i] = dy / l;
  }
  return { cum, tx, ty, total: cum[n - 1] };
}

/**
 * Lay the belts over `h` (metres, on grid `g`), on land cells only. Where belts overlap the nearer
 * middle wins; each fades out over the outer part of its reach along an uneven edge.
 */
export function applyBelts(g: Grid, cellKm: number, belts: RealBelt[], h: Float32Array, seed: number) {
  const { w, h: gh } = g;
  const N = w * gh;
  const stepKm = cellKm * g.step;
  const noise = new Simplex3(seed);
  const sumW = new Float32Array(N);
  const sumH = new Float32Array(N);
  const top = new Float32Array(N);
  const best = new Float32Array(N);
  const near = new Int32Array(N);
  belts.forEach((b, id) => {
    const axis = catmull(
      b.axis.map(([x, y]) => [x * cellKm, y * cellKm] as [number, number]),
      (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]) / 8,
    );
    const T = frames(axis, 70);
    // the real axis, in km east and north of its first point
    const lat0 = b.path[0][1];
    const toKm = ([lon, lat]: [number, number]): [number, number] => [(lon - b.path[0][0]) * 111.32 * Math.cos(lat0 * RAD), (lat - lat0) * 110.6];
    const fromKm = (x: number, y: number): [number, number] => [b.path[0][0] + x / (111.32 * Math.cos(lat0 * RAD)), lat0 + y / 110.6];
    const srcAxis = catmull(b.path.map(toKm), (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]) / 8);
    const S = frames(srcAxis, 70);
    const reach = Math.max(b.halfL, b.halfR) * 1.3;
    const r = Math.ceil(reach / stepKm);
    let x0 = w;
    let y0 = gh;
    let x1 = 0;
    let y1 = 0;
    const px = (x: number) => Math.round((x / cellKm - g.x0) / g.step - 0.5);
    const py = (y: number) => Math.round((y / cellKm - g.y0) / g.step - 0.5);
    for (const [x, y] of axis) {
      x0 = Math.min(x0, Math.max(0, px(x) - r));
      x1 = Math.max(x1, Math.min(w - 1, px(x) + r));
      y0 = Math.min(y0, Math.max(0, py(y) - r));
      y1 = Math.max(y1, Math.min(gh - 1, py(y) + r));
    }
    for (let j = y0; j <= y1; j++) best.fill(1e9, j * w + x0, j * w + x1 + 1);
    // the nearest point of the line, stamped every few samples
    for (let i = 0; i < axis.length; i += 2) {
      const [x, y] = axis[i];
      const ci = px(x);
      const cj = py(y);
      for (let j = Math.max(y0, cj - r); j <= Math.min(y1, cj + r); j++)
        for (let q = Math.max(x0, ci - r); q <= Math.min(x1, ci + r); q++) {
          const dx = (g.x0 + (q + 0.5) * g.step) * cellKm - x;
          const dy = (g.y0 + (j + 0.5) * g.step) * cellKm - y;
          const d2 = dx * dx + dy * dy;
          const k = j * w + q;
          if (d2 < best[k]) {
            best[k] = d2;
            near[k] = i;
          }
        }
    }
    const zScale = 2 ** b.src.z * 256;
    const ratio = S.total / Math.max(1, T.total);
    let cursor = 0;
    for (let j = y0; j <= y1; j++)
      for (let q = x0; q <= x1; q++) {
        const k = j * w + q;
        if (best[k] >= 1e9 || h[k] <= 0) continue;
        const i = near[k];
        const xk = (g.x0 + (q + 0.5) * g.step) * cellKm;
        const yk = (g.y0 + (j + 0.5) * g.step) * cellKm;
        const dx = xk - axis[i][0];
        const dy = yk - axis[i][1];
        // along the line, and to its right (y grows southward on the map)
        const s = T.cum[i] + dx * T.tx[i] + dy * T.ty[i];
        const d = -dx * T.ty[i] + dy * T.tx[i];
        const half = d > 0 ? b.halfR : b.halfL;
        // (a wide, ragged fade: a belt must not read as a stamp with an outline)
        const q2 = (Math.abs(d) / half) * (1 + 0.55 * noise.fbm(xk / (0.7 * half), yk / (0.7 * half), id * 3.1, 1, 4, 0.6));
        const across = 1 - smoothstep(0.3, 1, q2);
        if (across <= 0) continue;
        const end = Math.min(s, T.total - s) * (1 + 0.7 * noise.fbm(xk / 260, yk / 260, id * 5.7, 1, 3));
        const along = smoothstep(0, b.endKm, end);
        const wt = across * along;
        if (wt <= 0) continue;
        // the same place on the real system
        const ss = Math.max(0, Math.min(S.total, s * ratio));
        if (S.cum[cursor] > ss) cursor = 0;
        while (cursor + 1 < srcAxis.length - 1 && S.cum[cursor + 1] < ss) cursor++;
        const f = (ss - S.cum[cursor]) / Math.max(1e-6, S.cum[cursor + 1] - S.cum[cursor]);
        const bx = srcAxis[cursor][0] + (srcAxis[cursor + 1][0] - srcAxis[cursor][0]) * f;
        const by = srcAxis[cursor][1] + (srcAxis[cursor + 1][1] - srcAxis[cursor][1]) * f;
        const te = S.tx[cursor];
        const tn = S.ty[cursor];
        // right of the heading, with y growing northward here
        const off = b.mirror ? -d : d;
        const [lon, lat] = fromKm(bx + off * tn, by - off * te);
        const sx = ((lon + 180) / 360) * zScale - b.src.x0 * 256 - 0.5;
        const sy = ((1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2) * zScale - b.src.y0 * 256 - 0.5;
        const ix = Math.floor(sx);
        const iy = Math.floor(sy);
        if (ix < 0 || iy < 0 || ix + 1 >= b.src.w || iy + 1 >= b.src.h) continue;
        const tx = sx - ix;
        const ty = sy - iy;
        const at = (a: number, c: number) => b.src.data[c * b.src.w + a];
        // (the real sea is not land of ours: there the map keeps its own ground)
        if (Math.min(at(ix, iy), at(ix + 1, iy), at(ix, iy + 1), at(ix + 1, iy + 1)) <= 0) continue;
        const v = (at(ix, iy) * (1 - tx) + at(ix + 1, iy) * tx) * (1 - ty) + (at(ix, iy + 1) * (1 - tx) + at(ix + 1, iy + 1) * tx) * ty;
        const w2 = wt * wt;
        sumW[k] += w2;
        sumH[k] += w2 * v * b.heightScale;
        if (wt > top[k]) top[k] = wt;
      }
  });
  for (let k = 0; k < N; k++) {
    if (sumW[k] <= 0) continue;
    h[k] = Math.max(1, h[k] * (1 - top[k]) + (sumH[k] / sumW[k]) * top[k]);
  }
}
