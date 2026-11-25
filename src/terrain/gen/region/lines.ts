import type { Grid } from '../grid';

/*
 * What the regional generator draws with: polygons and lines given in fractions of the map, and
 * a blur of a grid.
 */

/** A point on the map as fractions of its width and height: [0, 0] top left, [1, 1] bottom right. */
export type MapPoint = [u: number, v: number];

/** Point in polygon. */
export function insidePoly(poly: MapPoint[], u: number, v: number): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ui, vi] = poly[i];
    const [uj, vj] = poly[j];
    if (vi > v !== vj > v && u < ((uj - ui) * (v - vi)) / (vj - vi) + ui) c = !c;
  }
  return c;
}

/** A hand-drawn line made to wander: subdivided, each point off the line by noise. */
export function wobbleLine(pts: MapPoint[], cellKm: number, g: Grid, ampKm: number, noiseAt: (xKm: number, yKm: number, z: number) => number): MapPoint[] {
  const Wkm = g.W * cellKm;
  const Hkm = g.H * cellKm;
  const out: MapPoint[] = [];
  for (let i = 1; i < pts.length; i++) {
    const ax = pts[i - 1][0] * Wkm;
    const ay = pts[i - 1][1] * Hkm;
    const bx = pts[i][0] * Wkm;
    const by = pts[i][1] * Hkm;
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 20));
    for (let s = i === 1 ? 0 : 1; s <= n; s++) {
      const x = ax + ((bx - ax) * s) / n;
      const y = ay + ((by - ay) * s) / n;
      out.push([(x + ampKm * noiseAt(x, y, 121.3)) / Wkm, (y + ampKm * noiseAt(x, y, 123.9)) / Hkm]);
    }
  }
  return out;
}

/** Stamp a polyline across a grid: for each cell within reach, its distance (km) and how far along the line it lies (0 … 1). */
export function stampLine(pts: MapPoint[], g: Grid, cellKm: number, reachKm: number, visit: (k: number, dKm: number, t: number) => void) {
  const Wkm = g.W * cellKm;
  const Hkm = g.H * cellKm;
  const km = pts.map(([u, v]) => [u * Wkm, v * Hkm]);
  let total = 0;
  for (let i = 1; i < km.length; i++) total += Math.hypot(km[i][0] - km[i - 1][0], km[i][1] - km[i - 1][1]);
  const stepKm = cellKm * g.step;
  const r = Math.ceil(reachKm / stepKm) + 1;
  let run = 0;
  for (let i = 1; i < km.length; i++) {
    const [ax, ay] = km[i - 1];
    const [bx, by] = km[i];
    const len = Math.hypot(bx - ax, by - ay);
    const n = Math.max(1, Math.ceil(len / (0.5 * Math.max(stepKm, reachKm / 4))));
    for (let s = 0; s <= n; s++) {
      const f = s / n;
      const x = ax + (bx - ax) * f;
      const y = ay + (by - ay) * f;
      const ci = Math.round(x / stepKm - g.x0 / g.step);
      const cj = Math.round(y / stepKm - g.y0 / g.step);
      for (let j = Math.max(0, cj - r); j <= Math.min(g.h - 1, cj + r); j++)
        for (let q = Math.max(0, ci - r); q <= Math.min(g.w - 1, ci + r); q++) {
          const d = Math.hypot((q + 0.5) * stepKm - x, (j + 0.5) * stepKm - y);
          if (d <= reachKm) visit(j * g.w + q, d, (run + f * len) / Math.max(1e-6, total));
        }
    }
    run += len;
  }
}

/** Box blur in place, three passes (about a Gaussian), edges clamped. */
export function blurGrid(a: Float32Array, w: number, h: number, r: number) {
  const line = new Float32Array(Math.max(w, h));
  for (let p = 0; p < 3; p++) {
    for (let j = 0; j < h; j++) {
      let s = 0;
      for (let i = -r; i <= r; i++) s += a[j * w + Math.min(w - 1, Math.max(0, i))];
      for (let i = 0; i < w; i++) {
        line[i] = s / (2 * r + 1);
        s += a[j * w + Math.min(w - 1, i + r + 1)] - a[j * w + Math.max(0, i - r)];
      }
      a.set(line.subarray(0, w), j * w);
    }
    for (let i = 0; i < w; i++) {
      let s = 0;
      for (let j = -r; j <= r; j++) s += a[Math.min(h - 1, Math.max(0, j)) * w + i];
      for (let j = 0; j < h; j++) {
        line[j] = s / (2 * r + 1);
        s += a[Math.min(h - 1, j + r + 1) * w + i] - a[Math.max(0, j - r) * w + i];
      }
      for (let j = 0; j < h; j++) a[j * w + i] = line[j];
    }
  }
}
