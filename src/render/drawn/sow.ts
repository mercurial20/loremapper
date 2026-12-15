import { hash2 } from '../../core/math';
import { BARE, STRAND, underfoot } from '../../model/drawn/biomes';
import { noise, readField, type Lattice } from '../../model/drawn/fields';
import type { BiomePlant, DrawnBiome } from '../../model/drawn/types';
import type { Art } from './art';
import { setDown, type Ctx, type Standing, type Window } from './standing';

/*
 * What grows and lies about on the map. Nothing of it is kept: each thing stands at a chance
 * place of a lattice, and whether it stands there is told by the place and by the ground under it.
 *
 * From afar a tree is drawn larger than it is, as on an old map, and there are fewer. The
 * lattices of the scales lie one within another: a place of a coarse one is one of the four finer
 * places within it, down to the finest, where things are as large as they are. So coming nearer a
 * tree stays where it stood, grows no less than it was and has others come up about it, and what
 * was seen from afar is never gone.
 */

/** Things sown together: those about as tall as one another. */
interface Sort {
  /** The height theirs are told against, metres. */
  m: number;
  /** From afar they are drawn this tall and down to half of it, css pixels; 0: they are seen from near only. */
  px: number;
  /** The finest lattice's step, east and south, metres. */
  step: [number, number];
  /** How many times more likely a place bears one than its biome's density says: a coarser lattice has fewer places. */
  more: number;
  salt: number;
}

const sort = (m: number, px: number, wide: number, salt: number): Sort => ({ m, px, step: [m * 0.56 * wide, m * 0.35 * wide], more: Math.max(1, (wide * wide) / 2.4), salt });
const TREES = sort(17, 21, 1, 0);
const BUSHES = sort(3, 12, 1.5, 4801);
const GRASS = sort(0.9, 9, 2.4, 9203);
const sortOf = (p: BiomePlant) => (p.heightM >= 5 ? TREES : p.heightM >= 1.3 ? BUSHES : GRASS);

/** The sorts that are seen from any distance, for the tests. */
export const SORTS = { TREES, BUSHES, GRASS };

const LITTER: Sort = { m: 0.35, px: 0, step: [1.15, 0.8], more: 1, salt: 6007 };
const WAVES: Sort = { m: 1.2, px: 8, step: [4.6, 3.1], more: 1, salt: 3301 };

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** How thickly things stand here against elsewhere, -1 … 1: glades and thickets of every breadth, those narrower than `from` metres left out. */
function patch(x: number, y: number, from: number): number {
  let v = 0;
  let n = 0;
  for (const l of [14, 110, 900, 7000, 56000])
    if (l > from) {
      v += noise(x / l + l, y / l - l);
      n++;
    }
  return n ? Math.max(-1, Math.min(1, (v / Math.sqrt(n)) * 1.25)) : 0;
}

/** Every place of a sort's lattice about the window. `k`: how many times larger than life things are drawn; `t`: a chance of the place's own. */
export function places(win: Window, s: Sort, tallest: number, f: (x: number, y: number, k: number, t: number, i: number, j: number) => void) {
  const { mpp, u, w, h, x0, y0 } = win;
  const deep = s.px ? Math.max(0, Math.floor(Math.log2((mpp * u * s.px) / s.m) + 1e-6)) : 0;
  const k = 2 ** deep;
  const sx = s.step[0] * k;
  const sy = s.step[1] * k;
  const reach = tallest * k;
  for (let j = Math.floor((y0 - sy) / sy); j <= Math.ceil((y0 + h * mpp + reach) / sy); j++)
    for (let i = Math.floor((x0 - reach) / sx); i <= Math.ceil((x0 + w * mpp + reach) / sx); i++) {
      let a = i;
      let b = j;
      for (let d = deep; d > 0; d--) {
        const q = Math.floor(hash2(a + s.salt + d * 7919, b) * 4);
        a = 2 * a + (q & 1);
        b = 2 * b + (q >> 1);
      }
      f((a + 0.1 + 0.8 * hash2(a + s.salt, b)) * s.step[0], (b + 0.1 + 0.8 * hash2(a, b + s.salt + 101)) * s.step[1], k, hash2(a + s.salt + 311, b), a, b);
    }
}

/** One of a list, each as likely as its share. */
function oneOf(list: BiomePlant[], t: number): BiomePlant {
  let total = 0;
  for (const p of list) total += p.share;
  t *= total;
  for (const p of list) {
    t -= p.share;
    if (t <= 0) return p;
  }
  return list[list.length - 1];
}

export interface Soil {
  g: Lattice;
  /** Metres within the land, less than nothing in water. */
  ground: Float32Array;
  cover: { ids: string[]; share: Float32Array[]; density: Float32Array };
  biomes: Map<string, DrawnBiome>;
  /** Metres from what is built, flows or stands here already. */
  clear: Float32Array;
  /** Whether land with no biome bears something too. */
  bare: boolean;
}

/** The biome that holds a point, and how much of it. */
function biomeAt({ g, cover, biomes }: Soil, x: number, y: number): { biome: DrawnBiome | undefined; share: number } {
  let at = -1;
  let share = 0.18;
  for (let c = 0; c < cover.ids.length; c++) {
    const v = readField(cover.share[c], g, x, y);
    if (v > share) {
      share = v;
      at = c;
    }
  }
  return at < 0 ? { biome: undefined, share: 1 } : { biome: biomes.get(cover.ids[at]), share };
}

export function sow(ctx: Ctx, win: Window, soil: Soil, art: Art, standing: Standing[]) {
  const { mpp, u } = win;
  const css = mpp * u;
  const { g, ground, cover, clear } = soil;
  const put = (p: BiomePlant, n: number, x: number, y: number, heightM: number) => setDown(ctx, win, art, standing, p.art, n, x, y, heightM);

  // ---- what each biome grows
  const grown = new Map<DrawnBiome | undefined, Map<Sort, { list: BiomePlant[]; part: number }>>();
  for (const b of [undefined, ...soil.biomes.values()]) {
    const all = b ? b.plants : soil.bare ? BARE.plants : [];
    const total = all.reduce((n, p) => n + p.share, 0) || 1;
    const by = new Map<Sort, { list: BiomePlant[]; part: number }>();
    for (const p of all) {
      const e = by.get(sortOf(p)) ?? { list: [], part: 0 };
      e.list.push(p);
      e.part += p.share / total;
      by.set(sortOf(p), e);
    }
    grown.set(b, by);
  }
  for (const s of [TREES, BUSHES, GRASS]) {
    if (![...grown.values()].some((by) => by.has(s))) continue;
    places(win, s, s.m * 1.35, (x, y, k, t, i, j) => {
      const { biome, share } = biomeAt(soil, x, y);
      const own = grown.get(biome)?.get(s);
      if (!own) return;
      const density = (biome ? biome.density * readField(cover.density, g, x, y) : BARE.density) * own.part * s.more;
      const p = patch(x, y, s.m * k * 5);
      // (a wood has glades in it; what is sparse grows in patches)
      const thick = (density > 0.4 ? density + (p < -0.05 ? 2.2 * (p + 0.05) : 0.12 * p) : density * Math.max(0, 1 + 1.7 * p)) * clamp01(share * 1.5 - 0.2);
      if (t > thick) return;
      const plant = oneOf(own.list, hash2(i + 57, j + 991));
      const room = plant.heightM * k * 0.1;
      if (readField(ground, g, x, y) < Math.max(2.5 * css, room) || readField(clear, g, x, y) < room) return;
      const v = hash2(i + 13, j + 17);
      // (far off, heights are brought nearer to one another, that the low are seen at all; the least are at the wood's edge)
      const even = 1 - 0.55 * clamp01(Math.log2(k) / 3);
      put(plant, Math.floor(v * 997), x, y, s.m * k * Math.pow(plant.heightM / s.m, even) * (0.78 + 0.4 * v) * (0.8 + 0.2 * clamp01(share * 1.3)));
    });
  }

  // ---- marks of the waves
  places(win, WAVES, 4, (x, y, k, t, i, j) => {
    if (t > 0.2 + 0.2 * patch(x, y, 40 * k) || readField(ground, g, x, y) > -Math.max(24 * css, Math.min(2, 46 * css))) return;
    const v = hash2(i + 13, j + 17);
    put({ art: 'wave', share: 1, heightM: 1 }, Math.floor(v * 997), x, y, WAVES.m * k * (0.75 + 0.4 * v));
  });

  // ---- what lies underfoot, more of it the nearer one comes
  const seen = clamp01((LITTER.m / css - 2.2) / 5);
  if (seen <= 0) return;
  places(win, LITTER, 1.2, (x, y, _k, t, i, j) => {
    const d = readField(ground, g, x, y);
    const { biome } = biomeAt(soil, x, y);
    if (!biome && !soil.bare) return;
    const v = hash2(i + 13, j + 17);
    const n = Math.floor(v * 997);
    const thick = 1 + 0.8 * patch(x, y, 6);
    const wild = !biome || ['grass', 'forest', 'swamp', 'steppe'].includes(biome.texture);
    if (d < 0) {
      // (in the shallows: reeds by the bank, and lilies on still water in green country)
      if (d > -1.1 && wild && patch(x + 900, y, 6) > 0.15 && t < 0.75 * seen) put({ art: 'reed', share: 1, heightM: 1.7 }, n, x, y, 1.2 + 0.8 * v);
      else if (d < -0.8 && d > -5 && biome && wild && biome.texture !== 'steppe' && patch(x, y + 700, 6) > 0.45 && t < 0.5 * seen) put({ art: 'lily', share: 1, heightM: 0.8 }, n, x, y, 0.6 + 0.4 * v);
      return;
    }
    const strand = d < 0.5 + 2.2 * hash2(i + 5, j + 3);
    const ground_ = strand ? STRAND : underfoot(biome);
    if (t > ground_.density * thick * seen) return;
    const p = oneOf(ground_.things, hash2(i + 57, j + 991));
    if (d < 0.25 || readField(clear, g, x, y) < 0.3) return;
    put(p, n, x, y, p.heightM * (0.95 + 0.6 * v));
  });
}
