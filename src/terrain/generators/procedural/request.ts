import type { RiverAmount, WorldRequest } from '../contract';
import type { GenParams } from './release/generator';

/*
 * A world request in the release's own terms.
 *
 * How the release's editor turned the map maker's choices into its generator's settings (its
 * `genParams`), kept as it was: the same choices on the same map give the release's generator the
 * settings they gave it then. Nothing here follows the other generators as they change.
 */

const RIVERS: Record<RiverAmount, [world: number, view: number]> = { none: [0, 0], few: [14, 4], normal: [32, 8], many: [70, 16] };

/** Flat maps are generated as a 90°-wide patch of a virtual planet (enough room for several landmasses). */
const FLAT_SPAN_LON = 90;
/** Flat maps smaller than this (km) are generated at their true size, as a region. */
const REGION_KM = 10000;
/** Flat maps smaller than this (km) are a region of a land. */
const SMALL_MAP_KM = 3000;
/** The most rivers a map is given: more would hold the page while they are drawn. */
const MOST_RIVERS = 1500;

/**
 * How many rivers a whole flat map is given: a region's count up to SMALL_MAP_KM, then growing with
 * the map's area (a land four times as large has four times the rivers).
 */
function riverCount(amount: RiverAmount, sizeKm: number): number {
  const n = RIVERS[amount][0];
  return sizeKm < SMALL_MAP_KM ? n : Math.min(MOST_RIVERS, Math.round(n * (sizeKm / SMALL_MAP_KM) ** 2));
}

const sizeKm = ({ map }: WorldRequest) => Math.max(map.W, map.H) * map.cellKm;

/** A flat map the release makes at its true size: a region, up to REGION_KM across (a greater one is a patch of a planet). */
export const madeAtTrueSize = (request: WorldRequest) => request.map.flat && sizeKm(request) < REGION_KM;

/** The release's generator's settings for a request. */
export function releaseParams(request: WorldRequest): GenParams {
  const { choices: o, map, preview: size } = request;
  // flat maps: the climate band is as tall as the map is on the ground (≈111 km per degree)
  // a region (up to a few thousand km) is generated at its true size; bigger flat maps as a patch
  // of a planet, as wide as FLAT_SPAN_LON
  const regional = madeAtTrueSize(request);
  const flat = map.flat
    ? {
        spanLonDeg: regional ? (map.W * map.cellKm) / ((Math.PI * map.radiusKm) / 180) : FLAT_SPAN_LON,
        climateLatDeg: o.climateLat ?? 45,
        climateSpanDeg: Math.min(60, Math.max(2, (map.H * map.cellKm) / 111.2)),
        // (a preview is the same land on a smaller grid: its cells are larger)
        cellKm: regional ? map.cellKm * (size ? map.W / size.W : 1) : undefined,
      }
    : undefined;
  const whole = o.type === 'continents' || o.type === 'pangaea' || request.scope === 'world';
  return {
    type: o.type,
    template: whole ? o.template : 'none',
    realism: size ? 'easy' : o.realism,
    seed: o.seed,
    W: size?.W ?? map.W,
    // previews of flat maps keep the map's proportions
    H: size ? (map.flat ? Math.max(64, Math.round((size.W * map.H) / map.W / 2) * 2) : size.H) : map.H,
    radiusKm: map.radiusKm,
    landFraction: o.landFraction,
    mountains: o.mountains,
    ranges: o.ranges ?? 0.5,
    roughness: o.roughness,
    warmth: o.warmth,
    wetness: o.wetness,
    seaLevel: map.seaLevel,
    maxElevation: map.maxElevation,
    minElevation: map.minElevation,
    oceanFloor: map.oceanFloor,
    region: !whole && !size ? request.view : null,
    biomes: o.biomes,
    // a waterless world has no rivers; a great map has as many as its land holds
    rivers: size || o.surface ? 0 : whole && regional ? riverCount(o.rivers, sizeKm(request)) : RIVERS[o.rivers][whole ? 0 : 1],
    flat,
    sketch: whole ? o.sketch : undefined,
    plan: whole ? o.plan : undefined,
    surface: whole ? o.surface : undefined,
    wind: map.flat ? o.wind : undefined,
  };
}
