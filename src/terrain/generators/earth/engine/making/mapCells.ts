import { Simplex3, subSeed } from '../../../../../core/noise3';
import { radPerCell, sphereTables, type Grid } from '../../../../gen/grid';
import { accumulate, frameOf, type Lakes } from '../../../../gen/hydrology';
import type { GenRiver } from '../../../contract';
import type { Made, Making } from './making';
import { drainOver, riversOn } from './water';

/** The map's own grid, and what its detail is drawn with. */
export interface MapGrid {
  full: Grid;
  /** The working grid is the map's own, cell for cell. */
  same: boolean;
  /** The noise of the map's own cells, the cells' places on the sphere, and a frequency of about one cell a feature. */
  nD: Simplex3;
  FT: ReturnType<typeof sphereTables>;
  fineF: number;
  /** A flat map's valleys are carved on its own cells. */
  carving: boolean;
}

export function mapGridOf(m: Making): MapGrid {
  const { p, G, midStep, apron, whole } = m;
  const full = G(1);
  const same = midStep === 1 && !apron;
  const nD = new Simplex3(subSeed(p.seed, 60));
  const FT = sphereTables(full);
  // about one full-resolution cell per feature
  const fineF = (2 * Math.PI) / (7 * radPerCell(full));
  const carving = !!full.proj && whole && !p.surface;
  return { full, same, nD, FT, fineF, carving };
}

/**
 * The frame of a flat map, where its land runs on past it: as high as the working grid has the
 * land there, with the rivers that grid brings in over it. `hF`: the map's own heights.
 */
export function frameFor(m: Making, made: Made, mg: MapGrid, hF: Float32Array) {
  const { mid } = m;
  const { h, erosionRain, rel, edge } = made.relief;
  const { drained, ends, flow } = made.water;
  const { full, same } = mg;
  return full.wrap || same ? null : frameOf(mid, h, drained, [rel], [accumulate(mid, drained, erosionRain, undefined, edge?.inflows[0], ends), flow], full, hF);
}

/** The rivers, traced on the map's own grid along the valleys they run in. */
export function traceFull(m: Making, mg: MapGrid, hF: Float32Array, rain: Float32Array, frame: ReturnType<typeof frameFor>, lk: Lakes | null, sinks?: Uint8Array | null): GenRiver[] {
  const { full } = mg;
  const over = drainOver(full, hF, lk, frame?.shut, sinks);
  const A = accumulate(full, over.d, rain, undefined, frame?.inflows[1], over.ends);
  let mA = 1;
  for (let k = 0; k < A.length; k++) if (hF[k] > 0 && A[k] > mA) mA = A[k];
  return riversOn(m, full, over.d, A, hF, mA, lk);
}
