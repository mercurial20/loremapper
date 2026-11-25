import { resample } from '../../../../gen/grid';
import type { Lakes } from '../../../../gen/hydrology';
import type { Made, Making } from './making';
import type { MapGrid } from './mapCells';

/**
 * The lakes on the map's own grid: their shores drawn finer than the working grid's cells.
 * `isLandF`: the map's own land, where it is known.
 * (a lake in water the land closed round has a shore as a sea's: where the land's own shape
 * puts it, with bays and capes down to the cell; a lake in a rift, a basin or a crater has the
 * shape its hollow gave it, a little uneven)
 */
export function lakeShores(m: Making, made: Made, mg: MapGrid, isLandF: Uint8Array | null): Lakes | null {
  const { midStep, mid, N } = m;
  const { shaped } = made;
  const { s, t, land } = shaped;
  const { lakes } = made.relief;
  const { full, same, nD, FT, fineF } = mg;
  if (!lakes) return null;
  const id = new Int32Array(full.w * full.h).fill(-1);
  if (same) id.set(lakes.id);
  else {
    const kinds = shaped.lakeKind;
    const sideL = resample(Float32Array.from(lakes.id, (v) => (v >= 0 ? 1 : -1)), mid, full, 'bspline');
    // (how far inside its lake's water each cell of a closed-round lake lies, as the coast's `side`)
    const inside = new Float32Array(N).fill(-0.3);
    let shores = false;
    for (let k = 0; k < N; k++) {
      const l = lakes.id[k];
      if (l >= 0 && kinds[l] === 'pocket') {
        inside[k] = Math.max(0.02, t - s.landness[k]);
        shores = true;
      } else if (land[k]) inside[k] = Math.min(-0.02, t - s.landness[k]);
    }
    const insideF = shores ? resample(inside, mid, full, 'bspline') : null;
    const fw = full.w;
    for (let j = 0; j < full.h; j++)
      for (let i = 0; i < fw; i++) {
        const k = j * fw + i;
        if (sideL[k] < -0.7 || (isLandF && !isLandF[k])) continue;
        const x = FT.cosLat[j] * FT.cosLon[i];
        const y = FT.cosLat[j] * FT.sinLon[i];
        const z = FT.sinLat[j];
        const mk = Math.min(mid.h - 1, Math.max(0, Math.floor((full.y0 + j + 0.5 - mid.y0) / mid.step))) * mid.w + Math.min(mid.w - 1, Math.max(0, Math.floor((full.x0 + i + 0.5 - mid.x0) / mid.step)));
        const pocket = insideF && (lakes.id[mk] < 0 || kinds[lakes.id[mk]] === 'pocket') && insideF[k] > -0.25;
        if (pocket) {
          const l = insideF![j * fw + Math.max(0, i - 1)];
          const r = insideF![j * fw + Math.min(fw - 1, i + 1)];
          const u = insideF![Math.max(0, j - 1) * fw + i];
          const d = insideF![Math.min(full.h - 1, j + 1) * fw + i];
          if (insideF![k] + 1.6 * midStep * (Math.hypot(r - l, d - u) / 2) * nD.fbm(x, y, z, fineF * 0.6, 3, 0.6) <= 0) continue;
        } else if (sideL[k] + 0.45 * nD.fbm(x + 9.1, y, z, fineF * 0.6, 3, 0.6) <= 0) continue;
        // (the lake of the nearest working cell that has one)
        const mi = Math.floor((full.x0 + i + 0.5 - mid.x0) / mid.step);
        const mj = Math.floor((full.y0 + j + 0.5 - mid.y0) / mid.step);
        let best = -1;
        let bestD = Infinity;
        for (let dj = -2; dj <= 2; dj++)
          for (let di = -2; di <= 2; di++) {
            const jj = mj + dj;
            let ii = mi + di;
            if (jj < 0 || jj >= mid.h) continue;
            if (mid.wrap) ii = ((ii % mid.w) + mid.w) % mid.w;
            else if (ii < 0 || ii >= mid.w) continue;
            const l = lakes.id[jj * mid.w + ii];
            if (l >= 0 && di * di + dj * dj < bestD) {
              bestD = di * di + dj * dj;
              best = l;
            }
          }
        id[k] = best;
      }
  }
  return { id, closed: lakes.closed, drop: lakes.drop };
}
