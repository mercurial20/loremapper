import type { Wind } from '../gen/climate';
import type { RegionPlan } from '../gen/region';
import type { Sketch } from '../gen/sketch';

/*
 * World generators: the one contract.
 *
 * Loremapper makes a world in more than one way; each way is a generator. This file is all the
 * rest of the app knows of them:
 *
 *   - what a generator is asked: a WorldRequest, what the map maker chose and the map it is for.
 *     It is the same for every generator; each turns it into the settings of its own engine;
 *   - what it gives back: a GenResult;
 *   - what it is given to work with: GeneratorServices. A generator reaches for nothing itself,
 *     no fetch and nothing of the page, so it runs alike in the app's worker, a test and a script.
 *
 * Each generator lives in a folder of its own beside this file and imports nothing of another's:
 *
 *   contract.ts     what a generator is (this file)
 *   catalog.ts      the generators there are, and what may be said of each without loading it
 *   load.ts         a generator's code by its id, loaded when first asked for
 *   worker.ts       where generators run in the app: the services they are given, one map at a time
 *   earth/          land laid of pieces of the real Earth (on trial)
 *   procedural/     land raised by rules: the generator of the release, kept as it was released
 *
 * The app imports no generator. It reads the catalogue, builds a request and sends it to the worker.
 */

/** The generators there are, the default first. */
export const GENERATOR_IDS = ['procedural', 'earth'] as const;
export type GeneratorId = (typeof GENERATOR_IDS)[number];

// ---- what is asked ---------------------------------------------------------------------------

export type GenType = 'continents' | 'pangaea' | 'island' | 'archipelago';
export type Realism = 'easy' | 'medium' | 'high' | 'ultra';
/** Whole-world layouts beyond the basic types. */
export type Template = 'none' | 'twoWorlds' | 'innerSea' | 'polar' | 'shattered' | 'mainland' | 'part' | 'coast' | 'peninsula' | 'inland' | 'isle' | 'crater';
/** A world without water, all one surface. */
export type Surface = 'sand' | 'snow';
export type RiverAmount = 'none' | 'few' | 'normal' | 'many';

/** What the map maker chose in the Generate dialog (or a built-in world chose for them). */
export interface WorldChoices {
  type: GenType;
  template: Template;
  realism: Realism;
  seed: number;
  /** The share of the map that is to be land, 0 … 1. */
  landFraction: number;
  /** How high the mountains reach, 0 … 1 of the greatest height. */
  mountains: number;
  /** How much of the land mountain ranges cover, 0 … 1 (0.5 if unset: as on Earth). */
  ranges?: number;
  /** How old the mountains are, −1 (all young) … +1 (all ancient); 0 or unset: as the world's plates left them. */
  mountainAge?: number;
  /** Hills between the plains, 0 … 1. */
  roughness: number;
  /** −1 colder … +1 warmer. */
  warmth: number;
  /** −1 drier … +1 wetter. */
  wetness: number;
  biomes: boolean;
  rivers: RiverAmount;
  /** Flat maps: the latitude (degrees) of the climate at the map's centre. */
  climateLat?: number;
  /** A built-in world's layout (replaces the plate layout). */
  sketch?: Sketch;
  /** A drawn layout at true size: the map maker's coast and crest lines. */
  plan?: RegionPlan;
  /** A waterless world of one surface. */
  surface?: Surface;
  /** Flat maps: the prevailing wind. */
  wind?: Wind;
}

/** The map a world is made for: its grid and its planet's measures. */
export interface MapFrame {
  W: number;
  H: number;
  /** A flat map (its edges are the world's) or a globe (it joins left to right). */
  flat: boolean;
  /** How broad a cell is on the ground, km. */
  cellKm: number;
  radiusKm: number;
  seaLevel: number;
  maxElevation: number;
  minElevation: number;
  oceanFloor: number;
}

/** A rectangle of the map's cells. */
export interface CellRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** One world asked for: the same words for every generator. */
export interface WorldRequest {
  choices: WorldChoices;
  map: MapFrame;
  /** The whole map made anew, or land added to the map as it is, in the part of it in view. */
  scope: 'world' | 'view';
  /** The cells in view (for `scope: 'view'`). */
  view: CellRect | null;
  /** Asked for as a small quick picture of this many cells (the dialog's preview), not as the map itself. */
  preview: { W: number; H: number } | null;
}

// ---- what is given back ----------------------------------------------------------------------

export interface GenRiver {
  points: [number, number][];
  /** Its width at the mouth, km. */
  widthKm: number;
  /** Its width at the mouth in map cells, as a map of this scale draws a river. */
  widthCells: number;
}

/** A mountain range of the generated world, as the line objects a map maker draws. */
export interface GenRange {
  /** Points along its crest, world cells, x unwrapped. */
  points: [number, number][];
  /** Its highest summits, metres above sea level. */
  heightM: number;
  /** Its width, km. */
  widthKm: number;
}

export interface GenResult {
  /** Heights for the region (or world), row-major, region width × height. */
  height: Float32Array;
  /** The mountain ranges (whole worlds), and their relief over the land beneath (metres, same layout as `height`). */
  ranges?: GenRange[];
  relief?: Float32Array;
  /** Biome weights at half resolution over `biomeRegion` (half-res grid cells). */
  biome: Uint8Array | null;
  biomeRegion: { x0: number; y0: number; w: number; h: number };
  region: { x0: number; y0: number; w: number; h: number };
  rivers: GenRiver[];
  /**
   * The lakes: on the cells under a lake the level of its water, metres (as `height`); NO_LAKE
   * elsewhere. Same layout as `height`, which under a lake is its bed. None: no lakes.
   */
  lake?: Float32Array;
  /**
   * A flat map made at its true size on the ground: its rivers' widths are real ones (`widthKm`).
   * Not so: a globe, or a flat map made as a patch of one, whose rivers are to be drawn by
   * `widthCells`.
   */
  trueSize: boolean;
}

/** The lake layer's value where there is no lake (the editor's NO_WATER). */
export const NO_LAKE = -30000;

/** A generator tells how far it is: the stage it is at, and the share of that stage done (0 … 1). */
export type Progress = (stage: string, fraction: number) => void;

/** A world as a small picture: RGBA, `w` × `h`. */
export interface WorldPicture {
  image: Uint8ClampedArray;
  w: number;
  h: number;
}

// ---- what may be said of a generator without loading it ---------------------------------------

/** A generator as the Generate dialog knows it: its words for it, and how it answers the dialog's settings. */
export interface GeneratorInfo {
  id: GeneratorId;
  /** Its name and a line about it (in English: shown translated). */
  name: string;
  about: string;
  /** On trial: marked so wherever it is offered. */
  alpha: boolean;
  /** Whether the setting of the mountains' age tells on its worlds. */
  mountainAge: boolean;
  /** Whether the realism chosen tells on the map asked for; where it does not, what is done instead: a heading and a line (in English). */
  realism(request: WorldRequest): { applies: true } | { applies: false; title: string; note: string };
  /** About how long the map asked for takes, seconds. */
  seconds(request: WorldRequest): number;
  /**
   * What it offers a map that another generator is chosen for, where it has something of its own
   * to give that map: a line to say so (in English); null where it has not. The dialog shows the
   * offer by the choice of generator, with a way to take it.
   */
  offer?(request: WorldRequest): string | null;
}

// ---- what a generator is, and what it is given -------------------------------------------------

/** What a generator may need from outside itself, given to it when it is made. */
export interface GeneratorServices {
  /** A file shipped with the app, by its path under `public/`; null if it cannot be had. */
  asset(path: string): Promise<ArrayBuffer | null>;
  /** A file from the net; null if it cannot be had (no net, no such file, or it took too long). */
  download(url: string): Promise<ArrayBuffer | null>;
}

export interface WorldGenerator {
  /** Make the world asked for. */
  generate(request: WorldRequest, progress: Progress): Promise<GenResult>;
  /** The world asked for as a small picture, `request.preview` cells (each generator draws its own). */
  picture(request: WorldRequest): Promise<WorldPicture>;
}

/** How a generator is made: once, with its services; it keeps what it loads for the maps that follow. */
export type GeneratorFactory = (services: GeneratorServices) => WorldGenerator;
