import type { Wind } from '../../../gen/climate';
import type { Sketch } from '../../../gen/sketch';
import type { Grid } from '../../../gen/grid';
import type { Drainage } from '../../../gen/hydrology';
import type { Layout } from './plates';
import type { Laid } from './pieces';
import type { RegionPlan } from '../../../gen/region';
import type { GenResult, GenType, Realism, Surface, Template } from '../../contract';

/**
 * World generator, version 3: plate tectonics set where land rises and how
 * fast; the relief is the steady state of that uplift against river incision
 * (stream-power law), so valleys, ridges and river networks follow real
 * scaling laws. Wind-driven climate, drainage-basin rivers and biomes.
 * Deterministic: one version + settings + seed = one map (and, for a map whose land is laid of
 * pieces of the real Earth, the Earth's own data as it is read: see `generateOnEarth`).
 */
export const GENERATOR_VERSION = 6;

/** This engine's own settings for one world (see generators/earth/request.ts for how a world request becomes them). */
export interface GenParams {
  type: GenType;
  seed: number;
  W: number;
  H: number;
  /** Target land share of the generated area (true surface area). */
  landFraction: number;
  /** 0..1 — how much of the maximum elevation mountain ranges reach. */
  mountains: number;
  /** 0..1 — how much of the land mountain ranges cover (0.5: about a quarter, as on Earth). */
  ranges?: number;
  /**
   * −1 … +1 — how old the mountains are. 0 (or unset): as the world has them, young belts high
   * and sharp, old ones worn low and round, but for those of them that were raised anew. Toward
   * −1 every belt is drawn young, toward +1 ancient.
   */
  mountainAge?: number;
  /** 0..1 — hills between the plains (0 = flat plains and steppes almost everywhere). */
  roughness: number;
  seaLevel: number;
  maxElevation: number;
  minElevation: number;
  oceanFloor: number;
  /** Cell rectangle to generate into (island / archipelago); whole world otherwise. */
  region: { x0: number; y0: number; x1: number; y1: number } | null;
  biomes: boolean;
  /** Maximum number of rivers (0 = none). */
  rivers: number;
  realism?: Realism;
  template?: Template;
  radiusKm?: number;
  /** −1 colder … +1 warmer */
  warmth?: number;
  /** −1 drier … +1 wetter */
  wetness?: number;
  /**
   * Flat maps: W × H is the flat map, generated as a patch of a virtual planet
   * `spanLonDeg` wide; climate follows `climateLatDeg` (the map's centre) over a
   * band of `climateSpanDeg` from top to bottom.
   */
  flat?: { spanLonDeg: number; climateLatDeg: number; climateSpanDeg: number; cellKm?: number };
  /** Flat maps: the prevailing wind (else the planet's belts of winds at the map's latitude). */
  wind?: Wind;
  /** A drawn layout (built-in worlds): replaces the plate layout; `landFraction` is ignored. */
  sketch?: Sketch;
  /** A drawn layout at true size (flat maps): the map maker's coast and crest lines. */
  plan?: RegionPlan;
  /**
   * A world without water, all one surface: the ocean basins become dry
   * lowlands (sand seas, frozen plains), rivers are left out, and biomes are
   * sand or snow with bare rock and ground. Only these presets use it.
   */
  surface?: Surface;
}

/** What this engine gives: a world as the generators' contract has it, but for what the generator's own entry adds (see generators/earth). */
export type EngineResult = Omit<GenResult, 'trueSize'>;

export function layoutFor(p: GenParams): Layout {
  if (p.template === 'isle') return 'isle';
  // (the kinds that are a piece of a continent; a planet makes continents of them)
  if (p.template === 'part' || p.template === 'coast' || p.template === 'peninsula' || p.template === 'inland' || p.template === 'crater') return p.template === 'inland' ? 'pangaea' : 'continents';
  if (p.template && p.template !== 'none') return p.template;
  if (p.type === 'pangaea') return 'pangaea';
  if (p.type === 'archipelago') return 'archipelago';
  if (p.type === 'island') return 'mainland';
  return 'continents';
}

/** The land about a working grid, worked out on a coarser one: what the grid's edge takes from it. */
export interface Outer {
  g: Grid;
  /** Heights, m. */
  h: Float32Array;
  d: Drainage;
  /** Its channels' height over what is built, m (and without the young ranges). */
  rel: Float32Array;
  relB: Float32Array | null;
  /** What each cell's river carries: as the valleys are cut by it, and as the rain gives it. */
  flowE: Float32Array;
  flow: Float32Array;
  /** How moist the air is over each cell (a flat world with a prevailing wind). */
  air: Float32Array | null;
}

/** What only the judge's rig says of how a map's land is taken from the Earth (see pieces.ts). */
export interface EarthOptions {
  /** Pieces only of this part of the Earth, 0..3. */
  fold?: number;
  /** Ground no piece may touch. */
  withheld?: (lat: number, lon: number) => boolean;
  /** Told where the pieces a map is laid of lie on the Earth (their middles, degrees); and given the land as laid, with the map's rectangle on its canvas (cells) and the plan it was laid for (heights on cells of the canvas's size, `w` of them a row; NaN where the plan says nothing). */
  laid?: (pieces: { lat: number; lon: number }[], whole: { laid: Laid; map: { x0: number; y0: number; x1: number; y1: number }; wanted: { h: Float32Array; w: number } }) => void;
  /** The land as it is laid, its hollows neither opened nor filled (to tell what the land's making costs from what its water does). */
  bare?: boolean;
}

/** The generator's own map of some settings at PLAN_CELLS cells, as far as its land's first draft: the plan a land of the Earth is laid by. */
export interface Draft {
  /** The cell's side, km. */
  cellKm: number;
  /** The world's size and where on it the map lies, cells. */
  WW: number;
  WH: number;
  ox: number;
  oy: number;
  /** The working grid: its corner on the world, its size, its heights (m; the sea below zero). */
  x0: number;
  y0: number;
  w: number;
  h: number;
  land: Float32Array;
  /** How moist the air is that comes to the map from the world about it, at a point of the world (0..1 each way); null where no world is made about the map. */
  air: ((u: number, v: number) => number) | null;
}

/** How a map is being made with the Earth: its plan asked for (`draft` is given it), or the plan given (`from`). */
export interface OnEarth {
  options: EarthOptions;
  draft?: (d: Draft) => void;
  from?: Draft;
}
