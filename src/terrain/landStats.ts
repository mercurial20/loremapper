import { surfaceAreaKm2 } from '../core/planet';
import { DRY_LAND, type TerrainModel } from './TerrainModel';

/** Land area on the sphere (cells weighted by their true area), its share of the whole, and the highest point above the sea. */
export function landStats(model: TerrainModel) {
  const g = model.height;
  const sea = model.seaLevel;
  const geo = model.geo;
  const total = surfaceAreaKm2(model.planet);
  let land = 0;
  let highest = -Infinity;
  const defaultLand = g.defaultValue > sea;
  for (let ty = 0; ty < g.NY; ty++) {
    for (let tx = 0; tx < g.NX; tx++) {
      const t = g.tiles.get(g.key(tx, ty));
      // (the marks of dry land under the sea's level, which is land: see DRY_LAND)
      const marks = model.lake.tiles.get(model.lake.key(tx, ty));
      for (let j = 0; j < g.TS; j++) {
        const y = ty * g.TS + j;
        if (y >= model.H) break;
        const a = geo.cellAreaKm2(y);
        if (!t) {
          if (defaultLand) land += a * g.TS;
          continue;
        }
        for (let i = 0; i < g.TS; i++) {
          const h = t[j * g.TS + i];
          if (h > sea || marks?.[j * g.TS + i] === DRY_LAND) land += a;
          if (h > highest) highest = h;
        }
      }
    }
  }
  return { areaKm2: land, fraction: land / total, highest: highest === -Infinity ? g.defaultValue - sea : highest - sea };
}
