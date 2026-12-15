import { clamp, fbm, hash2, mulberry32 } from '../../core/math';
import { ringArea } from '../../model/drawn/outlines';
import type { BiomeStroke, GroundStroke, Pt } from '../../model/drawn/types';
import { allRound, bodies, ringsOf, smoothed, stepsTo, type Grid } from './grid';
import type { Land } from './land';
import type { Water } from './water';
import type { SketchWish } from './wish';
import type { World } from './worlds';

/*
 * The climate and what it clothes the land in, and the shores: cliffs where high ground comes
 * down to the water, beaches in the bays of low ground.
 */

/** How warm each cell is, 0 … 1 and a little past, and how wet, as its rank among all the land: so a world's table says of itself what share of the land each biome takes. */
export interface Climate {
  warm: Float32Array;
  wet: Float32Array;
}

/** A map no longer than this has no poles of its own: it goes from a cool north to a warm south, the less so the smaller it is. */
const PLANETARY_M = 5e6;

export function climateOf(g: Grid, wish: SketchWish, land: Land): Climate {
  const { nx, ny } = g;
  const { seed, climate } = wish;
  const n = nx * ny;
  const long = g.round ?? Math.max(nx, ny);
  const warm = new Float32Array(n);
  const wet = new Float32Array(n);
  const planet = !!wish.round || Math.max(wish.w, wish.h) > PLANETARY_M;
  const [from, to] = { belts: [0, 1], cold: [0.02, 0.46], mild: [0.38, 0.72], hot: [0.74, 1.05] }[climate];
  // (a continent has every belt, a country two or three, a valley one and what its heights make of it)
  const size = Math.max(wish.w, wish.h);
  const breadth = planet ? 1 : clamp(0.12 + 0.68 * (Math.log(size / 4e4) / Math.log(3e6 / 4e4)), 0.12, 0.8);
  const middle = climate === 'belts' && !planet ? 0.5 + (0.8 - breadth) * 0.5 * (2 * hash2(seed, 24) - 0.6) : 0.5;
  const on: number[] = [];
  const heat = allRound(g, (x, y) => fbm(x * 4, y * 4, seed + 21, 4));
  const rain = allRound(g, (x, y) => fbm(x * 3.6, y * 3.6, seed + 22, 4));
  const lee = allRound(g, (x, y) => fbm(x * 6, y * 6, seed + 23, 2));
  for (let j = 0, k = 0; j < ny; j++)
    for (let i = 0; i < nx; i++, k++) {
      const x = i / long;
      const y = j / long;
      const v = j / (ny - 1);
      const t = planet ? 1 - Math.abs(2 * v - 1) : middle + breadth * (v - 0.5);
      warm[k] = from + (to - from) * t + (heat(x, y) - 0.5) * (0.14 + 0.2 * breadth) - 0.3 * land.height[k];
      wet[k] = rain(x, y) + 0.16 * Math.exp(-land.inland[k] / 14) + 0.25 * land.height[k] * lee(x, y);
      if (land.level[k] > 0) on.push(k);
    }
  on.sort((a, b) => wet[a] - wet[b]).forEach((k, r) => (wet[k] = (r + 0.5) / on.length));
  return { warm, wet };
}

/** Which biome lies on each cell of the land, by its place in `ids`; `ids[0]` is the bare sheet. */
export interface Clothing {
  ids: (string | null)[];
  of: Int16Array;
}

export function clothe(g: Grid, wish: SketchWish, world: World, land: Land, { warm, wet }: Climate): Clothing {
  const { nx, ny } = g;
  const n = nx * ny;
  const ids: (string | null)[] = [null];
  const at = (b: string | null) => {
    let i = ids.indexOf(b);
    if (i < 0) i = ids.push(b) - 1;
    return i;
  };
  const of = new Int16Array(n);
  const patch = world.patches && patchwork(g, wish.seed, world.patches.length);
  for (let k = 0; k < n; k++) {
    if (land.level[k] <= 0) continue;
    if (patch) of[k] = at(world.patches![patch[k]]);
    else {
      const row = (world.ground.find(([to]) => warm[k] < to) ?? world.ground[world.ground.length - 1])[1];
      of[k] = at((row.find(([to]) => wet[k] <= to) ?? row[row.length - 1])[1]);
    }
    // (stony ground about the mountains; the cold ones keep their snow)
    if (world.rock && land.ridge[k] > 0.16 && ids[of[k]] !== 'snow' && ids[of[k]] !== 'ice') of[k] = at(world.rock);
  }
  for (let t = 0; t < 3; t++) settle(g, land, of, ids.length);
  // (what is too small to be seen joins what is about it)
  const b = bodies2(g, of, land);
  for (let k = 0; k < n; k++) {
    if (b.of[k] < 0 || b.size[b.of[k]] >= 22) continue;
    for (let s = 1; s < 12; s++) {
      const q = [k - s, k + s, k - s * nx, k + s * nx].find((v) => v >= 0 && v < n && land.level[v] > 0 && b.of[v] >= 0 && b.size[b.of[v]] >= 22);
      if (q !== undefined) {
        of[k] = of[q];
        break;
      }
    }
  }
  // (and all goes a little way out over the water, where it is not seen, that no bare land be left along the shore)
  for (let r = 0; r < 4; r++) {
    const was = of.slice();
    for (let k = 0; k < n; k++) {
      if (land.level[k] > 0 || was[k]) continue;
      const i = k % nx;
      for (const q of [i ? k - 1 : -1, i < nx - 1 ? k + 1 : -1, k - nx, k + nx])
        if (q >= 0 && q < n && was[q]) {
          of[k] = was[q];
          break;
        }
    }
  }
  return { ids, of };
}

/** Cells of one biome that hang together. */
function bodies2(g: Grid, of: Int16Array, land: Land) {
  const out = { of: new Int32Array(of.length).fill(-1), size: [] as number[] };
  const kinds = new Set(of);
  for (const b of kinds) {
    const one = bodies(g, (k) => land.level[k] > 0 && of[k] === b);
    for (let k = 0; k < of.length; k++) if (one.of[k] >= 0) out.of[k] = one.of[k] + out.size.length;
    out.size.push(...one.size);
  }
  return out;
}

/** Each cell takes what most of those about it have. */
function settle({ nx, ny }: Grid, land: Land, of: Int16Array, kinds: number) {
  const was = of.slice();
  const votes = new Uint8Array(kinds);
  for (let j = 2; j < ny - 2; j++)
    for (let i = 2; i < nx - 2; i++) {
      const k = j * nx + i;
      if (land.level[k] <= 0) continue;
      votes.fill(0);
      for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) if (land.level[k + b * nx + a] > 0) votes[was[k + b * nx + a]]++;
      let best = was[k];
      for (let q = 0; q < kinds; q++) if (votes[q] > votes[best]) best = q;
      of[k] = best;
    }
}

/** The land parted into pieces by chance, each with a number under `kinds`, no two neighbours alike. */
function patchwork({ nx, ny, round }: Grid, seed: number, kinds: number): Uint8Array {
  const r = mulberry32(seed + 31);
  const long = Math.max(nx, ny);
  const at = Array.from({ length: 58 }, (_, i) => [r() * nx, r() * ny, i % kinds]);
  const out = new Uint8Array(nx * ny);
  for (let j = 0, k = 0; j < ny; j++)
    for (let i = 0; i < nx; i++, k++) {
      const x = i + (fbm((i / long) * 8, (j / long) * 8, seed + 32, 3) - 0.5) * 44;
      const y = j + (fbm((i / long) * 8, (j / long) * 8, seed + 33, 3) - 0.5) * 44;
      let best = Infinity;
      for (const [p, q, b] of at) {
        const aside = Math.abs(x - p);
        const d = (round ? Math.min(aside, Math.abs(round - aside)) : aside) ** 2 + (y - q) ** 2;
        if (d < best) {
          best = d;
          out[k] = b;
        }
      }
    }
  return out;
}

/** The land's clothing as strokes: each body of a biome an outline, the greater first, so what lies within another comes over it. */
export function coverOf(g: Grid, { ids, of }: Clothing): BiomeStroke[] {
  const all: { biome: string | null; ring: Pt[]; area: number }[] = [];
  ids.forEach((biome, b) => {
    const f = new Float32Array(of.length);
    for (let k = 0; k < of.length; k++) f[k] = of[k] === b ? 0.5 : -0.5;
    // (a little past its own side, over the greater one before it: were both to end on one line, the sheet would show between them)
    const wide = smoothed(g, f, 2);
    if (biome) for (let k = 0; k < wide.length; k++) wide[k] += 0.3;
    for (const ring of ringsOf(g, wide, 2.5)) {
      const area = ringArea(ring);
      if (area > 0) all.push({ biome, ring, area });
    }
  });
  all.sort((a, b) => b.area - a.area);
  // (bare land need only be told where something was laid over it)
  const first = all.findIndex((a) => a.biome);
  return all.filter((a, i) => a.biome || i > first).map(({ biome, ring }, i) => ({ id: `c${i}`, biome, ring: true, r: g.step * 4, pts: ring, density: 1 }));
}

/** The land's own outline, and the lakes in it. */
export function groundOf(g: Grid, level: Float32Array): GroundStroke[] {
  return ringsOf(g, level, 1.2)
    .map((ring) => ({ ring, area: ringArea(ring) }))
    .sort((a, b) => Math.abs(b.area) - Math.abs(a.area))
    .map(({ ring, area }, i) => ({ id: `g${i}`, kind: area > 0 ? ('land' as const) : ('water' as const), ring: true, r: g.step * 2.6, rough: 0.55, pts: ring }));
}

export interface Shore {
  strokes: BiomeStroke[];
  /** Points of the water before the cliffs: where a rock may stand in the sea. */
  before: Pt[];
  /** Cells the cliffs take: a town is set elsewhere. */
  steep: Uint8Array;
}

export function shoresOf(g: Grid, wish: SketchWish, world: World, land: Land, { warm }: Climate, clothes: Clothing, water: Water): Shore {
  const { nx, ny, step } = g;
  const strokes: BiomeStroke[] = [];
  const before: Pt[] = [];
  const steep = new Uint8Array(nx * ny);
  // (a river has worn its way down to the sea: there are no cliffs at its mouth)
  const worn = stepsTo(g, (k) => water.stream[k] > 0);
  const long = Math.max(nx, ny);
  const high = smoothed(g, land.ridge, 3);
  const reach = 5;
  for (const ring of ringsOf(g, land.level, 3)) {
    const pts = stepped(ring, step);
    const n = pts.length;
    if (n < 12) continue;
    const kind = pts.map(([x, y], i): string | null => {
      if (x < step * 2 || y < step * 2 || x > wish.w - step * 2 || y > wish.h - step * 2) return null;
      const [px, py] = pts[(i - reach + n) % n];
      const [qx, qy] = pts[(i + reach) % n];
      // (land lies on the right hand: a bay bends the way round the water)
      const l = Math.hypot(qx - px, qy - py) || 1;
      const bay = ((x - px) * (qy - py) - (y - py) * (qx - px)) / l / step;
      const k = Math.min(ny - 1, Math.round(y / step)) * nx + Math.min(nx - 1, Math.round(x / step));
      const rises = high[k] * 14 + (fbm((x / step / long) * 11, (y / step / long) * 11, wish.seed + 41, 3) - 0.5) * 3.4;
      const b = clothes.ids[clothes.of[k]];
      if (rises - bay * 0.3 > 0.42 && worn[k] > 5) return world.shores.cliff;
      if (rises - bay * 0.3 < 0.12 && b !== 'mangrove') return warm[k] > 0.5 ? world.shores.beach : warm[k] > 0.2 ? world.shores.cool : null;
      return null;
    });
    // ---- each stretch of one kind is a stroke of a brush along the shore
    const turn = kind.findIndex((b, i) => b !== kind[(i + n - 1) % n]);
    for (let i = 0, s = Math.max(0, turn); i < n; ) {
      const b = kind[(s + i) % n];
      let m = 1;
      while (i + m < n && kind[(s + i + m) % n] === b) m++;
      if (b && m >= 4) {
        const run = Array.from({ length: m }, (_, q) => pts[(s + i + q) % n]);
        strokes.push({ id: `s${strokes.length}`, biome: b, r: step * (b === world.shores.cliff ? 2.1 : 1.5), pts: run, density: 1 });
        if (b === world.shores.cliff) {
          before.push(...run.filter((_, q) => q % 7 === 3));
          for (const [x, y] of run) {
            const [ci, cj] = [Math.round(x / step), Math.round(y / step)];
            for (let q = cj - 3; q <= cj + 3; q++) for (let p = ci - 3; p <= ci + 3; p++) if (p >= 0 && q >= 0 && p < nx && q < ny) steep[q * nx + p] = 1;
          }
        }
      }
      i += m;
    }
  }
  return { strokes, before, steep };
}

/** A ring's points about a step apart. */
function stepped(ring: Pt[], gap: number): Pt[] {
  const out: Pt[] = [];
  let left = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (; left < l; left += gap) out.push([a[0] + ((b[0] - a[0]) * left) / l, a[1] + ((b[1] - a[1]) * left) / l]);
    left -= l;
  });
  return out;
}
