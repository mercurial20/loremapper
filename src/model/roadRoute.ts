/*
 * A road's way between two places over the land: the cheapest way step by step over a lattice
 * of points, where a step costs its length, more the steeper it climbs, much more through water
 * (a road keeps to dry land, and crosses a river only where going round costs more than a
 * bridge). As roads are led: round the hill, along the valley, to the ford. And along the road
 * that is there already: a step along one costs a share of a step over open ground, so a new
 * road takes an old one for as far as their ways agree, and no two run side by side.
 */

export interface RouteLand {
  /** The height of the ground at a point, metres. */
  heightAt(x: number, y: number): number;
  /** What a point is: dry land, a river (crossed by a bridge), or open water (not crossed). */
  waterAt(x: number, y: number): 'dry' | 'river' | 'open';
  /** Whether a road runs by a point already. Without it no road is known. */
  roadAt?(x: number, y: number): boolean;
  /** Whether a point is built on: a road goes round a house. Without it nothing is. */
  builtAt?(x: number, y: number): boolean;
  /** Whether a point is ploughed: a field that is there. A road goes round a field if the way round is not much longer. Without it none is. */
  fieldAt?(x: number, y: number): boolean;
  /** Metres to one unit of x and of y. */
  mx: number;
  my: number;
}

/** A step up a slope costs its length times one and this times the slope squared (a climb of one in five: half as much again... and steeper, soon not worth it). */
const SLOPE_COST = 60;
/** What crossing a river adds to a step, metres of level road; open water is not crossed at all. */
const BRIDGE_M = 600;
/**
 * A step along a road already there costs this share of the same step over open ground (and a
 * bridge there is built already): a new road takes an old one where the way round by it is not
 * longer than the straight way by one over this, some four fifths longer.
 */
export const ROAD_EASE = 0.55;
/** What a step onto built ground adds, metres of level road: a road goes round a house if there is any way round. */
const BUILT_M = 3000;
/**
 * A step over a field costs so many times its length more than the same step over open ground:
 * a road is led round a field where the way round is not more than thrice as long as the way
 * over it, and along a road that is there through the fields before it makes a way of its own.
 */
export const FIELD_COST = 2;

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
  // (the way still to go is counted as no dearer than it can be: all of it along roads, where roads are known)
  const ease = land.roadAt ? ROAD_EASE : 1;
  const far = (k: number) => ease * Math.hypot((px(k) - px(goal)) * land.mx, (py(k) - py(goal)) * land.my);
  // (what a point is, asked once: 1 dry, 2 river, 3 open water; and +4 a road runs by it, +8 it is built on, +16 it is a field)
  const what = new Uint8Array(W * H);
  const at = (k: number): number => {
    if (what[k]) return what[k];
    const water = land.waterAt(px(k), py(k));
    return (what[k] = (water === 'open' ? 3 : water === 'river' ? 2 : 1) + (land.roadAt?.(px(k), py(k)) ? 4 : 0) + (land.builtAt?.(px(k), py(k)) ? 8 : 0) + (land.fieldAt?.(px(k), py(k)) ? 16 : 0));
  };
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
  // (what the middle of a step is, asked once: a step is weighed from either of its ends, and the two
  // diagonals of a square of the lattice cross at one middle; asked every time, the middles were
  // most of the work of leading a road. 1 dry, 2 river, 3 open water, by the middle's place on a
  // lattice twice as fine)
  const middles = new Uint8Array(4 * W * H);
  const middle = (k: number, n: number): number => {
    const i = (Math.floor(k / W) + Math.floor(n / W)) * 2 * W + (k % W) + (n % W);
    if (middles[i]) return middles[i];
    const water = land.waterAt((px(k) + px(n)) / 2, (py(k) + py(n)) / 2);
    return (middles[i] = water === 'open' ? 3 : water === 'river' ? 2 : 1);
  };
  /**
   * What water a step from one point to the next goes through: asked at its middle and not at
   * its end alone, for a river narrower than a step lies between the lattice's points, and a
   * road that did not see it there took it for dry land.
   */
  const waterOn = (k: number, n: number): 'dry' | 'river' | 'open' => {
    const end = n === goal ? 1 : at(n) & 3;
    if (end === 3) return 'open';
    const mid = middle(k, n);
    return mid === 3 ? 'open' : mid === 2 || end === 2 ? 'river' : 'dry';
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
        // (along a road that is there: a share of the cost, and its bridge is built)
        const road = (at(k) & 4) !== 0 && (at(n) & 4) !== 0;
        const c = cost[k] + (road ? ROAD_EASE * len * (1 + SLOPE_COST * slope * slope) : len * (1 + SLOPE_COST * slope * slope + (at(n) & 16 ? FIELD_COST : 0)) + (water === 'river' ? BRIDGE_M : 0) + (at(n) & 8 && n !== goal ? BUILT_M : 0));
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

/** A road sways no farther off its straight line than this, metres, and than this share of the stretch's length; its bends lie about so far apart, metres. */
const SWAY_M = 38;
const SWAY_SHARE = 0.05;
const SWAY_EVERY_M = 360;

/**
 * A way found on the lattice (routeRoad), drawn as a road is worn. The lattice knows eight
 * directions, and a way over open level ground comes out of it as a ruled line and a diagonal
 * with a corner between; a road goes straight for where it is bound. So the way is pulled taut:
 * from each of its points the road goes straight to the farthest point ahead that it can reach
 * over dry unbuilt ground at no more cost than the lattice's way there (so round a hill it
 * still goes round). Then it is let sway a little, as a road worn by feet and wheels does and a
 * ruled one does not: a long straight stretch bends some tens of metres to this side and that, its
 * ends where they were. `step`: the lattice's, map units; `rnd`: the chances of its swaying.
 */
export function wornWay(land: RouteLand, way: [number, number][], step: number, rnd: () => number): [number, number][] {
  if (way.length < 3) return way;
  const stepM = step * land.mx;
  const m = (a: [number, number], b: [number, number]) => Math.hypot((a[0] - b[0]) * land.mx, (a[1] - b[1]) * land.my);
  const open = (x: number, y: number) => land.waterAt(x, y) === 'dry' && !land.builtAt?.(x, y);
  /** What the straight line from one point to another costs; `clear`: and none where it leaves dry unbuilt ground. */
  const line = (a: [number, number], b: [number, number], clear: boolean): number => {
    const L = m(a, b);
    const n = Math.max(1, Math.ceil(L / (stepM / 2)));
    let cost = 0;
    let h0 = land.heightAt(a[0], a[1]);
    for (let k = 1; k <= n; k++) {
      const x = a[0] + ((b[0] - a[0]) * k) / n;
      const y = a[1] + ((b[1] - a[1]) * k) / n;
      if (clear && k < n && !open(x, y)) return Infinity;
      const h1 = land.heightAt(x, y);
      const slope = (h1 - h0) / (L / n);
      // (a field costs the straight line what it cost the lattice's way: pulled taut, the road does not cut the corner of a field it went round)
      cost += (L / n) * (1 + SLOPE_COST * slope * slope + (land.fieldAt?.(x, y) ? FIELD_COST : 0));
      h0 = h1;
    }
    return cost;
  };
  // ---- pulled taut
  const cost = [0];
  for (let i = 1; i < way.length; i++) cost.push(cost[i - 1] + line(way[i - 1], way[i], false));
  const taut: [number, number][] = [way[0]];
  for (let i = 0; i < way.length - 1; ) {
    let j = Math.min(way.length - 1, i + 96);
    while (j > i + 1 && line(way[i], way[j], true) > 1.03 * (cost[j] - cost[i])) j = i + Math.max(1, (j - i) >> 1);
    taut.push(way[j]);
    i = j;
  }
  // ---- and let sway: a long stretch is given points along it, each a little to one side
  const out: [number, number][] = [taut[0]];
  for (let i = 1; i < taut.length; i++) {
    const a = taut[i - 1];
    const b = taut[i];
    const L = m(a, b);
    const n = Math.round(L / Math.max(60, 2 * stepM));
    if (n >= 2) {
      const amp = Math.min(SWAY_M, SWAY_SHARE * L);
      const knots = Math.max(1, Math.round(L / SWAY_EVERY_M));
      const side = [0, ...Array.from({ length: knots - 1 }, () => rnd() * 2 - 1), 0];
      // (the line's normal, map units to a metre)
      const nx = (-(b[1] - a[1]) * land.my) / L / land.mx;
      const ny = ((b[0] - a[0]) * land.mx) / L / land.my;
      for (let k = 1; k < n; k++) {
        const f = (k / n) * knots;
        const at = Math.min(knots - 1, Math.floor(f));
        const w = (1 - Math.cos(Math.PI * (f - at))) / 2;
        const off = amp * (side[at] * (1 - w) + side[at + 1] * w);
        const x = a[0] + ((b[0] - a[0]) * k) / n;
        const y = a[1] + ((b[1] - a[1]) * k) / n;
        // (it sways over open ground: not into water or a house, nor off its line into a field)
        out.push(open(x + nx * off, y + ny * off) && (!land.fieldAt?.(x + nx * off, y + ny * off) || land.fieldAt(x, y)) ? [x + nx * off, y + ny * off] : [x, y]);
      }
    }
    out.push(b);
  }
  // (where the way could not be pulled taut it is the lattice's still, a point a step: every other of those is enough for a smooth line)
  return out.filter((p, i) => i === 0 || i === out.length - 1 || i % 2 === 0 || m(p, out[i - 1]) > 1.6 * stepM || m(p, out[i + 1]) > 1.6 * stepM);
}
