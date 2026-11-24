import { sampleAt, type Grid } from '../../../gen/grid';
import type { GenRiver } from '../../contract';
import { densify } from './shape';

/**
 * Cut each river's bed into the full-resolution heights (metres above sea):
 * the bed never rises from source to mouth, and a shallow valley follows it.
 */
export function carveRivers(g: Grid, height: Float32Array, rivers: GenRiver[], cellKm: number, water?: Float32Array | null) {
  // the bed follows the terrain as it was, not the trench already cut behind it
  // (`water`: land laid from the Earth has its valleys already. Its rivers are cut no trench:
  // only what stands in a river's way above its water is cut down to it, the water's level being
  // the land with its small hollows full, as the rivers were traced; a pool under a river stays)
  const terrain = water ?? height.slice();
  for (const r of rivers) {
    // a river ends where it first reaches the sea (fine coastlines can cut it short of its traced mouth)
    const end = r.points.findIndex(([x, y]) => sampleAt(terrain, g, x, y) <= 0);
    if (end >= 0) r.points = r.points.slice(0, end + 1);
  }
  // twice: the second pass lets every river meet the beds cut near it by the others
  for (let pass = 0; pass < 2; pass++) for (const r of rivers) {
    const widthCells = r.widthKm / cellKm;
    const radius = water ? 1.3 : Math.min(4, 1.6 + widthCells * 0.7);
    const depth = water ? 0 : 4 + 3 * widthCells;
    let bed = Infinity;
    for (const [x, y] of densify(r.points, 0.5)) {
      // the river's own end was trimmed above; a dip into a narrow strait on the way is just skipped
      if (sampleAt(terrain, g, x, y) <= 0) continue;
      // the lowest cell under the river, so no pocket beside the bed sits below it
      let here = Infinity;
      for (let dj = 0; dj <= 1; dj++)
        for (let di = 0; di <= 1; di++) {
          let i = Math.floor(x - g.x0 - 0.5) + di;
          const j = Math.min(g.h - 1, Math.max(0, Math.floor(y - g.y0 - 0.5) + dj));
          if (g.wrap) i = ((i % g.w) + g.w) % g.w;
          else i = Math.min(g.w - 1, Math.max(0, i));
          // a deeper bed already cut beside us (another river) pulls ours down to meet it
          const v = Math.min(terrain[j * g.w + i], height[j * g.w + i] + depth);
          if (v > 0 && v < here) here = v;
        }
      if (here === Infinity) continue;
      bed = Math.min(bed, here);
      const cut = Math.max(1, bed - depth);
      const ci = Math.floor(x - g.x0);
      const cj = Math.floor(y - g.y0);
      const R = Math.ceil(radius);
      for (let dj = -R; dj <= R; dj++) {
        const j = cj + dj;
        if (j < 0 || j >= g.h) continue;
        for (let di = -R; di <= R; di++) {
          let i = ci + di;
          if (g.wrap) i = ((i % g.w) + g.w) % g.w;
          else if (i < 0 || i >= g.w) continue;
          const k = j * g.w + i;
          const v = height[k];
          if (v <= 0 || v <= cut) continue;
          // a flat bed about a cell wide, then the valley sides
          const d = Math.hypot(g.x0 + ci + di + 0.5 - x, g.y0 + j + 0.5 - y);
          if (d >= radius) continue;
          const sideT = Math.max(0, d - 0.8) / Math.max(0.01, radius - 0.8);
          height[k] = Math.min(v, cut + sideT * sideT * (v - cut));
        }
      }
    }
    // The bed itself never rises, cell by cell along the course: the side of a cut made farther
    // down lowers the cells above it by how near they lie, not by their order along the river
    // (where a steep course doubles back, a cell could be left higher than the one before it).
    let low = Infinity;
    if (!water) for (const [x, y] of r.points) {
      let i = Math.floor(x - g.x0);
      const j = Math.min(g.h - 1, Math.max(0, Math.floor(y - g.y0)));
      if (g.wrap) i = ((i % g.w) + g.w) % g.w;
      else i = Math.min(g.w - 1, Math.max(0, i));
      const k = j * g.w + i;
      if (height[k] <= 0) continue;
      if (height[k] > low) height[k] = low;
      else low = height[k];
    }
  }
}
