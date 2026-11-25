import { subSeed } from '../../../../../core/noise3';
import type { ClimateOptions } from '../../../../gen/climate';
import type { Lakes } from '../../../../gen/hydrology';
import { landLibrary } from '../realLand';
import type { Progress } from '../../../contract';
import { LAID_CELLS_UNDER } from '../constants';
import type { GenParams, Outer } from '../params';
import type { Relief } from './firstRelief';
import type { Shaped } from './landAndSea';
import type { Site } from './site';
import type { Water } from './water';

/** What every stage of a map's making knows: the settings asked for, the map's site, and the climate's settings. */
export interface Making extends Site {
  p: GenParams;
  progress: Progress;
  /** The climate's settings (`inflow`: the air that comes in over a grid's edge, where it is known). */
  climOptsOf: (inflow?: (i: number, j: number) => number) => ClimateOptions;
  /** Whether the map's land is laid from the library of real land (see laidLand.ts). */
  willLay: boolean;
}

export function makingOf(p: GenParams, progress: Progress, site: Site): Making {
  const { whole, oy, proj } = site;
  // flat maps: a band of climate around the chosen latitude instead of the patch's own latitudes
  const climateLat =
    proj && p.flat
      ? (lat: number) => {
          // (from the map's top to its bottom, wherever the map lies on its patch)
          const middle = proj.lat(oy + p.H / 2);
          return ((p.flat!.climateLatDeg + ((lat - middle) / Math.max(1e-6, proj.lat(oy) - middle)) * (p.flat!.climateSpanDeg / 2)) * Math.PI) / 180;
        }
      : undefined;
  /** The climate's settings (`inflow`: the air that comes in over a grid's edge, where it is known). */
  const climOptsOf = (inflow?: (i: number, j: number) => number) => ({ warmth: p.warmth ?? 0, wetness: p.wetness ?? 0, winds: true, seed: subSeed(p.seed, 50), climateLat, wind: p.flat ? p.wind : undefined, rainBlurKm: p.flat ? 60 : 140, inflow });
  // (whether the map's land is laid from the library of real land: see `realLand`)
  const willLay = !!proj && whole && !p.surface && !!landLibrary()?.levels[0] && (p.flat?.cellKm ?? Infinity) <= LAID_CELLS_UNDER * landLibrary()!.levels[0].cellKm;
  return { ...site, p, progress, climOptsOf, willLay };
}

/** What is made of a map on its working grid, before its own cells are worked out. */
export interface Made {
  /** Where its land and sea lie, and its lakes. */
  shaped: Shaped;
  /** Its heights and its climate. */
  relief: Relief;
  /** The land about a piece of a continent, worked out coarsely over its whole world. */
  outer: Outer | null;
  /** Where its water runs. */
  water: Water;
}

/** The map's lakes on its own cells, and each lake's level, m: the stages on those cells add to them as they find lakes. */
export interface MapLakes {
  lakes: Lakes | null;
  levels: Float32Array;
}
