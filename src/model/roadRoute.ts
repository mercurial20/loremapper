/*
 * A road's way between two places over the land: the cheapest way step by step over a lattice
 * of points, where a step costs its length, more the steeper it climbs, much more through water
 * (a road keeps to dry land, and crosses a river only where going round costs more than a
 * bridge). As roads are led: round the hill, along the valley, to the ford.
 */

export interface RouteLand {
  /** The height of the ground at a point, metres. */
  heightAt(x: number, y: number): number;
  /** What a point is: dry land, a river (crossed by a bridge), or open water (not crossed). */
  waterAt(x: number, y: number): 'dry' | 'river' | 'open';
  /** Metres to one unit of x and of y. */
  mx: number;
  my: number;
}

/** A step up a slope costs its length times one and this times the slope squared (a climb of one in five: half as much again... and steeper, soon not worth it). */
const SLOPE_COST = 60;
/** What crossing a river adds to a step, metres of level road; open water is not crossed at all. */
const BRIDGE_M = 600;

/**
 * The way from one point to another over a lattice of `step` units a side, within `margin` steps
 * of the box about them. Returns the points passed, the ends themselves first and last; null: no
 * way on dry land.
 */
export function routeRoad(land: RouteLand, from: [number, number], to: [number, number], step: number, margin = 24): [number, number][] | null {
  const x0 = Math.min(from[0], to[0]) - margin * step;
  const y0 = Math.min(from[1], to[1]) - margin * step;
  const W = Math.ceil((Math.abs(to[0] - from[0]) + 2 * margin * step) / step) + 1;
  const H = Math.ceil((Math.abs(to[1] - from[1]) + 2 * margin * step) / step) + 1;
  if (W * H > 400000) return null;
  const node = (p: [number, number]) => Math.round((p[1] - y0) / step) * W + Math.round((p[0] - x0) / step);
  const start = node(from);
  const goal = node(to);
  const px = (k: number) => x0 + (k % W) * step;
  const py = (k: number) => y0 + Math.floor(k / W) * step;
  const cost = new Float64Array(W * H).fill(Infinity);
  const prev = new Int32Array(W * H).fill(-1);
  const height = new Float32Array(W * H).fill(NaN);
  const h = (k: number) => (Number.isNaN(height[k]) ? (height[k] = land.heightAt(px(k), py(k))) : height[k]);
  const far = (k: number) => Math.hypot((px(k) - px(goal)) * land.mx, (py(k) - py(goal)) * land.my);
  // (the open points, the nearest first: a heap of [the cost so far and the way still to go, the point])
  const heap: [number, number][] = [[far(start), start]];
  cost[start] = 0;
  const push = (e: [number, number]) => {
    let i = heap.push(e) - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = (): [number, number] => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  /**
   * What water a step from one point to the next goes through: asked along the step and not at
   * its end alone, for a river narrower than a step lies between the lattice's points, and a
   * road that did not see it there took it for dry land.
   */
  const waterOn = (k: number, n: number): 'dry' | 'river' | 'open' => {
    let worst: 'dry' | 'river' = 'dry';
    for (const f of [0.25, 0.5, 0.75, 1]) {
      if (f === 1 && n === goal) continue;
      const water = land.waterAt(px(k) + (px(n) - px(k)) * f, py(k) + (py(n) - py(k)) * f);
      if (water === 'open') return 'open';
      if (water === 'river') worst = 'river';
    }
    return worst;
  };
  while (heap.length) {
    const [, k] = pop();
    if (k === goal) break;
    const kx = k % W;
    const ky = Math.floor(k / W);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if ((!dx && !dy) || kx + dx < 0 || ky + dy < 0 || kx + dx >= W || ky + dy >= H) continue;
        const n = k + dy * W + dx;
        const water = waterOn(k, n);
        if (water === 'open') continue;
        const len = Math.hypot(dx * step * land.mx, dy * step * land.my);
        const slope = (h(n) - h(k)) / len;
        const c = cost[k] + len * (1 + SLOPE_COST * slope * slope) + (water === 'river' ? BRIDGE_M : 0);
        if (c >= cost[n]) continue;
        cost[n] = c;
        prev[n] = k;
        push([c + far(n), n]);
      }
  }
  if (prev[goal] < 0) return null;
  const way: [number, number][] = [to];
  for (let k = prev[goal]; k >= 0 && k !== start; k = prev[k]) way.push([px(k), py(k)]);
  way.push(from);
  return way.reverse();
}
