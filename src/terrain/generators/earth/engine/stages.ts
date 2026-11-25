import { clamp } from '../../../../core/math';
import { dyKm, sampleAt } from '../../../gen/grid';
import type { GenRiver, Progress } from '../../contract';
import { dryOut, paintBiomes, paintSurface } from './biomes';
import { REGION_FULL_CELLS } from './constants';
import { fromEarth, generate } from './generator';
import { landOfEarth, type EarthLand } from './making/earthLand';
import { landAbout, raiseRelief } from './making/firstRelief';
import { lakeBeds } from './making/lakeBeds';
import { landAndSea, type Shaped } from './making/landAndSea';
import { makingOf, type Made, type MapLakes } from './making/making';
import { mapGridOf } from './making/mapCells';
import { earthOnMap, enlargedOnMap, refinedOnMap } from './making/onMap';
import { rangeLines } from './making/rangeLines';
import { siteOf } from './making/site';
import { struckBy } from './making/strike';
import { riversOn, waterOn } from './making/water';
import type { EngineResult, GenParams, OnEarth } from './params';
import { generateRegion } from './regionMap';
import { carveRivers } from './rivers';
import type { Job } from './tiles';

/**
 * A map's making, in stages (a stage a file, under making/): each is given what the stages before
 * it made, and says what it makes. With the Earth (`on.from`) the making stops once, when it knows
 * which cells of which places it needs, and goes on when given them (or undefined: they could not
 * be had).
 *
 *   the site          which kind of map, on what world, worked on which grids        site.ts
 *   the land          where land and sea lie; or the land of the real Earth          landAndSea.ts, earthLand.ts
 *   the relief        heights and climate, by uplift against the rivers              firstRelief.ts, strike.ts
 *   the water         where it runs on the working grid, and the rivers              water.ts
 *   the map's cells   the land on the map's own grid, its valleys, its lakes         onMap.ts, laidLand.ts, carvedLand.ts, lakeShores.ts
 *   the rest          river beds, lake beds, land cover, the ranges as lines         rivers.ts, lakeBeds.ts, biomes.ts, rangeLines.ts
 */
export function* stages(p: GenParams, progress: Progress, on: OnEarth | null): Generator<Job[], EngineResult, Float32Array[] | undefined> {
  // ---- the site: where the map lies on its world, and the grids it is worked on
  const site = siteOf(p, progress, on);
  const { realism, whole, piece, given, WW, WH, ox, oy, rx0, ry0, rw, rh, G, midStep, apron, mid } = site;
  // A map made from a drawn plan is a region at its true size, the regional generator's: its
  // relief on the full grid when that is not too big (valleys as fine as the map holds), its
  // climate, rivers and biomes on the working grid.
  if (site.regional) return generateRegion(p, p.W * p.H <= REGION_FULL_CELLS ? G(1) : G(2), mid, G(1), progress);
  const m = makingOf(p, progress, site);

  // ---- the land on the working grid. The map's land is shaped first (its sea level gives the
  // land asked for); a piece of a continent then has the land about it worked out, coarsely, over
  // its whole world: how high that land stands at the map's frame and what rivers it sends across
  // it. Where the map is of that kind and its plan has been made (`on.from`), the land is the
  // real Earth's instead.
  const mapMid = apron ? G(midStep) : null;
  const world = piece && given ? given.coarse : null;
  let real: EarthLand | null = null;
  if (on?.from && fromEarth(p)) {
    real = yield* landOfEarth(m, on.options, on.from);
    // (the tiles could not be had: the map is the generator's own)
    if (!real) return generate(p, progress);
  }
  const about: { shaped: Shaped | null } = { shaped: null };
  const shaped = real ? real.shaped : landAndSea(m, mid, null, mapMid, world ? (known) => void (about.shaped = landAndSea(m, world, known, null)) : undefined);
  const outer = world && about.shaped ? landAbout(m, world, about.shaped) : null;

  // ---- the relief: a meteorite's crater where one fell, then heights and climate
  const struck = struckBy(m, shaped, !!real);
  const relief = real ? real.relief : raiseRelief(m, mid, shaped, outer, false, struck);
  if (on?.draft) {
    // (only the plan was asked for: the land's first draft, and the air of the world about it)
    const air = outer?.air;
    const og = outer?.g;
    on.draft({ cellKm: p.flat!.cellKm!, WW, WH, ox, oy, x0: mid.x0, y0: mid.y0, w: mid.w, h: mid.h, land: relief.h, air: air && og ? (u, v) => sampleAt(air, og, u * WW, v * WH) : null });
    return { height: new Float32Array(0), biome: null, biomeRegion: { x0: 0, y0: 0, w: 0, h: 0 }, region: { x0: 0, y0: 0, w: 0, h: 0 }, rivers: [] };
  }

  // ---- the water on the working grid, and its rivers
  const water = waterOn(m, shaped, relief, !!real);
  const made: Made = { shaped, relief, outer, water };
  // (traced again on the map's own grid where its valleys are worked out there, and where the
  // working grid reaches past the map)
  const sketched: GenRiver[] = realism === 'ultra' || p.rivers <= 0 || apron ? [] : riversOn(m, mid, water.drained, water.flow, relief.h, water.maxFlow, relief.lakes);

  // ---- the map's own cells: the land of the Earth as it was read there; or (a map finer than
  // the working grid, but for the quickest setting) its valleys and coast worked out again; or
  // the working grid's land enlarged
  progress('Adding detail', 0);
  const mg = mapGridOf(m);
  const { full } = mg;
  const own: MapLakes = { lakes: null, levels: relief.lakeLevel };
  const refined = midStep > 1 && realism !== 'easy' && whole && !p.surface;
  const onMap = real ? earthOnMap(m, made, mg, own, real, !!on?.options.bare, sketched) : refined ? refinedOnMap(m, made, mg, own, sketched) : enlargedOnMap(m, made, mg, own, sketched);
  const { height, riverLevel } = onMap;
  let rivers = onMap.rivers;
  // every river runs downhill in its own bed
  carveRivers(full, height, rivers, dyKm(full), riverLevel);
  const lake = lakeBeds(m, shaped, mg, own, height);

  // ---- biomes on the half-resolution biome grid, from climate, terrain and water
  progress('Painting biomes', 0);
  const { h, clim, maxE } = relief;
  const bx0 = Math.floor(rx0 / 2);
  const by0 = Math.floor(ry0 / 2);
  const bw = Math.ceil(rw / 2);
  const bh = Math.ceil(rh / 2);
  let biome: Uint8Array | null = null;
  if (p.surface) {
    // no water: lift the whole relief above sea level, ocean basins and all
    const k = dryOut(h, maxE);
    for (let i = 0; i < height.length; i++) height[i] = k(height[i]);
    rivers = [];
    if (p.biomes) biome = paintSurface(p, mid, h, { x0: bx0, y0: by0, w: bw, h: bh });
  } else if (p.biomes) biome = paintBiomes(p, mid, h, clim, shaped.coastKm, water.flow, water.maxFlow, rivers, { x0: bx0, y0: by0, w: bw, h: bh }, { height, x0: rx0, y0: ry0, w: rw, h: rh, km: dyKm(full) });

  for (let k = 0; k < height.length; k++) height[k] = clamp(p.seaLevel + height[k], p.minElevation, p.seaLevel + maxE);

  // ---- the young ranges as crest lines, with their relief over the land beneath them
  const { ranges, relief: rangeRelief } = rangeLines(m, made, mg, height, lake);
  // (a piece of a continent was made in its world's cells: back to the map's own)
  if (ox || oy) {
    for (const r of rivers) r.points = r.points.map(([x, y]) => [x - ox, y - oy]);
    if (ranges) for (const r of ranges) r.points = r.points.map(([x, y]) => [x - ox, y - oy]);
  }
  progress('Done', 1);
  return {
    height,
    biome,
    biomeRegion: { x0: bx0 - ox / 2, y0: by0 - oy / 2, w: bw, h: bh },
    region: { x0: rx0 - ox, y0: ry0 - oy, w: rw, h: rh },
    rivers,
    ranges,
    relief: rangeRelief,
    lake,
  };
}
