import { subSeed } from '../../core/noise3';
import type { Grid } from './grid';
import { applyBelts, type RealBelt } from './realBelts';
import { beltsOf } from './region/belts';
import { drawnSeaAndShores } from './region/drawnSea';
import { heightsOf } from './region/heights';
import type { MapPoint } from './region/lines';
import { riftsAndArcs } from './region/rifts';
import { settingOf } from './region/setting';
import { shoreOf } from './region/shore';
import { surfaceOf } from './region/surface';
import { valleysOf } from './region/valleys';
import { islandVolcanoes } from './region/volcanoes';

/*
 * A region's land at its true size (a flat map up to a few thousand km across): every form as
 * large as it is on Earth, whatever the size of the map. Across 500 km, Earth shows a part of one
 * or two plates: a mountain belt or two where plates collide (100–250 km wide, as the Caucasus or
 * the Alps), and around them plains, hills and plateaus, cut by rivers. So here:
 *
 * - 0–2 plate boundaries cross the region (more on bigger maps and with more mountains); where
 *   plates collide a belt rises, as a mountain range object carved by the same river erosion as a
 *   drawn one (its relief kept apart, so it can be reshaped);
 * - land and sea from fields as large as the region, with a fractal coast down to the cell;
 * - the rest of the land gently uplifted (plains), more so in zones of hills, foothills and
 *   plateaus, and carved by the same erosion: valleys and ridges come from water, not from noise;
 * - seas shallow near the coast, as continental shelves are (about a metre deeper every km).
 */

export interface RegionRange {
  /** Crest, world cells. */
  points: [number, number][];
  heightM: number;
  widthKm: number;
  asymmetry: number;
  seed: number;
}

export interface RegionalRelief {
  land: Uint8Array;
  /** Metres above sea level (negative at sea), on the grid. */
  h: Float32Array;
  /** The ranges' share of `h`. */
  rangeRelief: Float32Array;
  ranges: RegionRange[];
  /** Distance to the coast, km: positive on land, negative at sea (smooth across the coast). */
  coastSigned: Float32Array;
  /** A drawn layout's broad surfaces, metres. */
  base?: Float32Array;
}

/**
 * How the land lies on the map: wholly inside it (sea all round the edges) as one or several
 * landmasses, or running on past its edges as part of a larger land (`part`).
 */
/**
 * A layout the map maker drew: their land and their crest lines take the place of the random ones;
 * water, rock and climate still make the relief.
 */
export interface RegionPlan {
  /** 1 land, 0 sea, row by row across the whole map. */
  land: Uint8Array;
  landW: number;
  landH: number;
  ranges: (RegionRange & { marine?: boolean })[];
  /** Broad land at its own height (a plateau, a tilted tableland): an outline in map fractions, a height, or heights from one point to another. */
  surfaces?: { pts: MapPoint[]; h0: number; h1?: number; from?: MapPoint; to?: MapPoint; softKm?: number; warpKm?: number }[];
  /** Valleys laid out by hand: a river's course and the level it falls by along it (a border river, a gorge through a range). */
  troughs?: { pts: MapPoint[]; widthKm: number; h0: number; h1: number }[];
  /** Rifts where the land is pulled apart: a sunken floor between raised shoulders. */
  rifts?: { pts: MapPoint[]; widthKm: number; depthM: number; shoulderM: number }[];
  /** Depth of the open ocean, metres. */
  abyssM?: number;
  /** Seas of their own depth. */
  seas?: { pts: MapPoint[]; depthM: number; softKm?: number }[];
  /** Deep trenches along a line, metres below the sea floor around them. */
  trenches?: { pts: MapPoint[]; widthKm: number; depthM: number }[];
  /** Volcanoes and small hill islands that stand above the sea. */
  isles?: { u: number; v: number; rKm: number; hM: number; stretch?: number; deg?: number; ring?: number; rough?: number }[];
  /** Mountains that stay below the sea, metres above the floor. */
  seamounts?: { u: number; v: number; rKm: number; hM: number }[];
  /** How much of a marine range's relief lies under water, metres. */
  marineDropM?: number;
  /** Hollows for lakes, dug into the finished relief. */
  basins?: { u: number; v: number; rxKm: number; ryKm: number; deg: number; depthM: number }[];
  /** How far the sea has risen into the valleys along the coast, metres (estuaries, rias). */
  drownM?: number;
  /** How many of the largest rivers end in a delta. */
  deltas?: number;
  /** Real mountain systems laid along lines on the map. */
  belts?: RealBelt[];
  /** Winds that bring water, and how much of the rain each makes (else the one wind alone). */
  winds?: { fromDeg: number; share: number }[];
  /** Regions with their own climate (see Sketch.climate). */
  climate?: { pts: MapPoint[]; rain?: number; temp?: number }[];
  /** Round watered fields, whatever the climate. */
  oases?: { u: number; v: number; rKm: number }[];
}

export type RegionLayout = 'part' | 'coast' | 'peninsula' | 'inland' | 'isle' | 'crater' | 'continents' | 'pangaea' | 'mainland' | 'archipelago' | 'innerSea' | 'shattered';

export interface RegionalOptions {
  seed: number;
  layout: RegionLayout;
  /** km per world cell. */
  cellKm: number;
  landFraction: number;
  mountains: number;
  /** 0 … 1: how much of the land the ranges cover (0.5 about a quarter, as on Earth). */
  ranges: number;
  roughness: number;
  maxElevation: number;
  /** Deepest sea floor, metres below sea level. */
  maxDepth: number;
  plan?: RegionPlan;
  progress?: (stage: string, f: number) => void;
}

/**
 * A region's relief, in stages (a stage a file, under region/): each is given what the stages
 * before it made, and says what it makes. They draw from one stream of chance, in this order.
 *
 *   the shore       where the land is to lie                                    shore.ts
 *   the rifts       where plates part and sink; the sea's level, the land       rifts.ts
 *   the belts       where plates collide: the ranges; the coast                 belts.ts, volcanoes.ts
 *   the surface     the land before its valleys: plains, tablelands, ranges     surface.ts
 *   the valleys     where the water runs, and how deep it cuts                  valleys.ts
 *   the heights     the land cut by its valleys; the sea's floor                heights.ts
 *   a drawn plan    its real mountains, its sea floor, its drowned coasts       realBelts.ts, drawnSea.ts
 */
export function regionalRelief(g: Grid, o: RegionalOptions): RegionalRelief {
  const setting = settingOf(g, o);
  const { N, kmCell, plan } = setting;
  const shore = shoreOf(setting);
  const rifts = riftsAndArcs(setting, shore);
  const belts = beltsOf(setting, shore, rifts);
  islandVolcanoes(setting, rifts, belts);
  const surface = surfaceOf(setting, shore, rifts, belts);
  const valleys = valleysOf(setting, rifts, surface);
  const height = heightsOf(setting, rifts, belts, surface, valleys);
  if (plan?.belts) applyBelts(g, o.cellKm, plan.belts, height, subSeed(o.seed, 411));
  if (plan) drawnSeaAndShores(setting, rifts, belts, valleys, height, plan);
  const { land } = rifts;
  const { coastKm, ranges } = belts;
  const coastSigned = new Float32Array(N);
  for (let k = 0; k < N; k++) coastSigned[k] = (land[k] ? 1 : -1) * (coastKm[k] + 0.5 * kmCell);
  return { land, h: height, rangeRelief: surface.rangeRel, ranges, coastSigned, base: surface.planBase ?? undefined };
}
