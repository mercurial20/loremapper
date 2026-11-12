import { chaikin, simplifyPath } from '../core/math';
import type { Vec2 } from './types';

/*
 * The roads between a map's settlements, as people would have worn them: each town joined to the
 * few nearest, by the way that costs a traveller least. Flat ground is cheap and a climb dear, so
 * roads keep to valleys and cross a range at its passes; the sea is not crossed. A way already
 * made is cheaper than open country, so later roads run into earlier ones and leave them again
 * where their ways part: a network with junctions, not a line drawn for every pair of towns.
 */

export interface RoadLand {
  /** Size, world cells. */
  W: number;
  H: number;
  /** Ground size of a cell, km. */
  cellKm: number;
  seaLevel: number;
  heightAt(x: number, y: number): number;
}

export interface RoadNode {
  x: number;
  y: number;
  /** 0 a capital, 1 a city, 2 a town. */
  rank: number;
}

export interface Road {
  points: Vec2[];
  /** A great road, between capitals and cities. */
  major: boolean;
}

/** The grid the ways are found on is no finer than this many cells across (roads do not need the map's own cells). */
const GRID = 320;
/** How many of its nearest neighbours a settlement is joined to. */
const NEAREST = 3;
/** What a climb costs: a slope of 10 % makes the way this many times dearer than level ground. */
const CLIMB = 8;
/** A way already made costs this share of open ground. */
const WORN = 0.3;

/** A binary heap of cells by cost. */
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

/** The roads joining these settlements over this land: great roads first, then the lesser, each drawn only where no road ran yet. */
export function roadNet(land: RoadLand, nodes: RoadNode[]): Road[] {
  if (nodes.length < 2) return [];
  const step = Math.max(1, Math.ceil(Math.max(land.W, land.H) / GRID));
  const gw = Math.ceil(land.W / step);
  const gh = Math.ceil(land.H / step);
  const N = gw * gh;
  const h = new Float32Array(N);
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) h[j * gw + i] = land.heightAt((i + 0.5) * step, (j + 0.5) * step) - land.seaLevel;
  const stepM = step * land.cellKm * 1000;
  const worn = new Uint8Array(N);

  // each settlement's cell: on land (the nearest land cell, for one standing on a shore)
  const cellOf = (n: RoadNode): number => {
    const i0 = Math.max(0, Math.min(gw - 1, Math.floor(n.x / step)));
    const j0 = Math.max(0, Math.min(gh - 1, Math.floor(n.y / step)));
    for (let r = 0; r <= 3; r++)
      for (let dj = -r; dj <= r; dj++)
        for (let di = -r; di <= r; di++) {
          const i = i0 + di;
          const j = j0 + dj;
          if (i < 0 || j < 0 || i >= gw || j >= gh) continue;
          if (h[j * gw + i] > 0) return j * gw + i;
        }
    return -1;
  };
  const at = nodes.map(cellOf);

  // which to join: each to its nearest few, a pair once; the great roads (between capitals and
  // cities) found first, so the lesser run into them
  const pairs = new Map<string, { a: number; b: number; d: number; major: boolean }>();
  nodes.forEach((n, a) => {
    if (at[a] < 0) return;
    const near = nodes
      .map((m, b) => ({ b, d: Math.hypot(m.x - n.x, m.y - n.y) }))
      .filter((q) => q.b !== a && at[q.b] >= 0 && at[q.b] !== at[a])
      .sort((p, q) => p.d - q.d)
      .slice(0, NEAREST);
    for (const { b, d } of near) {
      const key = a < b ? `${a}:${b}` : `${b}:${a}`;
      if (!pairs.has(key)) pairs.set(key, { a, b, d, major: n.rank <= 1 && nodes[b].rank <= 1 });
    }
  });
  // (capitals are joined to each other's nearest too, whatever lies between: the realm's trunk roads)
  const capitals = nodes.map((_, i) => i).filter((i) => nodes[i].rank === 0 && at[i] >= 0);
  for (const a of capitals) {
    let best = -1;
    let bd = Infinity;
    for (const b of capitals) {
      const d = Math.hypot(nodes[b].x - nodes[a].x, nodes[b].y - nodes[a].y);
      if (b !== a && d < bd) {
        bd = d;
        best = b;
      }
    }
    if (best < 0) continue;
    const key = a < best ? `${a}:${best}` : `${best}:${a}`;
    if (!pairs.has(key)) pairs.set(key, { a, b: best, d: bd, major: true });
  }
  const order = [...pairs.values()].sort((p, q) => Number(q.major) - Number(p.major) || p.d - q.d);

  const cost = new Float32Array(N);
  const from = new Int32Array(N);
  const seen = new Int32Array(N);
  let stamp = 0;
  const DI = [1, -1, 0, 0, 1, 1, -1, -1];
  const DJ = [0, 0, 1, -1, 1, -1, 1, -1];
  /** The cheapest way from cell a to cell b, as cells from a to b; null if the sea parts them. */
  const way = (a: number, b: number): number[] | null => {
    stamp++;
    const bi = b % gw;
    const bj = (b / gw) | 0;
    const heap = new Heap();
    cost[a] = 0;
    seen[a] = stamp;
    from[a] = -1;
    heap.push(0, a);
    // (not looked for further than a few times the straight way: over the sea there is none)
    const limit = 6 * (Math.hypot((a % gw) - bi, ((a / gw) | 0) - bj) + 8);
    while (heap.size) {
      const k = heap.pop();
      if (k === b) {
        const cells: number[] = [];
        for (let c = b; c >= 0; c = from[c]) cells.push(c);
        return cells.reverse();
      }
      const i = k % gw;
      const j = (k / gw) | 0;
      for (let q = 0; q < 8; q++) {
        const ni = i + DI[q];
        const nj = j + DJ[q];
        if (ni < 0 || nj < 0 || ni >= gw || nj >= gh) continue;
        const n = nj * gw + ni;
        if (h[n] <= 0) continue;
        const len = q < 4 ? 1 : Math.SQRT2;
        const slope = Math.abs(h[n] - h[k]) / (len * stepM);
        const c = cost[k] + len * (1 + CLIMB * 10 * slope) * (worn[n] && worn[k] ? WORN : 1);
        if (c > limit) continue;
        if (seen[n] === stamp && cost[n] <= c) continue;
        seen[n] = stamp;
        cost[n] = c;
        from[n] = k;
        // (the straight way left, on worn ground at its cheapest, never overrates what is left)
        heap.push(c + WORN * Math.hypot(ni - bi, nj - bj), n);
      }
    }
    return null;
  };

  const roads: Road[] = [];
  const point = (c: number): Vec2 => [((c % gw) + 0.5) * step, (((c / gw) | 0) + 0.5) * step];
  for (const p of order) {
    const cells = way(at[p.a], at[p.b]);
    if (!cells) continue;
    // drawn where no road ran yet: from where it leaves one to where it meets one again
    let run: number[] = [];
    const end = () => {
      if (run.length >= 2) roads.push({ points: simplifyPath(chaikin(run.map(point), 2), 0.35 * step), major: p.major });
      run = [];
    };
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      const onRoad = worn[c] === 1;
      if (!onRoad) {
        // (starting from the road it leaves)
        if (!run.length && i > 0) run.push(cells[i - 1]);
        run.push(c);
      } else if (run.length) {
        run.push(c);
        end();
      }
    }
    end();
    for (const c of cells) worn[c] = 1;
  }
  return roads;
}
