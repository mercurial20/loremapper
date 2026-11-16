import type { Geo } from '../core/geo';
import type { Vec2 } from '../model/types';
import { distToSegment } from '../core/math';

/** Intersection of the interiors; common endpoints at confluences are allowed. */
export function segmentCrossing(a: Vec2, b: Vec2, c: Vec2, d: Vec2): { t: number; u: number; at: Vec2 } | null {
  const x = b[0] - a[0], y = b[1] - a[1];
  const dx = d[0] - c[0], dy = d[1] - c[1];
  const det = x * dy - y * dx;
  if (Math.abs(det) < 1e-12) return null;
  const cx = c[0] - a[0], cy = c[1] - a[1];
  const t = (cx * dy - cy * dx) / det;
  const u = (cx * y - cy * x) / det;
  if (t <= 1e-8 || t >= 1 - 1e-8 || u <= 1e-8 || u >= 1 - 1e-8) return null;
  return { t, u, at: [a[0] + t * x, a[1] + t * y] };
}

interface Segment<T> { a: Vec2; b: Vec2; value: T }

/** Spatial lookup of actual river segments, including segments across the planet seam. */
export class RiverSegments<T> {
  private bins = new Map<string, Segment<T>[]>();
  private geo: Pick<Geo, 'wraps' | 'W'>;
  private cell: number;
  constructor(geo: Pick<Geo, 'wraps' | 'W'>, cell = 4) { this.geo = geo; this.cell = cell; }

  private keys(a: Vec2, b: Vec2): string[] {
    const out: string[] = [];
    for (let y = Math.floor(Math.min(a[1], b[1]) / this.cell); y <= Math.floor(Math.max(a[1], b[1]) / this.cell); y++)
      for (let x = Math.floor(Math.min(a[0], b[0]) / this.cell); x <= Math.floor(Math.max(a[0], b[0]) / this.cell); x++) out.push(`${x},${y}`);
    return out;
  }

  add(a: Vec2, b: Vec2, value: T) {
    const shift = this.geo.wraps ? -Math.floor((a[0] + b[0]) / (2 * this.geo.W)) * this.geo.W : 0;
    const segment = { a: [a[0] + shift, a[1]] as Vec2, b: [b[0] + shift, b[1]] as Vec2, value };
    for (const key of this.keys(segment.a, segment.b)) {
      const bin = this.bins.get(key);
      if (bin) bin.push(segment);
      else this.bins.set(key, [segment]);
    }
  }

  /** Within a distance of the actual segments, including the planet seam. */
  near(p: Vec2, distance: number): boolean {
    const base = this.geo.wraps ? -Math.floor(p[0] / this.geo.W) * this.geo.W : 0;
    for (const shift of this.geo.wraps ? [base - this.geo.W, base, base + this.geo.W] : [0]) {
      const x = p[0] + shift, y = p[1];
      for (const key of this.keys([x - distance, y - distance], [x + distance, y + distance]))
        for (const s of this.bins.get(key) ?? []) if (distToSegment(x, y, ...s.a, ...s.b) < distance) return true;
    }
    return false;
  }

  first(a: Vec2, b: Vec2, include: (value: T) => boolean = () => true) {
    let best: { t: number; u: number; at: Vec2; value: T } | null = null;
    const base = this.geo.wraps ? -Math.floor((a[0] + b[0]) / (2 * this.geo.W)) * this.geo.W : 0;
    for (const shift of this.geo.wraps ? [base - this.geo.W, base, base + this.geo.W] : [0]) {
      const aa: Vec2 = [a[0] + shift, a[1]], bb: Vec2 = [b[0] + shift, b[1]];
      const seen = new Set<Segment<T>>();
      for (const key of this.keys(aa, bb)) for (const s of this.bins.get(key) ?? []) {
        if (seen.has(s) || !include(s.value)) continue;
        seen.add(s);
        const hit = segmentCrossing(aa, bb, s.a, s.b);
        if (hit && (!best || hit.t < best.t)) best = { ...hit, at: [hit.at[0] - shift, hit.at[1]], value: s.value };
      }
    }
    return best;
  }
}

/** First crossing along a course; adjacent segments share a node and are not crossings. */
export function selfCrossing(points: Vec2[], geo: Pick<Geo, 'wraps' | 'W'>) {
  const segments = new RiverSegments<number>(geo);
  for (let i = 1; i < points.length; i++) {
    const hit = segments.first(points[i - 1], points[i], (j) => j < i - 1);
    if (hit) return { ...hit, from: hit.value - 1, to: i - 1 };
    segments.add(points[i - 1], points[i], i);
  }
  return null;
}
