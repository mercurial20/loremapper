import type { CrossingKind, RoadUse, SettlementInfo } from './settlement';
import type { Building } from '../buildings';
import type { Plot } from '../plots';
import type { CampOptions } from '../villageStreets';
import type { SettlementKind } from '../steads';
import type { Culture, Faith } from '../styles';
import type { Territory } from '../territory';
import type { TownForm, VillageForm } from '../villageStreets';
import type { LabelFont } from '../types';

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

/** 2: a settlement's streets are roads of the map (in 1 they were kept in the settlement). 3: a place holds several settlements. 4: craters are ground. 5: mobile courts have their own kind. 6: generated places, journeys and realms retain their provenance. */
export const DRAWN_FORMAT = 6;

/** Land or water laid with a brush, or all the ground within an outline. The later stroke lies over the earlier. */
export interface GroundStroke {
  id: string;
  kind: 'land' | 'water';
  /** The brush's radius, metres. */
  r: number;
  pts: Pt[];
  /** How ragged its edge is: 0 as smooth as the brush, 1 a broken coast. */
  rough: number;
  /** Its points are a closed outline, and all within it is laid; `r` is then only the measure of its raggedness. */
  ring?: boolean;
}

/** A biome laid with a brush; `biome` null rubs out what lies there. */
export interface BiomeStroke {
  id: string;
  biome: string | null;
  r: number;
  pts: Pt[];
  /** How thickly its drawings stand where this stroke lies, as a share of the biome's own. */
  density: number;
  /** Its points are a closed outline (see GroundStroke). */
  ring?: boolean;
}

/** Fog of war laid with a brush or cleared away. */
export interface FogStroke {
  id: string;
  /** Fog is laid; else it is cleared. */
  hide: boolean;
  /** The brush's radius, metres. */
  r: number;
  pts: Pt[];
  /** How much of what is under it is hidden, or of the fog cleared, 0 … 1. */
  dense: number;
  /** How much of the brush is its soft edge, 0 … 1. */
  soft: number;
  /** Its points are a closed outline: all within it is covered, and `r` past it. */
  ring?: boolean;
}

export interface Fog {
  /** How dense it is all over the map, before any stroke. */
  all: number;
  strokes: FogStroke[];
}

/** The things of a map that may be picked. */
export type PickKind = 'stamp' | 'line' | 'label' | 'place';

/** What any of them may have beside its own. */
export interface Kept {
  /** It is not moved, changed or rubbed out. */
  locked?: boolean;
  /** It is not shown. */
  hidden?: boolean;
  /** It is kept from the players: not shown in their view of the map. */
  secret?: boolean;
  /** The map maker's own note on it; it is never on the map. */
  note?: string;
}

/** A drawing set down on the map: a mountain, a tree, a castle, a ship. */
export interface Stamp extends Kept {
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

/** A route is a way that nothing is laid along: over the sea, through the wilds. A slope is where the ground drops away to the right of the line, as one goes along it: a cliff, a terrace, a bank. */
export type LineKind = 'river' | 'road' | 'border' | 'route' | 'slope';
/** How a road is drawn from afar: as dashes, as dots, as a line. */
export type RoadRank = 'road' | 'trail' | 'highway';
/** How a border is drawn: a dash and a dot by turns, a line, dots. */
export type BorderDash = 'mixed' | 'solid' | 'dots';

export interface DrawnLine extends Kept {
  /** Fingerprint when generated, for retaining hand edits on a partial redraw. */
  original?: number;
  use?: RoadUse;
  crossing?: CrossingKind;
  seasonal?: boolean;
  /** Cartographic detail threshold for generated features, metres per CSS pixel. */
  showAt?: number;
  generated?: 'realm' | 'river' | 'journey';
  id: string;
  kind: LineKind;
  pts: Pt[];
  /** True breadth, metres (a river's at its mouth; a slope's from its edge to its foot). From afar a line is never thinner than its style draws it. */
  width: number;
  /** A river: thin at its source (default), or as broad all along. */
  even?: boolean;
  /** A river: the one it runs into, whose way its mouth keeps to. */
  into?: string;
  /** How much it winds between its points as one comes near, 0 … 1. */
  wind: number;
  name?: string;
  /** Its name is written along it on the map (none: it is, when it has one), so far along it, 0 … 1 (none: in the middle). */
  showName?: boolean;
  nameAt?: number;
  /** A slope: the ground drops away on the left too, less far: a ridge, a rampart, a crater's rim. */
  both?: boolean;
  /** It goes straight from point to point, with a corner at each: a street laid by guides. */
  sharp?: boolean;
  /** Only in what a planet's painter is given: how far east of itself it is told once more (model/drawn/around.ts); it winds as it does at home. */
  east?: number;
  /** It comes back to where it began. What a border holds so is a realm. */
  closed?: boolean;
  /** A border's or a route's colour; none: its style's. */
  color?: string;
  /** A road's rank; none: a road. */
  rank?: RoadRank;
  /** A road led between settlements when one was built (see editor/drawn/linkRoads.ts): a stretch of it may be raised to a greater rank by a road led later. */
  link?: boolean;
  /** A border's look; none: mixed. */
  dash?: BorderDash;
  /** How strongly a realm's ground is washed with its colour, 0 … 1; none: hardly. */
  fill?: number;
  /** A road that is a street: the settlement it is of, with which it is moved and taken away. */
  place?: string;
  /** A street: one of its settlement's chief ones; and paved. */
  main?: boolean;
  paved?: boolean;
}

export type LabelLook = 'land' | 'water' | 'place' | 'note';

export interface DrawnLabel extends Kept {
  polity?: string;
  original?: string;
  id: string;
  /** The realm it is the name of: its border's id, with which it is renamed, moved and taken away. */
  of?: string;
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
  /** Its letters farther apart, heights of them. */
  gap?: number;
  /** Written with no light edge about its letters. */
  plain?: boolean;
  /** Its own font, slant and capitals, as a world's map's names have them (none: its look's). */
  font?: LabelFont;
  italic?: boolean;
  caps?: boolean;
}

/** What a settlement is asked to be when it is laid out: the same choices a world's map gives, 'auto' being what its ground makes likeliest. */
export interface PlaceWish {
  what: SettlementKind;
  camp?: CampOptions;
  outskirts?: boolean;
  /** A town or encampment's size. */
  size: 'town' | 'city' | 'metropolis';
  /** The lie of its streets. */
  form: 'auto' | VillageForm | TownForm;
  walls: 'auto' | 'yes' | 'no';
  /** Fields, farmsteads and hamlets about it. */
  farms: boolean;
  /** A town's country: villages about it, each a settlement of its own, joined to it by roads. */
  villages: boolean;
  culture: Culture | 'auto';
  faith: Faith | 'auto';
}

/** A settlement as it was generated: what was asked of it. All that was laid out for it, its buildings, plots and streets, bears its id: '<id>.<n>'. */
export interface Settled extends PlaceWish {
  id: string;
  /** Which of the plans its ground allows was taken. */
  seed: number;
  /** Where its middle was set; none: in its ground as drawn. */
  at?: Pt;
  /** Its ground as it was drawn by hand: where it is built, where its fields lie, where its parts stand. */
  ground?: Territory;
}

/** A place: its frame, its name, and what stands in it: the settlements generated there, as many as it holds, and what was built by hand. What it is (`what`, `size`) is what the chief of them is, or the first is to be. Its streets are roads of the map (see DrawnLine.place). */
export interface DrawnPlace extends PlaceWish, Kept {
  settlement?: SettlementInfo;
  id: string;
  name: string;
  /** How it is marked from afar; none: as the map has it (see DrawnView.marks). */
  mark?: PlaceMark;
  /** The drawing it is from afar, a role of the pack or 'user:<id>'; none: the one its kind has. */
  symbol?: string;
  /** The map's sign it is from afar; none: the one its kind has. */
  sign?: PlaceSign;
  /** Its frame, metres: the north-west corner and the sides. */
  x: number;
  y: number;
  w: number;
  h: number;
  settled: Settled[];
  buildings: Building[];
  plots: Plot[];
}

export const PLAIN_WISH: PlaceWish = { what: 'town', size: 'town', form: 'auto', walls: 'auto', farms: true, villages: false, culture: 'auto', faith: 'auto' };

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

/** How a place is marked from afar: by a map's sign until its own shape is seen, by a drawing until then, or by its shape alone. */
export type PlaceMark = 'symbol' | 'drawing' | 'off';
/** The signs a map has for places. */
export type PlaceSign = 'dot' | 'ring' | 'target' | 'square' | 'keep' | 'star' | 'cross' | 'triangle' | 'anchor' | 'ruin';
export const PLACE_SIGNS: PlaceSign[] = ['dot', 'ring', 'target', 'square', 'keep', 'star', 'cross', 'triangle', 'anchor', 'ruin'];

export interface DrawnView {
  style: DrawnStyleId;
  /** How tall buildings stand up in the picture: 0 seen from right above, 1 steeply from the side. */
  tilt: number;
  labels: boolean;
  trees: boolean;
  borders: boolean;
  marks: PlaceMark;
  drawings: boolean;
  rivers: boolean;
  roads: boolean;
  places: boolean;
  biomes: boolean;
  fog: boolean;
  /** As the players are to see it: without what is secret, and nothing to be seen through the fog. */
  players: boolean;
  /** The grid over the map: a planet's parallels and meridians, a flat map's lines a round distance apart (none: off). */
  grid?: boolean;
  /** Ripples off the shores, as the style draws them (none: on). */
  ripples?: boolean;
  /** A planet's sheet goes on without end to the west and the east (none: it does); false: it is shown once, with its sides. The planet is round all the same. */
  repeat?: boolean;
}

/** A settlement laid out but not built yet: it is seen on the map, and is not in it. */
export interface Plan {
  /** The place with it in it, and which of the place's settlements it is. */
  place: DrawnPlace;
  one: Settled;
  /** All the place's streets. */
  streets: DrawnLine[];
  /** The villages of its country, each with its streets, and the roads that join them to it. */
  around?: Plan[];
  roads?: DrawnLine[];
}

/** A preview from the planner. Never saved as part of a map. */
export interface StreetPlan {
  streets: { pts: Pt[]; main: boolean; width: number }[];
  buildings: Pick<Building, 'x' | 'y' | 'w' | 'd' | 'rot' | 'kind'>[];
}

/** What of a drawn map is shown and may be locked, as a world's map has its layers (ui/drawn/Layers.tsx). */
export type DrawnLayer = 'fog' | 'labels' | 'drawings' | 'places' | 'roads' | 'rivers' | 'borders' | 'trees' | 'biomes' | 'ground';

export interface DrawnDoc {
  format: number;
  id: string;
  name: string;
  /** A whole planet: the sheet goes once round it, west and east meet, and its upper and lower sides are the poles. None: a flat map. */
  kind?: 'planet';
  /** What it was last asked to be when it was generated (terrain/drawn/wish.ts). */
  wish?: Record<string, string | number | boolean>;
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
  /** The fog of war over all of it; none: there is none. */
  fog?: Fog;
  view: DrawnView;
  /** The layers that are locked against change (none: none is). */
  locks?: DrawnLayer[];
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

/** A planet's sheet by its radius, metres: as long as its equator and half as high. */
export const sheetOf = (radius: number): { w: number; h: number } => ({ w: 2 * Math.PI * radius, h: Math.PI * radius });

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
    view: { style: 'chronicle', tilt: 0.6, labels: true, trees: true, borders: true, marks: 'symbol', drawings: true, rivers: true, roads: true, places: true, biomes: true, fog: true, players: false },
  };
}
