import { simplifyPath } from '../core/math';
import type { Vec2 } from './types';

/** What a border drawn from point to point keeps to between the points. */
export type BorderFollow = 'free' | 'ridge' | 'river';

export interface RouteLand {
  w: number;
  h: number;
  seaLevel: number;
  heightAt(x: number, y: number): number;
}

class Heap {
  private k: number[] = [];
  private v: number[] = [];
  get size() {
    return this.k.length;
  }
  push(key: number, val: number) {
    const { k, v } = this;
    let i = k.length;
    k.push(key);
    v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p];
      v[i] = v[p];
      i = p;
    }
    k[i] = key;
    v[i] = val;
  }
  pop(): number {
    const { k, v } = this;
    const top = v[0];
    const key = k.pop()!;
    const val = v.pop()!;
    const n = k.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= key) break;
        k[i] = k[c];
        v[i] = v[c];
        i = c;
      }
      k[i] = key;
      v[i] = val;
    }
    return top;
  }
}

/**
 * The way from `a` to `b` that a border would take: along the crests of the high ground between
 * them (a watershed), or down the rivers. `rivers` are their courses as drawn. The cheapest way
 * over a grid laid on the land around the two points; it keeps off the sea and does not stray
 * far from the straight line. Both ends are kept as given.
 */
export function routeBorder(land: RouteLand, a: Vec2, b: Vec2, follow: Exclude<BorderFollow, 'free'>, rivers: Vec2[][] = []): Vec2[] {
  const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (dist < 4) return [a, b];
  const reach = Math.max(8, 0.45 * dist);
  const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) - reach));
  const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - reach));
  const x1 = Math.min(land.w - 1, Math.ceil(Math.max(a[0], b[0]) + reach));
  const y1 = Math.min(land.h - 1, Math.ceil(Math.max(a[1], b[1]) + reach));
  // a grid of at most some 60 thousand points, whatever the distance
  const step = Math.max(1, Math.ceil(Math.sqrt(((x1 - x0 + 1) * (y1 - y0 + 1)) / 60000)));
  const gw = Math.floor((x1 - x0) / step) + 1;
  const gh = Math.floor((y1 - y0) / step) + 1;
  const n = gw * gh;
  const hgt = new Float32Array(n);
  let top = -Infinity;
  let low = Infinity;
  for (let j = 0; j < gh; j++)
    for (let i = 0; i < gw; i++) {
      const v = land.heightAt(x0 + i * step + 0.5, y0 + j * step + 0.5);
      hgt[j * gw + i] = v;
      if (v > top) top = v;
      if (v >= land.seaLevel && v < low) low = v;
    }
  if (low > top) low = top;
  const span = Math.max(1, top - low);
  // rivers on the grid: 1 on a river, less beside it
  const wet = new Float32Array(n);
  if (follow === 'river')
    for (const r of rivers)
      for (let k = 1; k < r.length; k++) {
        const [px, py] = r[k - 1];
        const [qx, qy] = r[k];
        const m = Math.max(1, Math.ceil(Math.hypot(qx - px, qy - py) / (step * 0.5)));
        for (let s = 0; s <= m; s++) {
          const i = Math.round((px + ((qx - px) * s) / m - x0) / step);
          const j = Math.round((py + ((qy - py) * s) / m - y0) / step);
          if (i >= 0 && j >= 0 && i < gw && j < gh) wet[j * gw + i] = 1;
        }
      }
  const ux = (b[0] - a[0]) / dist;
  const uy = (b[1] - a[1]) / dist;
  const cost = new Float32Array(n);
  for (let j = 0; j < gh; j++)
    for (let i = 0; i < gw; i++) {
      const k = j * gw + i;
      const v = hgt[k];
      const hn = Math.min(1, Math.max(0, (v - low) / span));
      let c = follow === 'ridge' ? 0.015 + (1 - hn) ** 3 : wet[k] ? 0.02 : 1;
      if (v < land.seaLevel) c += 4;
      // away from the straight line costs more
      const wx = x0 + i * step - a[0];
      const wy = y0 + j * step - a[1];
      const off = Math.abs(wx * uy - wy * ux) / reach;
      cost[k] = c * (1 + 2 * off * off);
    }
  const node = (p: Vec2) => Math.min(gh - 1, Math.max(0, Math.round((p[1] - y0) / step))) * gw + Math.min(gw - 1, Math.max(0, Math.round((p[0] - x0) / step)));
  const from = node(a);
  const to = node(b);
  const best = new Float32Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const heap = new Heap();
  best[from] = 0;
  heap.push(0, from);
  const done = new Uint8Array(n);
  while (heap.size) {
    const k = heap.pop();
    if (done[k]) continue;
    done[k] = 1;
    if (k === to) break;
    const i = k % gw;
    const j = (k - i) / gw;
    for (let oy = -1; oy <= 1; oy++)
      for (let ox = -1; ox <= 1; ox++) {
        if (!ox && !oy) continue;
        const ni = i + ox;
        const nj = j + oy;
        if (ni < 0 || nj < 0 || ni >= gw || nj >= gh) continue;
        const m = nj * gw + ni;
        if (done[m]) continue;
        const d = best[k] + ((cost[k] + cost[m]) / 2) * (ox && oy ? Math.SQRT2 : 1);
        if (d < best[m]) {
          best[m] = d;
          prev[m] = k;
          heap.push(d, m);
        }
      }
  }
  if (prev[to] < 0 && to !== from) return [a, b];
  const way: Vec2[] = [];
  for (let k = to; k >= 0; k = prev[k]) way.push([x0 + (k % gw) * step, y0 + Math.floor(k / gw) * step]);
  way.reverse();
  // the grid's little steps smoothed away; the ends as they were given
  const mid = simplifyPath(way, step * 0.9).slice(1, -1);
  return [a, ...mid, b];
}

/** A border through `points`, each stretch between two of them routed. */
export function routeThrough(land: RouteLand, points: Vec2[], follow: BorderFollow, rivers: Vec2[][] = []): Vec2[] {
  if (follow === 'free' || points.length < 2) return points;
  const out: Vec2[] = [points[0]];
  for (let i = 1; i < points.length; i++) out.push(...routeBorder(land, points[i - 1], points[i], follow, rivers).slice(1));
  return out;
}
