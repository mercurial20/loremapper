import { CostHeap } from '../../core/heap';
import { hash2 } from '../../core/math';
import type { Grid } from './grid';

interface Link {
  a: number;
  b: number;
  cost: number;
  from: number;
  to: number;
}

export function adjacent(g: Grid, k: number, visit: (next: number, len: number) => void) {
  const x = k % g.nx;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    if ((!i && !j) || x + i < 0 || x + i >= g.nx) continue;
    const q = k + i + g.nx * j;
    if (q >= 0 && q < g.nx * g.ny) visit(q, (i && j ? Math.SQRT2 : 1) * g.step);
  }
}

/** All destinations advance together. Where their fronts meet we have the
 * cheapest connection, including both approaches, between the two markets.
 * This needs one search for a thousand villages instead of a thousand searches. */
export function network(g: Grid, centres: number[], cost: (a: number, b: number, metres: number) => number,
  loops: number, seed: number, take: (path: number[], a: number, b: number) => void) {
  if (centres.length < 2) return;
  const n = g.nx * g.ny;
  const d = new Float64Array(n).fill(Infinity);
  const owner = new Int32Array(n).fill(-1);
  const back = new Int32Array(n).fill(-1);
  const seen = new Uint8Array(n);
  const heap = new CostHeap();
  const links = new Map<number, Link>();
  for (const k of centres) {
    d[k] = 0;
    owner[k] = k;
    heap.push(0, k);
  }
  while (heap.size) {
    const k = heap.pop();
    if (seen[k]) continue;
    seen[k] = 1;
    adjacent(g, k, (q, len) => {
      if (seen[q] && owner[q] === owner[k]) return;
      const travel = cost(k, q, len);
      if (!Number.isFinite(travel)) return;
      const v = d[k] + travel;
      if (seen[q]) {
        const a = owner[k], b = owner[q];
        const key = Math.min(a, b) * n + Math.max(a, b);
        const price = v + d[q];
        if (price < (links.get(key)?.cost ?? Infinity)) links.set(key, { a, b, cost: price, from: k, to: q });
      } else if (v < d[q]) {
        back[q] = k;
        owner[q] = owner[k];
        d[q] = v;
        heap.push(v, q);
      }
    });
  }
  const roots = new Map<number, number>();
  const root = (k: number): number => {
    let r = k;
    while (roots.has(r)) r = roots.get(r)!;
    if (r !== k) roots.set(k, r);
    return r;
  };
  const path = (k: number) => {
    const p: number[] = [];
    for (; k >= 0; k = back[k]) p.push(k);
    return p;
  };
  for (const link of [...links.values()].sort((a, b) => a.cost - b.cost)) {
    const a = root(link.a), b = root(link.b);
    if (a === b && hash2(link.a + seed, link.b) >= loops) continue;
    if (a !== b) roots.set(a, b);
    take([...path(link.from).reverse(), ...path(link.to)], link.a, link.b);
  }
}
