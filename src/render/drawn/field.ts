import { biomeOf, SOFTNESS } from '../../model/drawn/biomes';
import { clearField, paintedFields, type CoverField, type Lattice } from '../../model/drawn/fields';
import { footings } from '../../model/drawn/landforms';
import { builtBox } from '../../model/drawn/places';
import { meets, type Box, type DrawnBiome, type DrawnDoc, type DrawnPlace } from '../../model/drawn/types';
import { tallM } from './house';
import { MASS_FROM } from './mass';
import type { Bound } from './plots';

/*
 * A piece of the ground as numbers: how far each point lies from the shore, and how much of each
 * biome is there. The colours, the pen and the grain are the card's work (scene/GroundLayer.ts),
 * so a piece is true at any scale near its own.
 */

/** A piece's points on a side, and its side at the scale of a metre to a css pixel, metres. */
export const FIELD_POINTS = 129;
export const FIELD_SIDE = 256;
/** How far out from a shore distances are told, css pixels. */
const REACH = 76;
/** And at the least, metres, once one is near enough to see a beach. */
const SHORE_M = 16;
/** From how many css pixels of a piece's own scale a river is cut into its ground; a lesser one is a line alone. */
export const RIVER_CUT = 5;
/** A settlement's ground is clear of woods this far out: metres, and css pixels. */
export const gladeOf = (css: number) => Math.max(14, 10 * css);
/** Biomes told of in one piece: four to a stack of the card's. */
export const BIOMES_TOLD = 16;

export interface FieldMade {
  kind: 'field';
  level: number;
  /** Css pixels of the piece's own scale within the land; below nought: out on the water. */
  deep: Float32Array;
  biomes: string[];
  /** How much of the first four biomes, of the next four and so on, 0 … 255. */
  share: Uint8Array[];
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** The settlements that something is to be seen of at a scale, within a box. */
export const placesIn = (doc: DrawnDoc, css: number, box: Box): DrawnPlace[] =>
  1 / css < MASS_FROM ? [] : Object.values(doc.places).filter((p) => (p.buildings.length > 0 || p.plots.length > 0) && meets({ x0: p.x, y0: p.y, x1: p.x + p.w, y1: p.y + p.h }, box));

/** The ground that a settlement's houses and plots hold. `rise`: with the ground up the sheet that the houses hide, so that nothing that stands there would be drawn over a roof; 0: without. */
export function yardsOf(p: DrawnPlace, box: Box, rise = 0): Bound[] {
  const out: Bound[] = [];
  const hold = (o: { x: number; y: number; w: number; d: number; rot: number }, more: number, up = 0) => {
    const r = Math.hypot(o.w, o.d) / 2 + up;
    if (o.x + r < box.x0 || o.x - r > box.x1 || o.y + r < box.y0 || o.y - r > box.y1) return;
    const long = o.w > o.d;
    const e = Math.max(0.1, Math.abs(o.w - o.d) / 2);
    const c = Math.cos(o.rot) * e;
    const s = Math.sin(o.rot) * e;
    const half = Math.min(o.w, o.d) / 2 + more;
    out.push({ pts: long ? [[o.x - c, o.y - s], [o.x + c, o.y + s]] : [[o.x + s, o.y - c], [o.x - s, o.y + c]], half: () => half });
    if (up) {
      const broad = (Math.abs(Math.cos(o.rot)) * o.w + Math.abs(Math.sin(o.rot)) * o.d) / 2 + more * 0.5;
      const inner = Math.max(0.1, broad - up / 2);
      out.push({ pts: [[o.x - inner, o.y - up / 2 - o.d * 0.2], [o.x + inner, o.y - up / 2 - o.d * 0.2]], half: () => Math.min(broad, up / 2 + o.d * 0.2) });
    }
  };
  for (const b of p.buildings) hold(b, 1, rise ? tallM(b, rise) : 0);
  for (const q of p.plots) hold(q, 0);
  // (no tree grows in a castle's court)
  if (p.what === 'castle') {
    const c = builtBox(p);
    hold({ x: (c.x0 + c.x1) / 2, y: (c.y0 + c.y1) / 2, w: c.x1 - c.x0, d: c.y1 - c.y0, rot: 0 }, 0);
  }
  return out;
}

/** No wood stands among the houses, nor its floor lies there. */
export function thinWoods(cover: CoverField, biomes: Map<string, DrawnBiome>, away: Float32Array, reach: number) {
  cover.ids.forEach((id, c) => {
    const b = biomes.get(id);
    if (!b || b.density < 0.4 || !b.plants.some((p) => p.heightM >= 5)) return;
    const f = cover.share[c];
    for (let k = 0; k < f.length; k++) f[k] *= clamp01((away[k] / reach) * 1.4 - 0.15);
  });
}

/** How soft a biome's edge is, and the biomes met, noted. */
export function softly(doc: DrawnDoc): { of: (id: string) => number; met: Map<string, DrawnBiome> } {
  const met = new Map<string, DrawnBiome>();
  return {
    met,
    of: (id) => {
      const b = biomeOf(doc, id);
      if (b) met.set(id, b);
      return b ? SOFTNESS[b.edge] : 0.3;
    },
  };
}

/** A map with the stone under its mountains laid as a biome, at a scale where their drawings are about to grow past the view. */
export function footed(doc: DrawnDoc, css: number, win: Box): DrawnDoc {
  const under = footings(doc, css, win);
  return under.length ? { ...doc, cover: [...doc.cover, ...under] } : doc;
}

export function fieldPiece(doc: DrawnDoc, level: number, i: number, j: number): FieldMade {
  const css = 2 ** level;
  const side = FIELD_SIDE * css;
  const step = side / (FIELD_POINTS - 1);
  const g: Lattice = { x0: i * side, y0: j * side, step, nx: FIELD_POINTS, ny: FIELD_POINTS };
  const reach = Math.max(REACH * css, css < 1 ? SHORE_M : 0);
  const soft = softly(doc);
  const { ground, cover } = paintedFields(footed(doc, css, { x0: g.x0, y0: g.y0, x1: g.x0 + side, y1: g.y0 + side }), g, { reach, riverFrom: RIVER_CUT * css }, soft.of);
  const glade = gladeOf(css);
  const wide: Box = { x0: g.x0 - glade, y0: g.y0 - glade, x1: g.x0 + side + glade, y1: g.y0 + side + glade };
  if (cover.ids.length) {
    const yards = placesIn(doc, css, wide).flatMap((p) => yardsOf(p, wide));
    if (yards.length) thinWoods(cover, soft.met, clearField(g, glade, yards), glade);
  }
  for (let k = 0; k < ground.length; k++) ground[k] /= css;
  // (the most of them, if there are more than can be told of; in one order everywhere)
  let held = cover.ids.map((id, k) => ({ id, f: cover.share[k], sum: cover.share[k].reduce((a, v) => a + v, 0) })).filter((c) => c.sum > 0.01);
  if (held.length > BIOMES_TOLD) held = held.sort((a, b) => b.sum - a.sum).slice(0, BIOMES_TOLD);
  held.sort((a, b) => (a.id < b.id ? -1 : 1));
  const n = ground.length;
  const share = Array.from({ length: Math.ceil(held.length / 4) }, () => new Uint8Array(n * 4));
  held.forEach((c, k) => {
    const into = share[k >> 2];
    for (let q = 0, at = k & 3; q < n; q++, at += 4) into[at] = Math.round(clamp01(c.f[q]) * 255);
  });
  return { kind: 'field', level, deep: ground, biomes: held.map((c) => c.id), share };
}
