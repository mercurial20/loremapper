import { smoothstep } from '../../../../../core/math';
import { resample, worldBelts } from '../../../../gen/grid';
import { crestLines } from '../crests';
import { NO_LAKE, type GenRange } from '../../../contract';
import { OLD_BELT } from '../constants';
import { withinMap } from '../craters';
import type { Made, Making } from './making';
import type { MapGrid } from './mapCells';

/** The young ranges as crest lines, with their relief over the land beneath them (`height`: the map's finished heights; `lake`: its lake layer). */
export function rangeLines(m: Making, made: Made, mg: MapGrid, height: Float32Array, lake: Float32Array | undefined): { ranges: GenRange[] | undefined; relief: Float32Array | undefined } {
  const { p, progress, flatKm, piece, ox, oy, mid } = m;
  const { shaped } = made;
  const { land } = shaped;
  const { baseMid, ranged, oro, anc } = made.relief;
  const { full, same } = mg;
  let ranges: GenRange[] | undefined;
  let relief: Float32Array | undefined;
  if (ranged && baseMid) {
    progress('Tracing mountain ranges', 0);
    // (on a piece of a continent a belt is as long as the map shows of it)
    // (and no longer: the working grid's crests beyond the map's frame are not the map's)
    // (and its old belts ranges beside the young)
    const belts = piece ? Float32Array.from(oro, (v, k) => Math.max(v, OLD_BELT * anc[k])) : oro;
    // (a flat world's ranges are as long as its belts are broad: shorter on a smaller world)
    const crests = piece ? withinMap(crestLines(mid, belts, land, Math.min(350, 0.4 * flatKm), worldBelts(mid)), ox, oy, p.W, p.H) : crestLines(mid, belts, land, Math.max(120, 350 * worldBelts(mid)), worldBelts(mid));
    const baseF = same ? baseMid : resample(baseMid, mid, full, 'bspline');
    const beltF = same ? belts : resample(belts, mid, full, 'bspline');
    relief = new Float32Array(height.length);
    for (let k = 0; k < height.length; k++) {
      const top = height[k] - p.seaLevel;
      if (top <= 0 || beltF[k] < 0.05) continue;
      // (fading in over the belt's edge, so the land beneath meets the land around)
      // (a lake's bed is no part of a range's relief)
      if (lake && lake[k] !== NO_LAKE) continue;
      relief[k] = Math.max(0, top - Math.max(2, baseF[k])) * smoothstep(0.05, 0.2, beltF[k]);
    }
    ranges = crests.map((c) => {
      let top = 0;
      for (const [x, y] of c.points) {
        const i = Math.floor(x - full.x0);
        const j = Math.floor(y - full.y0);
        for (let dj = -3; dj <= 3; dj++)
          for (let di = -3; di <= 3; di++) {
            let ii = i + di;
            const jj = j + dj;
            if (jj < 0 || jj >= full.h) continue;
            if (full.wrap) ii = ((ii % full.w) + full.w) % full.w;
            else if (ii < 0 || ii >= full.w) continue;
            top = Math.max(top, height[jj * full.w + ii] - p.seaLevel);
          }
      }
      return { points: c.points, heightM: Math.round(Math.max(300, top) / 10) * 10, widthKm: Math.round(2 * c.halfWidthKm) };
    });
  }
  return { ranges, relief };
}
