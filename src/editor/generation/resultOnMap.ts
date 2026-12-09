import { chaikin, evenSpacing, mulberry32, simplifyPath, uid } from '../../core/math';
import { BIOME_CHANNELS } from '../../core/planet';
import type { MountainRange, PathFeature, Vec2 } from '../../model/types';
import type { GenResult } from '../../terrain/generators/contract';
import { NO_WATER, type TerrainModel, type TileChange } from '../../terrain/TerrainModel';
import type { RasterArray } from '../../terrain/TileGrid';
import { t } from '../../i18n';
import { makeName } from './placeNames';
import { layRivers, riverOutlets } from './riverCourses';

/*
 * What a generator gave back, made into what a map holds: its rasters laid into the map's layers,
 * its ranges and rivers as the lines a map maker draws. Nothing here touches the document or the
 * undo history: that is generateWorld's.
 */

/** Write a region (in the layer's own grid cells) into a tile grid, recording before/after tiles. */
function writeRegion(
  model: TerrainModel,
  layer: 'height' | 'biome',
  r: GenResult['region'],
  fn: (x: number, y: number, idx: number, tile: RasterArray, ti: number) => void,
): TileChange {
  const g = model.grid(layer);
  const before = new Map<number, RasterArray | null>();
  const TS = g.TS;
  for (let j = 0; j < r.h; j++) {
    const y = r.y0 + j;
    if (y < 0 || y >= g.H) continue;
    const ty = Math.floor(y / TS);
    for (let i = 0; i < r.w; i++) {
      const x = (((r.x0 + i) % g.W) + g.W) % g.W;
      const tx = Math.floor(x / TS);
      const key = g.key(tx, ty);
      if (!before.has(key)) {
        const t = g.tiles.get(key);
        before.set(key, t ? (t.slice() as RasterArray) : null);
      }
      const tile = g.ensureTile(tx, ty);
      fn(x, y, j * r.w + i, tile, ((y - ty * TS) * TS + (x - tx * TS)) * g.channels);
    }
  }
  const after = new Map<number, RasterArray | null>();
  for (const k of before.keys()) after.set(k, g.tiles.get(k)!.slice() as RasterArray);
  const s = g.scale;
  model.changed(layer, { x0: r.x0 * s, y0: r.y0 * s, x1: (r.x0 + r.w) * s, y1: (r.y0 + r.h) * s });
  return { layer, before, after };
}

/**
 * The generator's rasters laid on the map: a whole world takes the place of the map's layers, land
 * made for a part of the map is added to what is there. Gives back the changes, for undoing.
 */
export function rastersOnMap(model: TerrainModel, res: GenResult, whole: boolean): TileChange[] {
  const changes: TileChange[] = [];
  if (whole && res.region.w === model.W) {
    changes.push(model.replaceLayer('height', res.height));
    changes.push(model.replaceLayer('biome', res.biome ?? null, 0));
    // a new world: rivers painted on the old one would run across it, and its lakes would stand
    // on land that is no longer there
    if (model.water.tiles.size) changes.push(model.replaceLayer('water', null, 0));
    // (and the new world's own lakes stand in their place)
    if (model.lake.tiles.size || res.lake) changes.push(model.replaceLayer('lake', res.lake ?? null, NO_WATER));
    // its mountain ranges come as crest lines over the land beneath them
    changes.push(model.replaceLayer('relief', res.relief ?? null, 0));
  } else {
    const gen = res.height;
    changes.push(
      writeRegion(model, 'height', res.region, (_x, _y, idx, tile, ti) => {
        if (gen[idx] > tile[ti]) tile[ti] = gen[idx];
      }),
    );
    if (res.biome) {
      const b = res.biome;
      changes.push(
        writeRegion(model, 'biome', res.biomeRegion, (_x, _y, idx, tile, ti) => {
          const s = idx * BIOME_CHANNELS;
          let any = 0;
          for (let c = 0; c < BIOME_CHANNELS; c++) any |= b[s + c];
          if (!any) return;
          for (let c = 0; c < BIOME_CHANNELS; c++) tile[ti + c] = b[s + c];
        }),
      );
    }
  }
  return changes;
}

/** A new world's mountain ranges, as the crest lines a map maker draws. */
export function rangesOf(res: GenResult, seed: number): Record<string, MountainRange> {
  const ranges: Record<string, MountainRange> = {};
  (res.ranges ?? []).forEach((r, i) => {
    const id = uid('range-');
    ranges[id] = {
      id,
      name: t('Mountain range {n}', { n: i + 1 }),
      lines: [{ id: uid('crest-'), points: evenSpacing(simplifyPath(r.points, 1.5), 12) }],
      heightM: r.heightM,
      widthKm: r.widthKm,
      irregularity: 0.6,
      asymmetry: 0,
      seed: Math.floor(mulberry32(seed + i)() * 1e9),
      locked: false,
    };
  });
  return ranges;
}

/**
 * The generator's rivers as the map's paths, of the colour rivers are drawn in, each as wide as it
 * truly is (the map draws it a fine line from afar: see minHw in shaders.ts), ending in the sea or
 * joined to the river it flows into. On a map of ordinary size they wind over their floodplains as
 * rivers of their width do (see riverCourses.ts); a great flat map (`greatMap`, made at its true
 * size) has too many, its cells too coarse for their bends: it keeps the generator's courses, and
 * leaves out the least of them from afar (see RIVER_MIN_PX in shaders.ts).
 */
export function riverPaths(model: TerrainModel, rivers: GenResult['rivers'], greatMap: boolean, color: string, seed: number): PathFeature[] {
  const traced = rivers
    .map((river) => ({ points: (greatMap ? evenSpacing(simplifyPath(chaikin(river.points, 2), 0.6), 5) : simplifyPath(river.points, 0.2)) as Vec2[], width: Math.max(0.004, river.widthKm / model.geo.cellKm) }))
    .filter((r) => r.points.length >= 2);
  const laid = greatMap ? traced.map((r) => ({ ...r, into: null })) : layRivers(model, traced, seed);
  const ids = laid.map(() => uid('path-'));
  const outlets = riverOutlets(laid, ids);
  return laid.map((r, i) => {
    const shift = model.geo.wrapX(r.points[0][0]) - r.points[0][0];
    const outlet = outlets[i];
    return {
      id: ids[i],
      kind: 'river',
      points: r.points.map(([x, y]) => [x + shift, y]),
      width: r.width,
      physicalWidth: true,
      ...(greatMap ? { lesser: true } : {}),
      ...(outlet ? { outlet } : {}),
      color,
      style: 'solid',
      taper: true,
      name: '',
      hidden: false,
      locked: false,
    };
  });
}

/**
 * A great map's rivers have names, the greatest of them (a third). (Roads between its towns are not
 * made yet.)
 */
export function withNamesOfGreatest(rivers: PathFeature[], seed: number): PathFeature[] {
  const nameRnd = mulberry32(seed ^ 0x51f15e);
  const byWidth = rivers.slice().sort((a, b) => b.width - a.width);
  const names = new Map<string, string>();
  for (const f of byWidth.slice(0, Math.ceil(byWidth.length / 3))) names.set(f.id, makeName('river', nameRnd));
  return rivers.map((f) => (names.has(f.id) ? { ...f, name: names.get(f.id)! } : f));
}
