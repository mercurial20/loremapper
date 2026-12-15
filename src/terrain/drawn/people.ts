import { CostHeap } from '../../core/heap';
import { fbm, hash2, smoothstep } from '../../core/math';
import { BIOME_PACK, worldBiome } from '../../model/drawn/biomes';
import type { DrawnLine, PlaceWish, Pt } from '../../model/drawn/types';
import { ringsOf, smoothed, wayThrough, type Grid } from './grid';
import type { Land } from './land';
import type { Climate, Clothing } from './nature';
import type { Water } from './water';
import type { SketchWish } from './wish';

/*
 * Who lives on a generated map: towns by the mouths of rivers and in the bays, villages between
 * them, castles by the mountains; roads that join them, each going by the one before where it
 * can; and the realms, whose borders keep to the mountains and the great rivers.
 */

export interface Site {
  k: number;
  wish: Pick<PlaceWish, 'what' | 'size'> & Partial<Pick<PlaceWish, 'culture'>>;
  /** It stands by the sea. */
  shore: boolean;
  /** The chief town of a realm, by its number. */
  seat?: number;
}

/** Biomes that are steppe to one who plans a settlement. */
const STEPPE = new Set(BIOME_PACK.filter((b) => worldBiome(b) === 'steppe').map((b) => b.id));

/** Ground nobody builds on gladly, and ground that feeds. */
const HARSH: Record<string, number> = { lava: -3, ice: -0.5, dunes: -0.5, salt: -0.5, ash: -0.35, waste: -0.3, snow: -0.2, dust: -0.1, swamp: -0.35, mangrove: -0.4, desert: -0.25, cliffs: -0.2, basalt: -0.3, jungle: -0.15, fertile: 0.35, meadow: 0.2, geysers: 0.1, palmbeach: 0.15 };

export function sitesOf(g: Grid, wish: SketchWish, land: Land, climate: Climate, water: Water, clothes: Clothing, taken: Uint8Array, steep: Uint8Array): Site[] {
  const { nx, ny } = g;
  const long = Math.max(nx, ny);
  const count = wish.towns > 0 ? Math.round(3 + 44 * Math.pow(wish.towns, 1.35)) : 0;
  if (!count) return [];
  const score = new Float32Array(nx * ny).fill(-9);
  const cells: number[] = [];
  for (let j = 8; j < ny - 12; j++)
    for (let i = 15; i < nx - 15; i++) {
      const k = j * nx + i;
      if (land.level[k] <= 0 || land.inland[k] < 1.2 || taken[k] || water.lake[k]) continue;
      let river = 0;
      for (const q of [k, k - 1, k + 1, k - nx, k + nx]) river = Math.max(river, water.stream[q]);
      const by = land.inland[k] < 3.2 ? 1 : 0;
      const warm = climate.warm[k];
      score[k] = 0.42 * by + 0.55 * Math.sqrt(river) + (by && river > 0.12 ? 0.3 : 0) + 0.3 * smoothstep(0.12, 0.45, warm) - 0.25 * smoothstep(0.85, 1.1, warm) - 1.4 * land.ridge[k] - (steep[k] ? 1.1 : 0) + (HARSH[clothes.ids[clothes.of[k]] ?? ''] ?? 0) + 0.4 * (fbm((i / long) * 12, (j / long) * 12, wish.seed + 61, 2) - 0.5) + 0.12 * hash2(k, wish.seed);
      cells.push(k);
    }
  cells.sort((a, b) => score[b] - score[a]);
  const had: Site[] = [];
  // (the frames of two places do not lie one over the other, however small the map)
  const least = 4500 / g.step;
  const free = (k: number, gap: number) => had.every((s) => Math.hypot((s.k % nx) - (k % nx), Math.floor(s.k / nx) - Math.floor(k / nx)) > Math.max(gap, least));
  const add = (n: number, gap: number, of: (i: number) => Site['wish'], from = cells) => {
    let i = 0;
    for (const k of from) {
      if (i >= n) break;
      if (free(k, gap)) had.push({ k, wish: of(i++), shore: land.inland[k] < 3.2 });
    }
  };
  const roomy = Math.sqrt(cells.length / count);
  const great = Math.max(1, Math.round(count * 0.18));
  add(great, Math.min(long * 0.16, roomy * 1.7), (i) => ({ what: 'town', size: i || count < 12 ? 'city' : 'metropolis' }));
  // (castles on the high ground's edge, before the towns take it)
  const hilly = cells.filter((k) => land.ridge[k] > 0.004 && land.ridge[k] < 0.2).sort((a, b) => hash2(a, wish.seed + 3) - hash2(b, wish.seed + 3));
  add(Math.round(count * 0.13), roomy * 0.9, () => ({ what: 'castle', size: 'town' }), hilly);
  add(Math.round(count * 0.32), roomy * 0.85, () => ({ what: 'town', size: 'town' }));
  const anywhere = cells.filter((k) => score[k] > 0).sort((a, b) => score[b] + hash2(b, 9) - score[a] - hash2(a, 9));
  // (the herders of the steppe pitch camps, not cities: one of those was built by a settled people)
  for (const s of had) {
    const grass = STEPPE.has(clothes.ids[clothes.of[s.k]] ?? '');
    if (s.wish.what === 'town' && (s.wish.size !== 'town' || hash2(s.k, 5) < 0.5) && grass) s.wish = { ...s.wish, culture: climate.warm[s.k] > 0.66 ? 'desert' : s.shore && climate.warm[s.k] > 0.5 ? 'coast' : 'west' };
  }
  add(count - had.length, roomy * 0.6, (i) => ({ what: i % 7 === 5 ? 'monastery' : i % 7 === 3 ? 'fort' : 'village', size: 'town' }), anywhere);
  return had;
}

/** What a step over a cell costs one who walks: much over mountains, something over a river; no way over the sea. */
function stepCost(land: Land, water: Water, k: number): number {
  // (a little by chance, that no road runs as straight as the lattice)
  return land.level[k] <= 0 || water.lake[k] ? Infinity : 0.6 + 1.1 * hash2(k >> 1, 17) + 16 * land.ridge[k] + (water.stream[k] > 0 ? 1.2 + 3 * water.stream[k] : 0);
}

/** Spreads from some cells over the lattice, the nearest first, until `to` says it has come; the cell it came to, and each one's way back. */
function spread({ nx, ny }: Grid, from: number[], cost: (k: number) => number, to: (k: number, d: number) => boolean) {
  const d = new Float32Array(nx * ny).fill(Infinity);
  const back = new Int32Array(nx * ny).fill(-1);
  const heap = new CostHeap();
  for (const k of from) {
    d[k] = 0;
    heap.push(0, k);
  }
  const done = new Uint8Array(nx * ny);
  while (heap.size) {
    const k = heap.pop();
    if (done[k]) continue;
    done[k] = 1;
    if (to(k, d[k])) return { end: k, back, d };
    const i = k % nx;
    const j = (k - i) / nx;
    for (let b = -1; b <= 1; b++)
      for (let a = -1; a <= 1; a++) {
        if ((!a && !b) || i + a < 0 || j + b < 0 || i + a >= nx || j + b >= ny) continue;
        const q = k + b * nx + a;
        const v = d[k] + cost(q) * (a && b ? 1.414 : 1);
        if (v < d[q]) {
          d[q] = v;
          back[q] = k;
          heap.push(v, q);
        }
      }
  }
  return { end: -1, back, d };
}

/** Roads from each place to the nearest of those there are already, or to the place before. `at`: where each place stands. */
export function roadsOf(g: Grid, sites: Site[], land: Land, water: Water, at: Map<number, Pt>): DrawnLine[] {
  const on = new Uint8Array(g.nx * g.ny);
  const ways: number[][] = [];
  const joints = new Set<number>(sites.map((s) => s.k));
  const far = Math.max(g.nx, g.ny) * 0.55;
  for (const s of sites) {
    if (on[s.k]) continue;
    const { end, back } = spread(g, [s.k], (k) => stepCost(land, water, k), (k, d) => (on[k] > 0 && k !== s.k) || d > far);
    if (end >= 0 && on[end]) {
      const cells: number[] = [];
      for (let k = end; k >= 0; k = back[k]) cells.push(k);
      for (const k of cells) on[k] = 1;
      joints.add(end);
      if (cells.length > 1) ways.push(cells.reverse());
    }
    on[s.k] = 1;
  }
  return ways.map((cells, i) => ({ id: `w${i}`, kind: 'road' as const, pts: wayThrough(g, cells, joints, at), width: 9, wind: 0.35 }));
}

export interface Realm {
  seat: number;
  /** Cells it holds. */
  size: number;
}

/** The land parted among the chief towns: whose each cell is (-1: the open sea), and the lines between them. */
export function realmsOf(g: Grid, wish: SketchWish, sites: Site[], land: Land, water: Water): { of: Int16Array; realms: Realm[]; borders: DrawnLine[] } {
  const { nx, ny, step } = g;
  const n = nx * ny;
  const of = new Int16Array(n).fill(-1);
  const seats: Site[] = [];
  // (the greatest first, well apart)
  for (let gap = Math.max(nx, ny) * 0.32; seats.length < wish.realms && gap > 6; gap *= 0.8) for (const s of sites) if (s.wish.what === 'town' && seats.length < wish.realms && !seats.includes(s) && seats.every((q) => Math.hypot((q.k % nx) - (s.k % nx), Math.floor(q.k / nx) - Math.floor(s.k / nx)) > gap)) seats.push(s);
  if (seats.length < 2) return { of, realms: [], borders: [] };
  const { back, d } = spread(g, seats.map((s) => s.k), (k) => (land.level[k] <= 0 ? 2.4 : Math.min(30, stepCost(land, water, k) * (1 + (water.stream[k] > 0.25 ? 1.5 : 0)))), () => false);
  const order = Array.from(d.keys()).sort((a, b) => d[a] - d[b]);
  seats.forEach((s, i) => {
    of[s.k] = i;
    s.seat = i;
  });
  for (const k of order) if (of[k] < 0 && back[k] >= 0) of[k] = of[back[k]];
  const realms: Realm[] = seats.map((s) => ({ seat: s.k, size: 0 }));
  for (let k = 0; k < n; k++) if (land.level[k] > 0) realms[of[k]].size++;
  // ---- a border is told once, by the first of the two it parts, and over land only
  const borders: DrawnLine[] = [];
  const f = new Float32Array(n);
  realms.forEach((_, r) => {
    for (let k = 0; k < n; k++) f[k] = of[k] === r ? 0.5 : -0.5;
    for (const ring of ringsOf(g, smoothed(g, f, 4), 4)) {
      const keep = ring.map(([x, y]) => {
        const [i, j] = [Math.round(x / step), Math.round(y / step)];
        if (i < 1 || j < 1 || i >= nx - 1 || j >= ny - 1 || land.level[j * nx + i] <= 0) return false;
        for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) {
          const q = of[Math.max(0, Math.min(ny - 1, j + b)) * nx + Math.max(0, Math.min(nx - 1, i + a))];
          if (q !== r) return q > r;
        }
        return false;
      });
      const m = ring.length;
      const from = keep.findIndex((v, i) => v && !keep[(i + m - 1) % m]);
      if (from < 0) {
        if (keep[0]) borders.push(line(borders.length, ring.filter((_, i) => i % 3 === 0), step, true));
        continue;
      }
      let run: Pt[] = [];
      for (let i = 0; i <= m; i++) {
        if (i < m && keep[(from + i) % m]) run.push(ring[(from + i) % m]);
        else {
          if (run.length > 9) borders.push(line(borders.length, run.filter((_, q) => q % 3 === 0 || q === run.length - 1), step, false));
          run = [];
        }
      }
    }
  });
  return { of, realms, borders };
}

const line = (i: number, pts: Pt[], step: number, closed: boolean): DrawnLine => ({ id: `o${i}`, kind: 'border', pts, width: step * 0.9, wind: 0.15, ...(closed ? { closed } : {}) });
