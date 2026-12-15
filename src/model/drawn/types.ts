import type { Building } from '../buildings';
import type { Plot } from '../plots';
import type { SettlementKind } from '../steads';
import type { Culture, Faith } from '../styles';
import type { Territory } from '../territory';
import type { TownForm, VillageForm } from '../villageStreets';

/*
 * A drawn map: a picture of a land, made with a brush. There are no heights in it and nothing is
 * worked out: the shore lies where it was drawn, a mountain is a drawing, a river a line.
 *
 * It has a format of its own and nothing in common with a world's map (model/types.ts): neither
 * opens as the other. All positions are metres from the map's north-west corner, so nothing in
 * it is tied to a grid: a stroke may be a thousand kilometres broad or half a metre, anywhere.
 */

/** A point of the map, metres east and south of its corner. */
export type Pt = [number, number];

/** 2: a settlement's streets are roads of the map (in 1 they were kept in the settlement). */
export const DRAWN_FORMAT = 2;

/** Land or water laid with a brush. The later stroke lies over the earlier. */
export interface GroundStroke {
  id: string;
  kind: 'land' | 'water';
  /** The brush's radius, metres. */
  r: number;
  pts: Pt[];
  /** How ragged its edge is: 0 as smooth as the brush, 1 a broken coast. */
  rough: number;
}

/** A biome laid with a brush; `biome` null rubs out what lies there. */
export interface BiomeStroke {
  id: string;
  biome: string | null;
  r: number;
  pts: Pt[];
  /** How thickly its drawings stand where this stroke lies, as a share of the biome's own. */
  density: number;
}

/** A drawing set down on the map: a mountain, a tree, a castle, a ship. */
export interface Stamp {
  id: string;
  /** Which drawing: a role of the pack ('mountain'), or 'user:<id>' for one brought by the user. */
  art: string;
  /** Which of the role's variants; it is taken round where there are fewer. */
  variant: number;
  /** Where it stands: the middle of its foot. */
  x: number;
  y: number;
  /** Its height on the map, metres. */
  size: number;
  flip?: boolean;
  /** Turned, radians: for flat drawings (a compass, a user's own); an upright one is best left as it is. */
  rot?: number;
}

export type LineKind = 'river' | 'road' | 'border';

export interface DrawnLine {
  id: string;
  kind: LineKind;
  pts: Pt[];
  /** True breadth, metres (a river's at its mouth). From afar a line is never thinner than its style draws it. */
  width: number;
  /** A river: thin at its source (default), or as broad all along. */
  even?: boolean;
  /** How much it winds between its points as one comes near, 0 … 1. */
  wind: number;
  name?: string;
  /** A border: it comes back to where it began, and what it holds is a realm. */
  closed?: boolean;
  /** A border's colour; none: its style's. */
  color?: string;
  /** A road that is a street: the settlement it is of, with which it is moved and taken away. */
  place?: string;
  /** A street: one of its settlement's chief ones; and paved. */
  main?: boolean;
  paved?: boolean;
}

export type LabelLook = 'land' | 'water' | 'place' | 'note';

export interface DrawnLabel {
  id: string;
  text: string;
  x: number;
  y: number;
  look: LabelLook;
  /** Height of the letters, metres on the map. */
  size: number;
  /** Turned, radians, and bent into an arc, -1 … 1. */
  rot: number;
  arc: number;
  color?: string;
}

/** What a settlement is asked to be when it is laid out: the same choices a world's map gives, 'auto' being what its ground makes likeliest. */
export interface PlaceWish {
  what: SettlementKind;
  /** A town's. */
  size: 'town' | 'city' | 'metropolis';
  /** The lie of its streets. */
  form: 'auto' | VillageForm | TownForm;
  walls: 'auto' | 'yes' | 'no';
  /** Fields, farmsteads and hamlets about it. */
  farms: boolean;
  culture: Culture | 'auto';
  faith: Faith | 'auto';
}

/** A settlement on the map: its frame, its name, and what stands in it. Its streets are roads of the map (see DrawnLine.place). */
export interface DrawnPlace extends PlaceWish {
  id: string;
  name: string;
  /** The drawing it is from afar, a role of the pack; none: the one its kind has. */
  symbol?: string;
  /** Its frame, metres: the north-west corner and the sides. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Which of the plans its ground allows was taken. */
  seed: number;
  /** Where its middle was set; none: the middle of its frame. */
  at?: Pt;
  /** Its ground as it was drawn by hand: where it is built, where its fields lie, where its parts stand. */
  ground?: Territory;
  buildings: Building[];
  plots: Plot[];
}

export const PLAIN_WISH: PlaceWish = { what: 'town', size: 'town', form: 'auto', walls: 'auto', farms: true, culture: 'auto', faith: 'auto' };

/** What a biome scatters over its ground. */
export interface BiomePlant {
  /** A role of the pack, or 'user:<id>'. */
  art: string;
  /** How much of what is scattered is this, against the others. */
  share: number;
  /** Its true height, metres: what it comes to close up. */
  heightM: number;
}

export interface DrawnBiome {
  id: string;
  name: string;
  /** A texture of the pack, or 'user:<id>'. */
  texture: string;
  /** What the texture is coloured with, and how strongly, 0 … 1. */
  tint: string;
  tintAmount: number;
  /** Brightness, 1 as it is. */
  light: number;
  /** The texture's scale, 1 as it is. */
  scale: number;
  /** How strongly the ground shows over the paper, 0 … 1. */
  strength: number;
  edge: 'soft' | 'ragged' | 'crisp';
  /** How thickly its drawings stand, 0 … 1. */
  density: number;
  plants: BiomePlant[];
}

/** A picture laid under the hand to trace from. */
export interface Underlay {
  /** Its file among the map's own pictures. */
  asset: string;
  x: number;
  y: number;
  w: number;
  h: number;
  opacity: number;
  visible: boolean;
  locked: boolean;
  inExport: boolean;
}

export type DrawnStyleId = 'chronicle' | 'atlas' | 'plan';

/** How a settlement is marked from afar, before its own shape is seen: by a drawing, by the sign the world's maps have, or not at all. */
export type PlaceMark = 'drawing' | 'symbol' | 'off';

export interface DrawnView {
  style: DrawnStyleId;
  /** How tall buildings stand up in the picture: 0 seen from right above, 1 steeply from the side. */
  tilt: number;
  labels: boolean;
  trees: boolean;
  borders: boolean;
  marks: PlaceMark;
}

export interface DrawnDoc {
  format: number;
  id: string;
  name: string;
  /** The map's sides, metres. */
  w: number;
  h: number;
  seed: number;
  /** What the sheet is before anything is drawn on it. */
  base: 'water' | 'land';
  ground: GroundStroke[];
  cover: BiomeStroke[];
  /** The user's own biomes (the built-in ones are in biomes.ts). */
  biomes: Record<string, DrawnBiome>;
  stamps: Record<string, Stamp>;
  lines: Record<string, DrawnLine>;
  labels: Record<string, DrawnLabel>;
  places: Record<string, DrawnPlace>;
  underlay: Underlay | null;
  view: DrawnView;
}

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export const meets = (a: Box, b: Box): boolean => a.x0 <= b.x1 && a.x1 >= b.x0 && a.y0 <= b.y1 && a.y1 >= b.y0;

export function boxOf(pts: readonly Pt[], pad = 0): Box {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of pts) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad };
}

export const union = (a: Box | null, b: Box): Box => (a ? { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) } : b);

export function emptyDrawn(name: string, w: number, h: number, base: 'water' | 'land' = 'water'): DrawnDoc {
  return {
    format: DRAWN_FORMAT,
    id: crypto.randomUUID(),
    name,
    w,
    h,
    seed: Math.floor(Math.random() * 1e9),
    base,
    ground: [],
    cover: [],
    biomes: {},
    stamps: {},
    lines: {},
    labels: {},
    places: {},
    underlay: null,
    view: { style: 'chronicle', tilt: 0.6, labels: true, trees: true, borders: true, marks: 'drawing' },
  };
}
