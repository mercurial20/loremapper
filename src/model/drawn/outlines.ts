import type { Pt } from './types';

/**
 * The rings between the points of a lattice where `v` is above nought and those where it is not,
 * drawn through the sides of its squares where `v` would be nought: each closed, what is within
 * on its right hand. All beyond the lattice counts as without. In steps of the lattice.
 */
export function outlines(nx: number, ny: number, v: (k: number) => number): Pt[][] {
  const of = (i: number, j: number) => (i < 0 || j < 0 || i >= nx || j >= ny ? -1 : v(j * nx + i));
  const wide = nx + 3;
  // (a side of a square: from its point to the one east of it, or south)
  const side = (i: number, j: number, south: 0 | 1) => ((j + 1) * wide + i + 1) * 2 + south;
  const next = new Map<number, number>();
  const at = (key: number): Pt => {
    const south = key & 1;
    const p = (key - south) / 2;
    const i = (p % wide) - 1;
    const j = Math.floor(p / wide) - 1;
    const a = of(i, j);
    const b = south ? of(i, j + 1) : of(i + 1, j);
    const t = a / (a - b);
    return south ? [i, j + t] : [i + t, j];
  };
  for (let j = -1; j < ny; j++)
    for (let i = -1; i < nx; i++) {
      const c = [of(i, j) > 0, of(i + 1, j) > 0, of(i + 1, j + 1) > 0, of(i, j + 1) > 0];
      const n = Number(c[0]) + Number(c[1]) + Number(c[2]) + Number(c[3]);
      if (!n || n === 4) continue;
      const sides = [side(i, j, 0), side(i + 1, j, 1), side(i, j + 1, 0), side(i, j, 1)];
      // (along a side from a corner outside to one inside the shore comes in, from one inside to one outside it goes out)
      const ins: number[] = [];
      const outs: number[] = [];
      for (let s = 0; s < 4; s++) if (c[s] !== c[(s + 1) % 4]) (c[s] ? outs : ins).push(s);
      for (const a of ins) {
        // (where four shores meet, each corner inside is cut off by itself)
        const b = outs.length === 1 ? outs[0] : outs.find((o) => o === (a + 1) % 4)!;
        next.set(sides[a], sides[b]);
      }
    }
  const rings: Pt[][] = [];
  while (next.size) {
    const ring: Pt[] = [];
    for (let k: number | undefined = next.keys().next().value; k !== undefined && next.has(k); ) {
      ring.push(at(k));
      const n: number = next.get(k)!;
      next.delete(k);
      k = n;
    }
    if (ring.length > 2) rings.push(ring);
  }
  return rings;
}

/** The area a ring of `outlines` holds: below nought for the hole in a thing. */
export const ringArea = (r: Pt[]) => r.reduce((a, [x, y], i) => a + r[(i + 1) % r.length][0] * y - x * r[(i + 1) % r.length][1], 0) / 2;
