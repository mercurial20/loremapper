import { smoothstep } from '../core/math';
import { drain, steepest } from './gen/hydrology';
import { mercatorPatch, type Grid } from './gen/grid';
import { DRY_LAND, type TerrainModel } from './TerrainModel';
import { aridityAt, climateLatAt } from './waterSim';

/** Mean runoff, m³/s per km² of basin (about 470 mm a year). */
export const RUNOFF = 0.015;

/** The same dryness used for sources: dry desert … wet tropics. */
export const runoffFactor = (aridity: number) => 1.5 - 1.4 * smoothstep(-800, 1700, aridity);

export interface Catchment {
  /** Upstream land area, km². */
  area: Float32Array;
  /** Upstream runoff with the map's latitude-dependent climate, m³/s. */
  runoff: Float32Array;
  /** Each upstream subtree occupies [start, end) in a common ordering. */
  start: Uint32Array;
  end: Uint32Array;
}

/**
 * Whole-map drainage, calculated once per terrain revision in the source worker. Priority-Flood
 * fills a private copy; neither the editor's relief nor the worker's real relief is changed.
 * The generator supplies the routing; areas and climate here belong to the actual map.
 */
export function buildCatchment(model: TerrainModel, progress?: (fraction: number) => void): Catchment {
  const { W, H, geo } = model;
  const height = model.height.toFull((n) => new Float32Array(n));
  for (let k = 0; k < height.length; k++) height[k] -= model.seaLevel;
  // (dry lowland, under the sea's level, is land the water runs over: told as just over the sea's level, not as the sea)
  const marks = model.lake;
  for (const [tk, tile] of marks.tiles) {
    const [tx, ty] = marks.tileXY(tk);
    for (let o = 0; o < tile.length; o++) {
      if (tile[o] !== DRY_LAND) continue;
      const x = tx * marks.TS + (o % marks.TS);
      const y = ty * marks.TS + ((o / marks.TS) | 0);
      if (x < W && y < H && height[y * W + x] < 0.5) height[y * W + x] = 0.5;
    }
  }
  const g: Grid = { w: W, h: H, W, H, x0: 0, y0: 0, step: 1, wrap: geo.wraps, R: geo.R };
  // Generator projections give distances through km(). A flat editor map has square cells of
  // constant size, rather than the changing scale of its generator's Mercator patch.
  if (geo.flat) g.proj = { ...mercatorPatch(W, H, geo.R, W * geo.cellKm / geo.R), km: () => geo.cellKm };
  progress?.(0.05);
  const drainage = steepest(g, height, drain(g, height, true));
  progress?.(0.8);
  const area = new Float32Array(W * H);
  const runoff = new Float32Array(W * H);
  const start = new Uint32Array(W * H);
  const end = new Uint32Array(W * H);
  const rowArea = new Float64Array(H);
  const rowRunoff = new Float64Array(H);
  for (let y = 0; y < H; y++) {
    rowArea[y] = geo.cellAreaKm2(y);
    rowRunoff[y] = RUNOFF * rowArea[y] * runoffFactor(aridityAt(climateLatAt(model.planet, geo, y + 0.5)));
  }
  for (let k = 0; k < area.length; k++) {
    if (drainage.rcv[k] < 0 || height[k] <= 0) continue;
    const y = Math.floor(k / W);
    area[k] = rowArea[y];
    runoff[k] = rowRunoff[y];
    end[k] = 1;
  }
  for (let i = drainage.count - 1; i >= 0; i--) {
    const k = drainage.order[i];
    start[k] = i;
    const receiver = drainage.rcv[k];
    if (receiver < 0 || drainage.rcv[receiver] < 0 || height[receiver] <= 0) continue;
    area[receiver] += area[k];
    runoff[receiver] += runoff[k];
    end[receiver] += end[k];
  }
  // steepest() walks each drainage tree depth first, receiver before donors. A subtree's
  // size therefore gives its contiguous range in that order. Unlisted outlets have no range.
  for (let k = 0; k < end.length; k++) end[k] += start[k];
  progress?.(1);
  return { area, runoff, start, end };
}

/** Total runoff from the union of the catchments touched by one source's course. */
export function collectRunoff(catchment: Catchment, aridity: number | null): (cell: number) => number {
  const roots: { from: number; to: number; q: number }[] = [];
  let total = 0;
  return (k) => {
    const from = catchment.start[k], to = catchment.end[k];
    if (to <= from) return total;
    let lo = 0, hi = roots.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (roots[mid].from < from) lo = mid + 1; else hi = mid; }
    if ((lo > 0 && roots[lo - 1].to >= to) || (lo < roots.length && roots[lo].from === from && roots[lo].to >= to)) return total;
    let last = lo;
    while (last < roots.length && roots[last].to <= to) total -= roots[last++].q;
    const q = aridity === null ? catchment.runoff[k] : RUNOFF * runoffFactor(aridity) * catchment.area[k];
    roots.splice(lo, last - lo, { from, to, q });
    total += q;
    return total;
  };
}
