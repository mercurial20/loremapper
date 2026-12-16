import type { ClimateId, ShapeId, SketchWish } from './wish';

/*
 * What the size of a map makes of it. A valley is no small continent: it has one climate, smooth
 * shores, two or three great hills and villages within a walk of one another; a world has every
 * belt of climate, oceans, and cities only. All that a generated map owes to its true size is here.
 */

export type SizeId = 'world' | 'continent' | 'country' | 'region' | 'valley';

export interface Scale {
  id: SizeId;
  /** From how many metres along its longer side a map is of this size, and the side its numbers are told for. */
  from: number;
  at: number;
  /** How its land may lie, the likeliest first. */
  shapes: ShapeId[];
  climates: ClimateId[];
  /** How broken its shores are, and how far the shape of the land is bent, against a continent's. */
  broken: number;
  bent: number;
  /** A mountain's drawing, a volcano's, a crater's against a continent's map: the less land a map shows the larger each is on it. */
  tall: number;
  /** Up to what height, 0 … 1, high ground is a hill and no mountain. */
  hills: number;
  /** Volcanoes against what its world has. */
  fires: number;
  /** Craters against what its world has, and how large they are. */
  pits: [many: number, large: number];
  /** Rivers against what is asked for, and the greatest lake's radius, metres. */
  rivers: number;
  lakeM: number;
  /** Settlements against what is asked for; what share of them are cities, towns, castles (the rest: villages, forts and monasteries). */
  towns: number;
  kinds: [cities: number, towns: number, castles: number];
  /** Whether the first of its towns is a metropolis, a city or a town. */
  first: 'metropolis' | 'city' | 'town';
  /** Realms, unless told otherwise, and the most. */
  realms: [usual: number, most: number];
}

export const SCALES: Scale[] = [
  { id: 'world', from: 7e6, at: 2e7, shapes: ['continents', 'continent', 'twolands', 'inland', 'shards', 'archipelago', 'ring', 'spiral', 'land'], climates: ['belts', 'cold', 'mild', 'hot'], broken: 1.12, bent: 1, tall: 0.6, hills: 0.05, fires: 1.3, pits: [1.6, 0.42], rivers: 1.35, lakeM: 1.6e5, towns: 1.35, kinds: [0.5, 0.42, 0.04], first: 'metropolis', realms: [8, 14] },
  { id: 'continent', from: 1.4e6, at: 3e6, shapes: ['part', 'continent', 'coast', 'inland', 'island', 'archipelago', 'shards', 'ring', 'spiral', 'land'], climates: ['belts', 'cold', 'mild', 'hot'], broken: 1, bent: 1, tall: 1, hills: 0.07, fires: 1, pits: [1, 1], rivers: 1, lakeM: 6e4, towns: 1, kinds: [0.2, 0.38, 0.12], first: 'metropolis', realms: [4, 10] },
  { id: 'country', from: 2.4e5, at: 6e5, shapes: ['part', 'coast', 'peninsula', 'strait', 'island', 'archipelago', 'inland', 'ring', 'land'], climates: ['mild', 'cold', 'hot'], broken: 0.85, bent: 0.9, tall: 1.45, hills: 0.1, fires: 0.4, pits: [0.5, 1.15], rivers: 0.85, lakeM: 1.6e4, towns: 0.95, kinds: [0.12, 0.28, 0.14], first: 'metropolis', realms: [3, 7] },
  { id: 'region', from: 7e4, at: 1.2e5, shapes: ['coast', 'bay', 'land', 'peninsula', 'strait', 'island', 'archipelago', 'inland'], climates: ['mild', 'cold', 'hot'], broken: 0.62, bent: 0.8, tall: 2.1, hills: 0.2, fires: 0.2, pits: [0.22, 1.35], rivers: 0.6, lakeM: 5e3, towns: 0.8, kinds: [0.05, 0.2, 0.12], first: 'city', realms: [2, 5] },
  { id: 'valley', from: 0, at: 3e4, shapes: ['land', 'bay', 'coast', 'inland', 'strait', 'island'], climates: ['mild', 'cold', 'hot'], broken: 0.4, bent: 0.65, tall: 3, hills: 0.42, fires: 0.08, pits: [0.07, 1.6], rivers: 0.4, lakeM: 1.5e3, towns: 0.6, kinds: [0, 0.1, 0.08], first: 'town', realms: [0, 3] },
];

const { id, shapes, climates, kinds, first, realms } = SCALES[0];
/** A planet is a world however small: it has its climates, its oceans and its poles. */
const worldly = { id, shapes, climates, kinds, first, realms };

/** What goes evenly from one size to the next. */
const EVEN = ['broken', 'bent', 'tall', 'hills', 'fires', 'rivers', 'lakeM', 'towns'] as const;

/** What a map of such sides is. A size between two has something of both, so a map a little larger is a little other. */
export function scaleOf(w: number, h: number, round = false): Scale {
  const long = Math.max(w, h);
  const near = SCALES.find((s) => long >= s.from)!;
  const i = SCALES.indexOf(near) + (long > near.at ? -1 : 0);
  const [more, less] = [SCALES[i], SCALES[i + 1]];
  if (!more || !less) return round ? { ...near, ...worldly } : near;
  const t = Math.max(0, Math.min(1, Math.log(long / less.at) / Math.log(more.at / less.at)));
  const mix = (a: number, b: number) => b * (a / b) ** t;
  return { ...near, ...(round ? worldly : {}), ...Object.fromEntries(EVEN.map((k) => [k, mix(more[k], less[k])])), pits: [mix(more.pits[0], less.pits[0]), mix(more.pits[1], less.pits[1])] };
}

/** What is most like a shape that a size does not have. */
const KIN: Partial<Record<ShapeId, ShapeId[]>> = {
  continents: ['continent'],
  twolands: ['continent'],
  archipelago: ['island'],
  shards: ['archipelago', 'island'],
  continent: ['island', 'part'],
  island: ['archipelago'],
  bay: ['coast'],
  ring: ['inland'],
  spiral: ['bay', 'inland'],
};
const shapeFor = (one: ShapeId, of: ShapeId[]): ShapeId => [one, ...(KIN[one] ?? []), of[0]].find((s) => of.includes(s))!;

/** What is asked of a map, as one of its size can have it: what it cannot have gives way to what is most like it. Realms not told: as many as such a map has by itself. */
export function fitted<T extends Pick<SketchWish, 'shape' | 'climate'> & { realms?: number }>(wish: T, s: Scale): T & { realms: number } {
  return { ...wish, shape: shapeFor(wish.shape, s.shapes), climate: s.climates.includes(wish.climate) ? wish.climate : s.climates[0], realms: Math.min(s.realms[1], wish.realms ?? s.realms[0]) };
}
