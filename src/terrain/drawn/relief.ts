import { hash2, mulberry32 } from '../../core/math';
import { craterOf, type Landform } from '../../model/drawn/landforms';
import type { BiomeStroke, Pt, Stamp } from '../../model/drawn/types';
import { placeOf, stepsTo, type Grid } from './grid';
import type { Land } from './land';
import type { Climate } from './nature';
import { blob, type Water } from './water';
import type { Scale } from './scale';
import type { SketchWish } from './wish';
import type { World } from './worlds';

/*
 * The drawings a generated map is strewn with: mountains along their crests, the greater in the
 * middle and hills at the foot, volcanoes with what lies about them, craters, ruins, rocks in
 * the sea before a cliff.
 */

export interface Relief {
  stamps: Stamp[];
  /** What lies about the volcanoes and the rest, over the land's clothing. */
  cover: BiomeStroke[];
  /** Craters. */
  forms: Landform[];
  /** Cells that a mountain, a volcano or a crater holds. */
  taken: Uint8Array;
  /** The land's own ridges and the rims of its craters: how hard each cell is to walk over: no road goes down into one that can be gone round. */
  steep: Float32Array;
  /** The middles of the ranges: where a name may stand, and how many mountains each has. */
  ranges: { at: Pt; along: number; mountains: number }[];
}

export function reliefOf(g: Grid, wish: SketchWish, scale: Scale, world: World, land: Land, climate: Climate, water: Water, sea: Pt[]): Relief {
  const { nx, ny, step } = g;
  const n = nx * ny;
  const r = mulberry32(wish.seed + 51);
  const long = Math.max(nx, ny);
  const broad = long * step;
  const stamps: Stamp[] = [];
  const cover: BiomeStroke[] = [];
  const forms: Landform[] = [];
  const taken = new Uint8Array(n);
  const steep = land.ridge.slice();
  const put = (art: string, [x, y]: Pt, size: number, o: Partial<Stamp> = {}) => stamps.push({ id: `m${stamps.length}`, art, variant: Math.floor(r() * 40), x, y, size, ...(r() < 0.5 ? { flip: true } : {}), ...o });
  const hold = (k: number, s: number) => {
    const [ci, cj] = [k % nx, Math.floor(k / nx)];
    for (let j = Math.max(0, Math.ceil(cj - s)); j <= Math.min(ny - 1, cj + s * 0.4); j++) for (let i = Math.max(0, Math.ceil(ci - s * 0.6)); i <= Math.min(nx - 1, ci + s * 0.6); i++) taken[j * nx + i] = 1;
  };
  const blobs = (k: number, about: [string, number][]) => {
    for (const [biome, s] of about) cover.push({ id: `b${cover.length}`, biome, ring: true, r: s * step * 0.7, pts: blob(g, k, (s * long) / 360, wish.seed + k, 0.85), density: 1 });
  };
  const dry = (k: number, off: number) => land.inland[k] > off && !water.lake[k];
  /** A cell of land by chance, far enough from all that are in `from`. */
  const spot = (from: number[], gap: number, fits: (k: number) => boolean): number => {
    for (let t = 0; t < 600; t++) {
      const k = Math.floor(r() * n);
      const [i, j] = [k % nx, Math.floor(k / nx)];
      if (i < 4 || j < 8 || i > nx - 5 || j > ny - 5 || !fits(k)) continue;
      if (from.every((q) => Math.hypot((q % nx) - i, Math.floor(q / nx) - j) > gap)) return k;
    }
    return -1;
  };

  // ---- volcanoes, on high ground where there is any
  const v = world.volcanoes;
  const fires: number[] = [];
  if (v && wish.mountains > 0)
    for (let i = 0; i < Math.ceil(v.count * (0.4 + 1.2 * wish.mountains) * scale.fires - 0.5); i++) {
      const k = spot(fires, long * 0.05, (q) => dry(q, 3) && (r() < 0.12 || land.ridge[q] > 0.05));
      if (k < 0) break;
      fires.push(k);
      blobs(k, v.about);
      const s = (0.038 + 0.022 * r()) * Math.sqrt(scale.tall);
      put('volcano', placeOf(g, k, 0), broad * s);
      hold(k, s * long);
    }

  // ---- craters: many small, a few great
  const c = world.craters;
  if (c) {
    const river = stepsTo(g, (q) => water.stream[q] > 0 || water.lake[q] > 0);
    const had: { k: number; s: number }[] = [];
    const [many, large] = scale.pits;
    const count = Math.ceil(c.count * many);
    for (let i = 0; i < count; i++) {
      const s = Math.max(0.012 * large, c.largest * large * Math.pow(1 - i / count, 2.6) * (0.8 + 0.4 * r()));
      const k = spot([], 0, (q) => dry(q, s * long * 0.6) && river[q] > s * long * 0.6 && had.every((h) => Math.hypot((h.k % nx) - (q % nx), Math.floor(h.k / nx) - Math.floor(q / nx)) > ((h.s + s) * long) * 0.66));
      if (k < 0) continue;
      had.push({ k, s });
      const at = placeOf(g, k, 0);
      const pool = r() < c.water && s > 0.02 * large;
      forms.push(craterOf(`f${forms.length}`, at, (broad * s) / 2, pool ? 'lake' : c.holds === 'lava' && r() < 0.5 ? 'lava' : 'bare', wish.seed + k));
      if (c.holds === 'crystal' && !pool && s > 0.022 * large && r() < 0.55) for (let q = 0; q < 3; q++) put(q % 2 ? 'crystal-rose' : 'crystal', [at[0] + (q - 1) * broad * s * 0.1, at[1] + broad * s * (0.05 + 0.03 * (q % 2))], broad * s * 0.14);
      hold(k, s * long * 0.9);
      const [ci, cj] = [k % nx, Math.floor(k / nx)];
      const rim = s * long * 0.62;
      for (let j = Math.max(0, Math.ceil(cj - rim)); j <= Math.min(ny - 1, cj + rim); j++) for (let i = Math.max(0, Math.ceil(ci - rim)); i <= Math.min(nx - 1, ci + rim); i++) {
        const d = Math.hypot(i - ci, j - cj);
        if (d > rim) continue;
        taken[j * nx + i] = 1;
        steep[j * nx + i] = 1;
      }
    }
  }

  // ---- mountains, the greatest first, each with room about it
  const tops = [];
  for (let k = 0; k < n; k++) if (land.ridge[k] > 0.012 && !taken[k] && dry(k, 1.6)) tops.push(k);
  tops.sort((a, b) => land.ridge[b] + 0.1 * hash2(b, 1) - land.ridge[a] - 0.1 * hash2(a, 1));
  const cell = 8;
  // (how many of these cells off one so large may stand that there is no room)
  const far = Math.ceil((long * 0.052 * scale.tall) / cell) + 1;
  const near = new Map<number, [number, number, number][]>();
  const standing: { k: number; high: number }[] = [];
  for (const k of tops) {
    const [i, j] = [k % nx, Math.floor(k / nx)];
    const high = land.ridge[k];
    if (water.stream[k] > 0 && high < 0.6) continue;
    const size = long * scale.tall * (0.014 + 0.03 * Math.pow(high, 0.8)) * (0.88 + 0.24 * r());
    const [bi, bj] = [Math.floor(i / cell), Math.floor(j / cell)];
    let free = true;
    for (let b = -far; b <= far && free; b++) for (let a = -far; a <= far && free; a++) for (const [x, y, s] of near.get((bj + b) * 1000 + bi + a) ?? []) if (Math.hypot((x - i) / 0.8, (y - j) / 0.46) < (s + size) / 2) free = false;
    if (!free) continue;
    const key = bj * 1000 + bi;
    if (!near.has(key)) near.set(key, []);
    near.get(key)!.push([i, j, size]);
    const cold = climate.warm[k] < 0.34 + 0.25 * high;
    const [icy, plain] = world.mountains;
    put(high < scale.hills ? 'hill' : cold || (high > 0.72 && icy !== plain) ? icy : plain, placeOf(g, k), size * step * (high < scale.hills ? 0.62 : 1));
    if (high >= scale.hills) standing.push({ k, high });
    if (high > 0.04) hold(k, size * 0.6);
  }

  // ---- spots of some other nature
  for (const s of world.spots ?? []) {
    const had: number[] = [];
    for (let i = 0; i < s.count; i++) {
      const size = (s.size * long) / 360;
      const k = spot(had, size * 3, (q) => dry(q, size * 0.7) && !taken[q] && land.ridge[q] < 0.05 && (s.near !== 'water' || r() < 0.05 || water.stream[q] > 0));
      if (k < 0) break;
      had.push(k);
      cover.push({ id: `b${cover.length}`, biome: s.biome, ring: true, r: size * step * 0.6, pts: blob(g, k, size * (0.7 + 0.6 * r()), wish.seed + i), density: 1 });
    }
  }
  for (const s of world.strewn ?? []) {
    const had: number[] = [];
    for (let i = 0; i < s.count; i++) {
      const k = spot(had, long * 0.035, (q) => dry(q, 2) && !taken[q] && !water.stream[q]);
      if (k < 0) break;
      had.push(k);
      put(s.art, placeOf(g, k), broad * 0.0135 * s.size * Math.sqrt(scale.tall));
      hold(k, 3);
    }
  }
  // ---- rocks in the sea before the cliffs
  if (world.shores.cliff === 'cliffs' || world.shores.cliff === 'basalt')
    for (const [x, y] of sea) {
      if (r() > 0.3) continue;
      const a = r() * Math.PI * 2;
      const at: Pt = [x + Math.cos(a) * step * 3, y + Math.sin(a) * step * 3];
      const k = Math.round(at[1] / step) * nx + Math.round(at[0] / step);
      if (land.off[k] > 1.5 && land.off[k] < 5) put('stack', at, broad * (0.006 + 0.004 * r()));
    }
  return { stamps, cover, forms, taken, steep, ranges: rangesOf(g, standing) };
}

/** Mountains that stand together, as ranges. */
function rangesOf(g: Grid, standing: { k: number; high: number }[]): Relief['ranges'] {
  const { nx } = g;
  const left = new Set(standing.map((s) => s.k));
  const out: Relief['ranges'] = [];
  const reach = Math.max(nx, g.ny) * 0.04;
  while (left.size) {
    const first = left.values().next().value!;
    left.delete(first);
    const body = [first];
    for (let q = 0; q < body.length; q++) for (const k of left) if (Math.hypot((k % nx) - (body[q] % nx), Math.floor(k / nx) - Math.floor(body[q] / nx)) < reach) {
      left.delete(k);
      body.push(k);
    }
    const pts = body.map((k) => placeOf(g, k, 0));
    const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
    const my = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    const [xx, xy, yy] = pts.reduce((s, [x, y]) => [s[0] + (x - mx) ** 2, s[1] + (x - mx) * (y - my), s[2] + (y - my) ** 2], [0, 0, 0]);
    out.push({ at: [mx, my], along: 0.5 * Math.atan2(2 * xy, xx - yy), mountains: body.length });
  }
  return out.sort((a, b) => b.mountains - a.mountains);
}
