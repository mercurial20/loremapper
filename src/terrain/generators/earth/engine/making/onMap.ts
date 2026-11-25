import { dyKm, resample, sampleAt } from '../../../../gen/grid';
import { accumulate, diffuse, erode, hiddenRelief, steadyState } from '../../../../gen/hydrology';
import type { GenRiver } from '../../../contract';
import { ERODE_K, MAX_SLOPE_M_PER_KM, THETA } from '../constants';
import { carvedLand } from './carvedLand';
import { creepOver } from './creep';
import type { EarthLand } from './earthLand';
import { laidLand } from './laidLand';
import { lakeShores } from './lakeShores';
import type { Made, Making, MapLakes } from './making';
import { frameFor, traceFull, type MapGrid } from './mapCells';
import { drainOver, riversOn, settleWater } from './water';

/** What the map's own cells are given: their heights, the rivers, and (land laid from the Earth) the level its rivers' water stands at (see `carveRivers`). */
export interface OnMap {
  height: Float32Array;
  rivers: GenRiver[];
  riverLevel: Float32Array | null;
}

/**
 * Land laid from the Earth: on the map's own cells as it was read there (a map finer than the
 * working grid), else the working grid's own; then its water (`bare`: its hollows left as they are).
 */
export function earthOnMap(m: Making, made: Made, mg: MapGrid, own: MapLakes, real: EarthLand, bare: boolean, rivers: GenRiver[]): OnMap {
  const { p, progress, mid } = m;
  const { shaped } = made;
  const { clim, lakes } = made.relief;
  const { full, same } = mg;
  let riverLevel: Float32Array | null = null;
  let height: Float32Array;
  const fw = full.w;
  let lakeIdF: Int32Array;
  if (real.fine) {
    height = new Float32Array(real.fine.h);
    lakeIdF = real.fine.lake;
  } else {
    height = new Float32Array(fw * full.h);
    lakeIdF = new Int32Array(fw * full.h).fill(-1);
    const i0 = Math.round((full.x0 - mid.x0) / mid.step);
    const j0 = Math.round((full.y0 - mid.y0) / mid.step);
    for (let j = 0; j < full.h; j++)
      for (let i = 0; i < fw; i++) {
        const k = (j0 + j) * mid.w + i0 + i;
        height[j * fw + i] = real.ground[k];
        if (lakes) lakeIdF[j * fw + i] = lakes.id[k];
      }
  }
  own.lakes = lakes ? { id: lakeIdF, closed: lakes.closed, drop: lakes.drop } : null;
  const frame = frameFor(m, made, mg, height);
  const water = bare ? { lakes: own.lakes, levels: own.levels, sinks: null } : settleWater(m, shaped, clim, full, height, own.lakes, own.levels, frame?.shut ?? null, true);
  own.lakes = water.lakes;
  own.levels = new Float32Array(water.levels);
  if (own.lakes) for (let k = 0; k < height.length; k++) if (own.lakes.id[k] >= 0) height[k] = own.levels[own.lakes.id[k]];
  progress('Tracing rivers', 0);
  if (p.rivers > 0) {
    // (the water's ways are found over the land with its small hollows full; the land itself stays as the Earth has it)
    riverLevel = height.slice();
    const over = drainOver(full, riverLevel, own.lakes, frame?.shut, water.sinks);
    const A = accumulate(full, over.d, same ? clim.rain : resample(clim.rain, mid, full, 'bspline'), undefined, frame?.inflows[1], over.ends);
    let mA = 1;
    for (let k = 0; k < A.length; k++) if (height[k] > 0 && A[k] > mA) mA = A[k];
    rivers = riversOn(m, full, over.d, A, riverLevel, mA, own.lakes);
  }
  return { height, rivers, riverLevel };
}

/**
 * A map finer than the working grid (but for the quickest setting): its valleys and its coast are
 * worked out again on the map's own grid. The land's small valleys, a cell or two wide, are cut by
 * the same balance of uplift and rivers that cut the great ones, and the coast has its bays and
 * capes down to the cell.
 */
export function refinedOnMap(m: Making, made: Made, mg: MapGrid, own: MapLakes, rivers: GenRiver[]): OnMap {
  const { p, progress, realism, piece, midStep, mid, N } = m;
  const { shaped } = made;
  const { s, t, land } = shaped;
  const { h, U, built, clim, erosionRain, soft, lakeLevel } = made.relief;
  const { full, nD, FT, fineF } = mg;
  let height: Float32Array;
  // the coast: how far each cell lies inside the land (positive) or the sea, enlarged smoothly,
  // with bays and capes finer than the working grid's cells
  const side = new Float32Array(N);
  // (a pocket of sea made land stays land: as far inside the land as it lay under the sea)
  for (let k = 0; k < N; k++) {
    const v = s.landness[k] - t;
    side[k] = land[k] ? Math.max(0.02, v < 0 ? 0.05 - 0.5 * v : v) : Math.min(-0.02, v);
  }
  const sideF = resample(side, mid, full, 'bspline');
  const hF = resample(h, mid, full, 'catmull');
  const builtF = resample(built, mid, full, 'bspline');
  const UF = resample(U, mid, full, 'bspline');
  const rainF = resample(erosionRain, mid, full, 'bspline');
  const fw = full.w;
  const fh = full.h;
  // (a piece of a continent asked for as land all over has no sea)
  const allLand = !!piece && p.landFraction >= 0.995;
  const isLand = new Uint8Array(fw * fh);
  for (let j = 0; j < fh; j++)
    for (let i = 0; i < fw; i++) {
      const k = j * fw + i;
      const x = FT.cosLat[j] * FT.cosLon[i];
      const y = FT.cosLat[j] * FT.sinLon[i];
      const z = FT.sinLat[j];
      // (the coast moves by about a cell of the working grid at most: by how fast the field
      // changes across it here)
      const l = sideF[j * fw + (full.wrap ? (i - 1 + fw) % fw : Math.max(0, i - 1))];
      const r = sideF[j * fw + (full.wrap ? (i + 1) % fw : Math.min(fw - 1, i + 1))];
      const u = sideF[Math.max(0, j - 1) * fw + i];
      const d = sideF[Math.min(fh - 1, j + 1) * fw + i];
      const grad = Math.hypot(r - l, d - u) / 2;
      const v = sideF[k] + 1.6 * midStep * grad * nD.fbm(x, y, z, fineF * 0.6, 3, 0.6);
      isLand[k] = v > 0 || allLand ? 1 : 0;
      // (a cell the coast gave to the land stands just above the sea, one it took just under)
      hF[k] = isLand[k] ? Math.max(2, hF[k]) : Math.min(-3, hF[k]);
    }
  const frame = frameFor(m, made, mg, hF);
  own.lakes = lakeShores(m, made, mg, isLand);
  if (laidLand(m, made, mg, own, isLand, hF, frame?.shut ?? null) || carvedLand(m, made, mg, own, isLand, hF)) {
    height = hF;
    if (own.lakes) for (let k = 0; k < height.length; k++) if (own.lakes.id[k] >= 0) height[k] = own.levels[own.lakes.id[k]];
    progress('Tracing rivers', 0);
    if (p.rivers > 0) rivers = traceFull(m, mg, height, resample(clim.rain, mid, full, 'bspline'), frame, own.lakes);
  } else {
    const hidF = hiddenRelief(full, UF, rainF, { theta: THETA, maxSlope: MAX_SLOPE_M_PER_KM });
    if (own.lakes) for (let k = 0; k < hidF.length; k++) if (own.lakes.id[k] >= 0) hidF[k] = 0;
    if (own.lakes) {
      const low = new Float32Array(lakeLevel.length).fill(Infinity);
      for (let k = 0; k < builtF.length; k++) if (own.lakes.id[k] >= 0) low[own.lakes.id[k]] = Math.min(low[own.lakes.id[k]], builtF[k]);
      for (let k = 0; k < builtF.length; k++) if (own.lakes.id[k] >= 0) builtF[k] = low[own.lakes.id[k]];
    }
    const relF = steadyState(full, hF, UF, rainF, { theta: THETA, maxSlope: MAX_SLOPE_M_PER_KM, passes: 1, lakes: own.lakes, frame: frame && { shut: frame.shut, base: frame.bases[0], inflow: frame.inflows[0] } }, () => progress('Carving fine valleys', 0.6));
    height = hF;
    for (let k = 0; k < height.length; k++) if (isLand[k]) height[k] = Math.max(1, soft(builtF[k] + relF[k] + hidF[k]));
    if (own.lakes) {
      own.levels = new Float32Array(lakeLevel.length);
      for (let k = 0; k < height.length; k++) if (own.lakes.id[k] >= 0) own.levels[own.lakes.id[k]] = height[k];
    }
    // (soil creep rounds the land between the smallest valleys)
    creepOver(full, height, isLand, UF);
    diffuse(full, height, 1);
    if (realism === 'ultra') erode(full, height, rainF, 6, ERODE_K, (i) => progress('Carving fine valleys', 0.6 + (0.4 * (i + 1)) / 6));
    if (own.lakes) for (let k = 0; k < height.length; k++) if (own.lakes.id[k] >= 0) height[k] = own.levels[own.lakes.id[k]];
    // the rivers, traced along the valleys they run in
    progress('Tracing rivers', 0);
    if (p.rivers > 0) rivers = traceFull(m, mg, height, resample(clim.rain, mid, full, 'bspline'), frame, own.lakes);
  }
  return { height, rivers, riverLevel: null };
}

/** Any other map: the working grid's land enlarged smoothly, with bumps where it is rough; a flat map's valleys are then carved on its own grid. */
export function enlargedOnMap(m: Making, made: Made, mg: MapGrid, own: MapLakes, rivers: GenRiver[]): OnMap {
  const { p, progress, realism, apron, mid } = m;
  const { h, rug, clim, rough } = made.relief;
  const { full, same, nD, FT, fineF } = mg;
  const height = same ? h.slice() : resample(h, mid, full, 'catmull');
  const rugF = same ? rug : resample(rug, mid, full, 'bspline');
  const coarseH = same ? null : h;
  // the bumps are about seven cells across, so their height scales with the cell: the same
  // slopes on a planet's ~10 km cells and a regional map's 250 m ones, as in real terrain
  // (300 m bumps every 1.7 km would make a regional map's every plain look like badlands)
  const amp = (40 + 260 * rough) * Math.min(1, dyKm(full) / 9);
  for (let j = 0; j < full.h; j++)
    for (let i = 0; i < full.w; i++) {
      const k = j * full.w + i;
      let v = height[k];
      const x = FT.cosLat[j] * FT.cosLon[i];
      const y = FT.cosLat[j] * FT.sinLon[i];
      const z = FT.sinLat[j];
      // keep the coastline where the working grid put it
      const wasLand = coarseH ? sampleAt(coarseH, mid, full.x0 + i + 0.5, full.y0 + j + 0.5) > 0 : v > 0;
      const r = rugF[k];
      if (wasLand && r > 0.06) v += r * r * amp * nD.fbm(x, y, z, fineF, 2);
      height[k] = wasLand ? Math.max(1, v) : Math.min(-2, v);
    }
  // (the lakes: level, as the working grid has them)
  own.lakes = lakeShores(m, made, mg, null);
  const level = () => {
    if (own.lakes) for (let k = 0; k < height.length; k++) if (own.lakes.id[k] >= 0) height[k] = height[k] > 0 ? own.levels[own.lakes.id[k]] : ((own.lakes.id[k] = -1), height[k]);
  };
  level();
  // (a flat map's valleys carved on the map's own grid; its rivers then run in them)
  const isLand = Uint8Array.from(height, (v) => (v > 0 ? 1 : 0));
  const real = laidLand(m, made, mg, own, isLand, height, frameFor(m, made, mg, height)?.shut ?? null) || carvedLand(m, made, mg, own, isLand, height);
  if (real) level();
  if (realism === 'ultra' && !real) {
    // fine valleys cut into the full-resolution relief, then rivers that follow them
    const rainF = resample(clim.rain, mid, full, 'bspline');
    erode(full, height, rainF, 10, ERODE_K, (i) => progress('Carving fine valleys', (i + 1) / 10));
    level();
    progress('Tracing rivers', 0);
    if (p.rivers > 0) rivers = traceFull(m, mg, height, rainF, frameFor(m, made, mg, height), own.lakes);
  } else if ((apron || real) && p.rivers > 0) rivers = traceFull(m, mg, height, same ? clim.rain : resample(clim.rain, mid, full, 'bspline'), frameFor(m, made, mg, height), own.lakes);
  return { height, rivers, riverLevel: null };
}
