import type { RiverAmount, WorldRequest } from '../contract';
import type { GenParams } from './engine/generator';

/*
 * A world request in the Earth generator's terms: the settings of its engine.
 * (Its own, to change as the generator changes: the release's are kept apart, in procedural/.)
 */

const RIVERS: Record<RiverAmount, [world: number, view: number]> = { none: [0, 0], few: [14, 4], normal: [32, 8], many: [70, 16] };

/** Flat maps smaller than this (km) are a region of a land: a greater one has rivers by its area. */
const REGION_KM = 3000;
/** The most rivers a map is given: more would hold the page while they are drawn. */
const MOST_RIVERS = 1500;

/**
 * How many rivers a whole flat map is given: a region's count up to REGION_KM, then growing with
 * the map's area (a land four times as large has four times the rivers).
 */
function riverCount(amount: RiverAmount, sizeKm: number): number {
  const n = RIVERS[amount][0];
  return sizeKm < REGION_KM ? n : Math.min(MOST_RIVERS, Math.round(n * (sizeKm / REGION_KM) ** 2));
}

/** The engine's settings for a request. */
export function earthParams(request: WorldRequest): GenParams {
  const { choices: o, map, preview: size } = request;
  const sizeKm = Math.max(map.W, map.H) * map.cellKm;
  // flat maps: the climate band is as tall as the map is on the ground (≈111 km per degree)
  // (a flat map is generated at its true size, whatever its size)
  const flat = map.flat
    ? {
        spanLonDeg: (map.W * map.cellKm) / ((Math.PI * map.radiusKm) / 180),
        climateLatDeg: o.climateLat ?? 45,
        climateSpanDeg: Math.min(60, Math.max(2, (map.H * map.cellKm) / 111.2)),
        // (a preview is the same land on a smaller grid: its cells are larger)
        cellKm: map.cellKm * (size ? map.W / size.W : 1),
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
    mountainAge: o.mountainAge ?? 0,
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
    rivers: size || o.surface ? 0 : whole && map.flat ? riverCount(o.rivers, sizeKm) : RIVERS[o.rivers][whole ? 0 : 1],
    flat,
    sketch: whole ? o.sketch : undefined,
    plan: whole ? o.plan : undefined,
    surface: whole ? o.surface : undefined,
    wind: map.flat ? o.wind : undefined,
  };
}
