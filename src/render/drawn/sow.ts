import { hash2 } from '../../core/math';
import { BARE, STRAND, underfoot } from '../../model/drawn/biomes';
import { clearField, noise, paintedFields, readField, riverHalf, type CoverField, type Lattice } from '../../model/drawn/fields';
import { bridgesOf } from '../../model/drawn/bridges';
import { broadWay } from '../../model/drawn/lines';
import { meets, type BiomePlant, type Box, type DrawnBiome, type DrawnDoc } from '../../model/drawn/types';
import { footed, gladeOf, placesIn, RIVER_CUT, softly, thinWoods, yardsOf } from './field';
import type { Bound } from './plots';

/*
 * What grows and lies about on the map. Nothing of it is kept: each thing stands at a chance
 * place of a lattice, and whether it stands there is told by the place and by the ground under it.
 *
 * From afar a tree is drawn larger than it is, as on an old map, and there are fewer. The
 * lattices of the scales lie one within another: a place of a coarse one is one of the four finer
 * places within it, down to the finest, where things are as large as they are. So coming nearer a
 * tree stays where it stood and others come up about it. A piece tells of each thing how tall it
 * is at its own scale and at the next coarser one, nought where it does not stand there; between
 * the two the card grows it or lets it go (scene/GrowthLayer.ts), so at no moment does one appear.
 */

/** Things sown together: those about as tall as one another. */
export interface Sort {
  /** The height theirs are told against, metres. */
  m: number;
  /** From afar they are drawn this tall, css pixels; 0: they are seen from near only. */
  px: number;
  /** The finest lattice's step, east and south, metres. */
  step: [number, number];
  /** How many times more likely a place bears one than its biome's density says: a coarser lattice has fewer places. */
  more: number;
  salt: number;
  /** The ground is looked at this closely where things are as large as life, metres. */
  fine: number;
}

const sort = (m: number, px: number, wide: number, salt: number, fine: number): Sort => ({ m, px, step: [m * 0.56 * wide, m * 0.35 * wide], more: Math.max(1, (wide * wide) / 2.4), salt, fine });
const TREES = sort(17, 18, 1, 0, 1.6);
const BUSHES = sort(3, 10.5, 1.5, 4801, 0.8);
const GRASS = sort(0.9, 8, 2.4, 9203, 0.5);
const LITTER: Sort = { m: 0.35, px: 0, step: [1.15, 0.8], more: 1, salt: 6007, fine: 0.4 };
const WAVES: Sort = { m: 1.2, px: 8, step: [4.6, 3.1], more: 1, salt: 3301, fine: 2.5 };
const sortOf = (p: BiomePlant) => (p.heightM >= 5 ? TREES : p.heightM >= 1.3 ? BUSHES : GRASS);

export const SORTS: Sort[] = [TREES, BUSHES, GRASS, WAVES, LITTER];
export const LITTER_AT = 4;

/** Places to a piece, east and south. */
export const BED: [number, number] = [44, 66];
/** The scale of a sort's lattice at which things are as large on the screen as from afar: css pixels to come from metres to a css pixel. */
export const deepOf = (s: Sort, css: number) => (s.px ? Math.max(0, Math.log2((css * s.px) / s.m)) : 0);
/** And back: metres to a css pixel where things are drawn `k` times as large as life. */
const cssAt = (s: Sort, k: number) => (s.px ? (k * s.m) / s.px : 0.05);
/** How far past a piece what grows on it may reach, metres. */
export const reachOfSort = (s: Sort, level: number) => s.m * 2 ** (level + 1) * 1.5;

/** Floats told of each thing: where it stands from the piece's corner, its heights at the piece's scale and the next, its drawing (a role of those told, and a variant), its turn to come as one nears, 0 … 1. */
export const THING = 7;

export interface GrownMade {
  kind: 'grown';
  roles: string[];
  things: Float32Array;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** How thickly things stand here against elsewhere, -1 … 1: glades and thickets of every breadth, those narrower than `from` metres left out, and those broader than `to`. */
function patch(x: number, y: number, from: number, to = 1e9): number {
  let v = 0;
  let n = 0;
  for (const l of [14, 110, 900, 7000, 56000]) {
    // (a breadth comes in over some doublings of the scale, not at once: a glade opens as one comes to it)
    const w = clamp01(Math.log2(l / from) / 3);
    if (w <= 0 || l > to) continue;
    v += w * noise(x / l + l, y / l - l);
    n += w * w;
  }
  return n ? Math.max(-1, Math.min(1, (v / Math.sqrt(Math.max(1, n))) * 1.25)) : 0;
}

/** A place of a lattice: where it is, and the number it has in the finest. */
export interface Spot {
  x: number;
  y: number;
  a: number;
  b: number;
  /** It is a place of the next coarser lattice too. */
  elder: boolean;
}

/** One place of a sort's lattice of a scale. */
export function spot(s: Sort, level: number, i: number, j: number): Spot {
  const q = Math.floor(hash2((i >> 1) + s.salt + (level + 1) * 7919, j >> 1) * 4);
  const elder = (i & 1) === (q & 1) && (j & 1) === q >> 1;
  let a = i;
  let b = j;
  for (let d = level; d > 0; d--) {
    const c = Math.floor(hash2(a + s.salt + d * 7919, b) * 4);
    a = 2 * a + (c & 1);
    b = 2 * b + (c >> 1);
  }
  return { x: (a + 0.1 + 0.8 * hash2(a + s.salt, b)) * s.step[0], y: (b + 0.1 + 0.8 * hash2(a, b + s.salt + 101)) * s.step[1], a, b, elder };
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

/** The ground of a piece as it is at one scale: its lattice lies where the map has it, so neighbours and the pieces of other scales read the same. */
interface Soil {
  k: number;
  css: number;
  g: Lattice;
  ground: Float32Array;
  cover: CoverField;
  biomes: Map<string, DrawnBiome>;
  clear: Float32Array;
  /** How far from a bridge: no wave runs over its deck. */
  bridged: Float32Array | null;
}

function soilOf(doc: DrawnDoc, s: Sort, level: number, box: Box): Soil {
  const k = 2 ** level;
  const css = cssAt(s, k);
  const step = level ? 4 * css : s.fine;
  const x0 = Math.floor(box.x0 / step) * step;
  const y0 = Math.floor(box.y0 / step) * step;
  const g: Lattice = { x0, y0, step, nx: Math.ceil((box.x1 - x0) / step) + 2, ny: Math.ceil((box.y1 - y0) / step) + 2 };
  const soft = softly(doc);
  const { ground, cover } = paintedFields(footed(doc, css, box), g, { reach: Math.max(30 * css, 6), riverFrom: RIVER_CUT * css }, soft.of);
  const glade = gladeOf(css);
  const wide: Box = { x0: box.x0 - glade, y0: box.y0 - glade, x1: box.x1 + glade, y1: box.y1 + glade };
  const taken: Bound[] = [];
  for (const id in doc.lines) {
    const l = doc.lines[id];
    if (l.kind === 'border' || l.kind === 'route' || (l.place && l.width / css < 0.35)) continue;
    for (const r of broadWay(l, wide, 3 * css) ?? []) taken.push({ pts: r.pts, half: l.kind === 'slope' ? () => Math.min(l.width * 0.35, 40 * css) : l.kind === 'river' ? (i) => Math.max(riverHalf(l, r.t[i]), 0.8 * css) + 3 * css : () => Math.max(l.width / 2 + 2, (l.place ? 1 : 4) * css) });
  }
  for (const id in doc.stamps) {
    const t = doc.stamps[id];
    // (nothing grows through a mountain; where it is larger than the screen it is thin air, and the ground under it is seen)
    if (!LAND.has(t.art) || t.size / css > 1500 || t.size / css < 3) continue;
    if (!meets({ x0: t.x - t.size, y0: t.y - t.size, x1: t.x + t.size, y1: t.y + t.size }, wide)) continue;
    const half = t.size * 0.4;
    taken.push({ pts: [[t.x - half, t.y - t.size * 0.12], [t.x + half, t.y - t.size * 0.12]], half: () => t.size * 0.16 });
  }
  const rise = level <= 1 || css < 1 ? 0.25 + 0.75 * doc.view.tilt : 0;
  const yards = placesIn(doc, css, wide).flatMap((p) => yardsOf(p, wide, rise));
  const clear = clearField(g, glade, [...taken, ...yards]);
  if (yards.length) thinWoods(cover, soft.met, clearField(g, glade, yards), glade);
  let bridged: Float32Array | null = null;
  if (s === WAVES) {
    const decks = Object.values(doc.lines).filter((l) => l.kind === 'road' && l.width / css > 1.4).flatMap((l) => bridgesOf(doc, l, wide)).map((b): Bound => ({ pts: b.deck, half: () => b.half + 2 }));
    if (decks.length) bridged = clearField(g, 8 * k, decks);
  }
  return { k, css, g, ground, cover, biomes: soft.met, clear, bridged };
}
/** Drawings of the land's own forms. */
const LAND = new Set(['mountain', 'peak', 'hill', 'volcano', 'crag', 'crag-basalt', 'stack', 'dune', 'mesa', 'rock-arch', 'glacier', 'cave', 'canyon', 'sinkhole', 'ice-spire', 'floating-island']);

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

interface Thing {
  art: string;
  n: number;
  h: number;
  from: number;
}

/** What each biome grows of one sort, and its part among all that grows there. */
function listOf(b: DrawnBiome | undefined, s: Sort): { list: BiomePlant[]; part: number } {
  const all = b ? b.plants : BARE.plants;
  const total = all.reduce((n, p) => n + p.share, 0) || 1;
  const list = all.filter((p) => sortOf(p) === s);
  return { list, part: list.reduce((n, p) => n + p.share, 0) / total };
}

/** What grows at a place, as the ground is at one scale. */
function growing(s: Sort, soil: Soil, lists: Map<DrawnBiome | undefined, ReturnType<typeof listOf>>, q: Spot): Thing | null {
  const { k, css, g, ground, cover, clear } = soil;
  const { biome, share } = biomeAt(soil, q.x, q.y);
  let own = lists.get(biome);
  if (!own) lists.set(biome, (own = listOf(biome, s)));
  if (!own.list.length) return null;
  const density = (biome ? biome.density * readField(cover.density, g, q.x, q.y) : BARE.density) * own.part * s.more;
  // (a wood has glades in it, none so broad that one who painted a wood would look for it; what is sparse grows in patches)
  const p = patch(q.x, q.y, s.m * k * 5, density > 0.4 ? 200 : 1000);
  const thick = (density > 0.4 ? density + (p < -0.3 ? 2.2 * (p + 0.3) : 0.12 * p) : density * Math.max(0.15, 1 + 1.4 * p)) * clamp01(share * 1.5 - 0.2);
  if (hash2(q.a + s.salt + 311, q.b) > thick) return null;
  const plant = oneOf(own.list, hash2(q.a + 57, q.b + 991));
  const room = plant.heightM * k * 0.1;
  if (readField(ground, g, q.x, q.y) < Math.max(2.5 * css, room) || readField(clear, g, q.x, q.y) < room) return null;
  const v = hash2(q.a + 13, q.b + 17);
  // (far off, heights are brought nearer to one another, that the low are seen at all; the least are at the wood's edge)
  const even = 1 - 0.55 * clamp01(Math.log2(k) / 3);
  return { art: plant.art, n: Math.floor(v * 997), h: s.m * k * Math.pow(plant.heightM / s.m, even) * (0.78 + 0.4 * v) * (0.8 + 0.2 * clamp01(share * 1.3)), from: 0 };
}

function wave(s: Sort, { k, css, g, ground, bridged }: Soil, q: Spot): Thing | null {
  if (bridged && readField(bridged, g, q.x, q.y) < s.m * k) return null;
  if (hash2(q.a + s.salt + 311, q.b) > 0.2 + 0.2 * patch(q.x, q.y, 40 * k) || readField(ground, g, q.x, q.y) > -Math.max(24 * css, 2)) return null;
  const v = hash2(q.a + 13, q.b + 17);
  return { art: 'wave', n: Math.floor(v * 997), h: s.m * k * (0.75 + 0.4 * v), from: 0 };
}

/** What lies underfoot. How near one must come to see it is told with it: the more of it the nearer. */
function litter(s: Sort, soil: Soil, q: Spot): Thing | null {
  const { g, ground, clear } = soil;
  const { x, y, a, b } = q;
  const d = readField(ground, g, x, y);
  const { biome } = biomeAt(soil, x, y);
  const t = hash2(a + s.salt + 311, b);
  const v = hash2(a + 13, b + 17);
  const n = Math.floor(v * 997);
  const wild = !biome || ['grass', 'forest', 'swamp', 'steppe'].includes(biome.texture);
  const lies = (art: string, h: number, thick: number): Thing | null => (t <= thick ? { art, n, h, from: thick > 0 ? t / thick : 1 } : null);
  if (d < 0) {
    // (in the shallows: reeds by the bank, and lilies on still water in green country)
    if (d > -1.1 && wild && patch(x + 900, y, 6) > 0.15) return lies('reed', 1.2 + 0.8 * v, 0.75);
    if (d < -0.8 && d > -5 && biome && wild && biome.texture !== 'steppe' && patch(x, y + 700, 6) > 0.45) return lies('lily', 0.6 + 0.4 * v, 0.5);
    return null;
  }
  if (d < 0.25 || readField(clear, g, x, y) < 0.3) return null;
  const strand = d < 0.5 + 2.2 * hash2(a + 5, b + 3);
  const own = strand ? STRAND : underfoot(biome);
  const p = oneOf(own.things, hash2(a + 57, b + 991));
  return lies(p.art, p.heightM * (0.95 + 0.6 * v), own.density * (1 + 0.8 * patch(x, y, 6)));
}

/** All that grows on a piece, from the top of the sheet down. */
export function sowPiece(doc: DrawnDoc, at: number, level: number, i: number, j: number): GrownMade {
  const s = SORTS[at];
  const k = 2 ** level;
  const [w, h] = [BED[0] * s.step[0] * k, BED[1] * s.step[1] * k];
  const [x0, y0] = [i * w, j * h];
  const box: Box = { x0, y0, x1: x0 + w, y1: y0 + h };
  const here = soilOf(doc, s, level, box);
  const next = s.px ? soilOf(doc, s, level + 1, box) : null;
  const lists = new Map<DrawnBiome | undefined, ReturnType<typeof listOf>>();
  const of = (soil: Soil, q: Spot) => (s === WAVES ? wave(s, soil, q) : s === LITTER ? litter(s, soil, q) : growing(s, soil, lists, q));
  const roles = new Map<string, number>();
  const found: number[][] = [];
  for (let b = j * BED[1]; b < (j + 1) * BED[1]; b++)
    for (let a = i * BED[0]; a < (i + 1) * BED[0]; a++) {
      const q = spot(s, level, a, b);
      if (q.x > doc.w || q.y > doc.h) continue;
      const one = of(here, q);
      const two = q.elder && next ? of(next, q) : null;
      const t = one ?? two;
      if (!t) continue;
      let role = roles.get(t.art);
      if (role === undefined) roles.set(t.art, (role = roles.size));
      // (each has its own turn to go as one steps back: were all to go at once, a wood would breathe)
      found.push([q.x - x0, q.y - y0, one?.h ?? 0, two?.h ?? 0, role, t.n, s === LITTER ? t.from : hash2(q.a + 907, q.b + 411)]);
    }
  found.sort((p, q) => p[1] - q[1]);
  const things = new Float32Array(found.length * THING);
  found.forEach((f, n) => things.set(f, n * THING));
  return { kind: 'grown', roles: [...roles.keys()], things };
}
