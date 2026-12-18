import { nearestTurn } from './around';
import type { DrawnDoc, Pt } from './types';

/*
 * Distances over a drawn map, as the Distance tool tells them: straight on a flat map; on a
 * planet along the great circle, its sheet going once round it from west to east and from pole to
 * pole (so its radius is its breadth over two pi).
 */

type Sheet = Pick<DrawnDoc, 'kind' | 'w' | 'h'>;

/** Where a point of a planet's sheet is on the sphere: longitude and latitude, radians. */
const angles = (d: Sheet, [x, y]: Pt): [number, number] => [(x / d.w) * 2 * Math.PI, Math.PI / 2 - (y / d.h) * Math.PI];

/** A planet's radius, metres. */
export const radiusOf = (d: Pick<DrawnDoc, 'w'>) => d.w / (2 * Math.PI);

/** Latitude and longitude of a point of a planet's sheet, degrees: north and east above nought. */
export function latLonOf(d: Sheet, x: number, y: number): { lat: number; lon: number } {
  const lon = (((x / d.w) * 360 + 180) % 360 + 360) % 360 - 180;
  return { lat: 90 - (y / d.h) * 180, lon };
}

/** How far two points are apart, metres. */
export function distanceOf(d: Sheet, a: Pt, b: Pt): number {
  if (d.kind !== 'planet') return Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [l1, f1] = angles(d, a);
  const [l2, f2] = angles(d, b);
  const h = Math.sin((f2 - f1) / 2) ** 2 + Math.cos(f1) * Math.cos(f2) * Math.sin((l2 - l1) / 2) ** 2;
  return 2 * radiusOf(d) * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The way between two points to be drawn by: a flat map's straight line; a planet's great circle in `n` pieces, each point told at the turn nearest the one before. */
export function wayOf(d: Sheet, a: Pt, b: Pt, n = 48): Pt[] {
  if (d.kind !== 'planet') return [a, b];
  const [l1, f1] = angles(d, a);
  const [l2, f2] = angles(d, b);
  const p = [Math.cos(f1) * Math.cos(l1), Math.cos(f1) * Math.sin(l1), Math.sin(f1)];
  const q = [Math.cos(f2) * Math.cos(l2), Math.cos(f2) * Math.sin(l2), Math.sin(f2)];
  const w = Math.acos(Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2])));
  if (w < 1e-9) return [a, b];
  const out: Pt[] = [a];
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const ka = Math.sin((1 - t) * w) / Math.sin(w);
    const kb = Math.sin(t * w) / Math.sin(w);
    const [x, y, z] = [ka * p[0] + kb * q[0], ka * p[1] + kb * q[1], ka * p[2] + kb * q[2]];
    const lon = Math.atan2(y, x);
    const lat = Math.asin(Math.max(-1, Math.min(1, z)));
    const at: Pt = [(lon / (2 * Math.PI)) * d.w, ((Math.PI / 2 - lat) / Math.PI) * d.h];
    out.push([nearestTurn(d, at[0], out[out.length - 1][0]), at[1]]);
  }
  return out;
}

/** A measured line: each piece's length and where the way between its ends runs, and the whole length; metres. */
export function measured(d: Sheet, pts: Pt[]): { pieces: { len: number; way: Pt[] }[]; total: number } {
  const pieces = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const len = distanceOf(d, pts[i - 1], pts[i]);
    total += len;
    pieces.push({ len, way: wayOf(d, pts[i - 1], pts[i]) });
  }
  return { pieces, total };
}
