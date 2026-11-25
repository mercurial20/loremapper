import { mulberry32 } from '../../../../../core/math';
import { subSeed } from '../../../../../core/noise3';
import { distanceField, dyKm } from '../../../../gen/grid';
import { NO_LAKE } from '../../../contract';
import type { Shaped } from './landAndSea';
import type { Making, MapLakes } from './making';
import type { MapGrid } from './mapCells';

/**
 * The lakes: each cell's water level on the lake layer, and the lake's bed under it in `height`
 * (deep in a rift, shallow in a basin; never below the sea: a bed under the sea would be sea).
 * Undefined where the map has no lake.
 */
export function lakeBeds(m: Making, shaped: Shaped, mg: MapGrid, own: MapLakes, height: Float32Array): Float32Array | undefined {
  const { p } = m;
  const { full } = mg;
  let lake: Float32Array | undefined;
  if (own.lakes && own.lakes.id.some((v) => v >= 0)) {
    lake = new Float32Array(height.length).fill(NO_LAKE);
    const id = own.lakes.id;
    const shore = distanceField(full, Uint8Array.from(id, (v) => (v < 0 ? 1 : 0)), 300).dist;
    const far = new Float32Array(own.levels.length);
    for (let k = 0; k < id.length; k++) if (id[k] >= 0 && shore[k] > far[id[k]]) far[id[k]] = Math.min(300, shore[k]);
    const rnd = mulberry32(subSeed(p.seed, 92));
    const deep = shaped.lakeKind.map((kind, l) => {
      const v = rnd();
      // (a lake without an outflow is a shallow pan; a rift's lake is as deep as its trough)
      if (own.lakes!.closed[l]) return 3 + 25 * v;
      return kind === 'rift' ? 250 + 900 * v : kind === 'crater' ? (shaped.lakeDeep[l] ?? 150) : kind === 'basin' ? 12 + 60 * v : 30 + 220 * v;
    });
    const cellKm = dyKm(full);
    for (let k = 0; k < id.length; k++) {
      const l = id[k];
      if (l < 0) continue;
      const L = own.levels[l];
      // (deepest in the lake's middle, shelving to the shore)
      const depth = Math.min(L - 1.5, deep[l] * Math.pow(Math.min(1, (shore[k] + 0.5 * cellKm) / Math.max(cellKm, far[l])), 0.8));
      lake[k] = p.seaLevel + L;
      // (a lake that stands less than its depth above the sea, by a low shore of the real Earth, has its bed halfway down to the sea)
      const bed = L - Math.max(0.4, depth);
      height[k] = bed > 0 ? bed : 0.5 * L;
    }
  }
  return lake;
}
