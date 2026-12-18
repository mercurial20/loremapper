import { aroundDoc, onSheet } from './around';
import { groundField, type Lattice } from './fields';
import type { RegionKind } from './regions';
import type { Box, DrawnDoc, Pt } from './types';

/*
 * Every land and every water of a drawn map, as a world's map lists its lands and seas: each
 * found once on a lattice over the whole map, as coarsely as the map's land share is measured
 * (see pointInfo.ts), so a pond smaller than a step of it is not listed. Rivers neither join two
 * waters nor part a land in two. A planet's sheet has no west and east side: what goes over its
 * seam is one, and what goes all the way round it is its ocean, or its one land.
 */

export interface Land {
  kind: RegionKind;
  water: boolean;
  /** Square metres (a planet's on the sphere). */
  area: number;
  /** A point well within it, by which it is picked and named. */
  at: Pt;
  box: Box;
  /** The name that stands in it: the first label of its look (a water's or a land's) on its ground. */
  name: string | null;
}

/** Points across the whole map. */
const ACROSS = 360;

export function landsOf(doc: DrawnDoc): Land[] {
  const round = doc.kind === 'planet';
  const step = Math.max(doc.w, doc.h) / ACROSS;
  const g: Lattice = { x0: step / 2, y0: step / 2, step, nx: Math.max(1, Math.round(doc.w / step)), ny: Math.max(1, Math.round(doc.h / step)) };
  const { nx, ny } = g;
  const f = groundField(round ? aroundDoc(doc) : doc, g, { reach: step * 2, riverFrom: Infinity });
  const water = (k: number) => f[k] <= 0;
  // ---- the lattice told into its pieces, each of one ground
  const of = new Int32Array(nx * ny).fill(-1);
  const pieces: { water: boolean; cells: number[]; edge: boolean; cols: Set<number> }[] = [];
  for (let start = 0; start < nx * ny; start++) {
    if (of[start] >= 0) continue;
    const id = pieces.length;
    const w = water(start);
    const piece = { water: w, cells: [] as number[], edge: false, cols: new Set<number>() };
    const stack = [start];
    of[start] = id;
    while (stack.length) {
      const k = stack.pop()!;
      piece.cells.push(k);
      const i = k % nx;
      const j = (k - i) / nx;
      piece.cols.add(i);
      if ((!round && (i === 0 || i === nx - 1)) || j === 0 || j === ny - 1) piece.edge = true;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        let a = i + di;
        const b = j + dj;
        if (b < 0 || b >= ny) continue;
        if (a < 0 || a >= nx) {
          if (!round) continue;
          a = (a + nx) % nx;
        }
        const n = b * nx + a;
        if (of[n] < 0 && water(n) === w) {
          of[n] = id;
          stack.push(n);
        }
      }
    }
    pieces.push(piece);
  }
  // ---- each piece measured, and a point found well within it
  const cellArea = (j: number) => (round ? (doc.w * doc.w) / Math.PI / (nx * ny) / (2 / Math.PI) * Math.cos(((g.y0 + j * step) / doc.h - 0.5) * Math.PI) : step * step);
  const lands: Land[] = pieces.map((p, id) => {
    let area = 0;
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const k of p.cells) {
      const i = k % nx;
      const j = (k - i) / nx;
      area += cellArea(j);
      const [x, y] = [g.x0 + i * step, g.y0 + j * step];
      [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
    }
    // (the cell farthest within: each cell's steps to the nearest of another ground, a few rounds of it are enough)
    const at = deepest(p.cells, of, id, nx, ny, round);
    const ai = at % nx;
    const goesRound = round && p.cols.size === nx;
    const edge = p.edge || goesRound;
    return {
      kind: p.water ? (edge ? 'sea' : 'lake') : edge ? 'land' : 'island',
      water: p.water,
      area,
      at: [g.x0 + ai * step, g.y0 + ((at - ai) / nx) * step],
      box: { x0: x0 - step / 2, y0: y0 - step / 2, x1: x1 + step / 2, y1: y1 + step / 2 },
      name: null,
    };
  });
  // ---- the names: a land's on land, a water's on water
  for (const l of Object.values(doc.labels)) {
    if (l.look !== 'land' && l.look !== 'water') continue;
    const i = Math.floor((onSheet(doc, l.x) - g.x0) / step + 0.5);
    const j = Math.floor((l.y - g.y0) / step + 0.5);
    if (i < 0 || j < 0 || i >= nx || j >= ny) continue;
    const land = lands[of[j * nx + i]];
    if (land.water === (l.look === 'water') && land.name === null) land.name = l.text;
  }
  return lands.sort((a, b) => b.area - a.area);
}

/** The cell of a piece farthest from its other ground, in steps (of up to so many). */
const DEEP = 12;
function deepest(cells: number[], of: Int32Array, id: number, nx: number, ny: number, round: boolean): number {
  const depth = new Map<number, number>();
  let front = cells.filter((k) => {
    const i = k % nx;
    const j = (k - i) / nx;
    const near = [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]].some(([a, b]) => {
      if (b < 0 || b >= ny) return true;
      if (a < 0 || a >= nx) {
        if (!round) return true;
        a = (a + nx) % nx;
      }
      return of[b * nx + a] !== id;
    });
    if (near) depth.set(k, 0);
    return near;
  });
  let best = front[0] ?? cells[0];
  for (let d = 1; d <= DEEP && front.length; d++) {
    const next: number[] = [];
    for (const k of front) {
      const i = k % nx;
      const j = (k - i) / nx;
      for (const [a0, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
        if (b < 0 || b >= ny) continue;
        const a = round ? (a0 + nx) % nx : a0;
        if (a < 0 || a >= nx) continue;
        const n = b * nx + a;
        if (of[n] !== id || depth.has(n)) continue;
        depth.set(n, d);
        next.push(n);
        best = n;
      }
    }
    front = next;
  }
  return best;
}
