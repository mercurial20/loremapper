import { clamp, smoothstep } from '../../../../core/math';
import { Simplex3, subSeed } from '../../../../core/noise3';
import { climate } from '../../../gen/climate';
import { sketchClimate } from '../../../gen/sketch';
import { distanceField, dyKm, makeGrid, resample, type Grid } from '../../../gen/grid';
import { accumulate, drain, erode, steepest, traceRivers } from '../../../gen/hydrology';
import { applyBelts } from '../../../gen/realBelts';
import { regionalRelief, type RegionLayout } from '../../../gen/region';
import { cartographicWidthForFlow } from '../../../../model/rivers';
import type { GenRiver, Progress, Template } from '../../contract';
import { paintBiomes } from './biomes';
import { MANY_RIVERS } from './constants';
import type { EngineResult, GenParams } from './params';
import { carveRivers } from './rivers';

/**
 * A region at its true size: land, belts and rivers as large as on Earth (see terrain/gen/region.ts), then
 * the same climate, rivers and biomes as a world.
 */
export function generateRegion(p: GenParams, rg: Grid, mid: Grid, full: Grid, progress: Progress): EngineResult {
  const N = mid.w * mid.h;
  const t = p.template ?? 'none';
  const regionKinds: Template[] = ['part', 'coast', 'peninsula', 'inland', 'isle', 'crater', 'innerSea', 'shattered', 'mainland'];
  const layout: RegionLayout = regionKinds.includes(t) ? (t as RegionLayout) : p.type === 'pangaea' ? 'pangaea' : p.type === 'archipelago' ? 'archipelago' : 'continents';
  const reg = regionalRelief(rg, {
    layout,
    seed: p.seed,
    cellKm: p.flat!.cellKm!,
    landFraction: p.landFraction,
    mountains: p.mountains,
    ranges: p.ranges ?? 0.5,
    roughness: p.roughness,
    maxElevation: p.maxElevation,
    maxDepth: Math.max(200, p.seaLevel - p.minElevation),
    plan: p.plan,
    progress,
  });
  // the relief on the working grid: averaged over its cells
  const f = Math.round(mid.step / rg.step);
  // (always a copy: tracing the rivers fills every hollow up to its spill, and on the map itself each
  // would stand as a level shelf)
  const h = f === 1 ? reg.h.slice() : new Float32Array(N);
  if (f > 1)
    for (let j = 0; j < mid.h; j++)
      for (let i = 0; i < mid.w; i++) {
        let sum = 0;
        let n = 0;
        for (let y = j * f; y < Math.min(rg.h, (j + 1) * f); y++)
          for (let x = i * f; x < Math.min(rg.w, (i + 1) * f); x++) {
            sum += reg.h[y * rg.w + x];
            n++;
          }
        h[j * mid.w + i] = sum / Math.max(1, n);
      }
  const land = Uint8Array.from(h, (v) => (v > 0 ? 1 : 0));
  const isCoast = new Uint8Array(N);
  for (let j = 0; j < mid.h; j++)
    for (let i = 0; i < mid.w; i++) {
      const k = j * mid.w + i;
      if (i + 1 < mid.w && land[k] !== land[k + 1]) isCoast[k] = isCoast[k + 1] = 1;
      if (j + 1 < mid.h && land[k] !== land[k + mid.w]) isCoast[k] = isCoast[k + mid.w] = 1;
    }
  const coastKm = distanceField(mid, isCoast, 4000).dist;

  progress('Simulating climate', 0);
  const proj = mid.proj!;
  const climateLat = (lat: number) => ((p.flat!.climateLatDeg + (lat / Math.max(1e-6, proj.lat(0))) * (p.flat!.climateSpanDeg / 2)) * Math.PI) / 180;
  // (a region's rain is smoothed over tens of km, not a planet's hundred and more: a range's rain
  // shadow shows)
  const regionKm = Math.max(full.W, full.H) * p.flat!.cellKm!;
  const clim = climate(mid, h, coastKm, { warmth: p.warmth ?? 0, wetness: p.wetness ?? 0, winds: true, seed: subSeed(p.seed, 50), climateLat, wind: p.wind, rainBlurKm: p.plan ? 40 : Math.min(80, Math.max(25, regionKm * 0.08)), rainScale: p.plan?.winds ? 1.15 : 0.95 + 0.5 * smoothstep(500, 3000, regionKm), winds2: p.plan?.winds });
  if (p.plan?.climate) sketchClimate({ land: [], climate: p.plan.climate }, mid, clim.temp, clim.rain);

  // ---- rivers: as wide as the water they carry (about 4.5·√Q metres; 300 mm a year of runoff)
  progress('Tracing rivers', 0);
  const drained = steepest(mid, h, drain(mid, h, 'winding'));
  const flow = accumulate(mid, drained, clim.rain);
  let maxFlow = 1;
  for (let k = 0; k < N; k++) if (h[k] > 0 && flow[k] > maxFlow) maxFlow = flow[k];
  const cellKm = dyKm(full);
  const manyRivers = p.rivers > MANY_RIVERS;
  const rivers: GenRiver[] =
    p.rivers <= 0
      ? []
      : traceRivers(
          mid,
          drained,
          flow,
          h,
          p.rivers,
          // a great map is asked for many more rivers than a region (as many as its land holds): the
          // least of them drain less of it in proportion, and their heads stand some 20 km apart on
          // the ground, not a share of the map
          Math.max(40, maxFlow * 0.004 * (manyRivers ? MANY_RIVERS / p.rivers : 1)),
          manyRivers ? Math.max(3, Math.round(20 / dyKm(mid))) : undefined,
        ).map((r) => {
          const q = 0.01 * r.area;
          return { points: r.points, widthKm: 0.0045 * Math.sqrt(q), widthCells: cartographicWidthForFlow(q, cellKm) };
        });

  // ---- full resolution
  progress('Adding detail', 0);
  const up = (a: Float32Array, kind: 'catmull' | 'bspline') => (rg.step === 1 ? a.slice() : resample(a, rg, full, kind));
  const height = up(reg.h, 'catmull');
  // the coast: on the full grid it follows the land's signed distance to it, interpolated
  // smoothly and a little uneven at the scale of the coarser cells (not their staircase)
  const coastF = rg.step === 1 ? null : resample(reg.coastSigned, rg, full, 'bspline');
  const coastN = new Simplex3(subSeed(p.seed, 63));
  const rgKm = p.flat!.cellKm! * rg.step;
  for (let k = 0; k < height.length; k++) {
    let wasLand: boolean;
    if (!coastF) wasLand = !!reg.land[k];
    else {
      const x = k % full.w;
      const y = (k / full.w) | 0;
      wasLand = coastF[k] + 0.45 * rgKm * coastN.fbm(x / 3.1, y / 3.1, 0.5, 1, 2) > 0;
    }
    height[k] = wasLand ? Math.max(1, height[k]) : Math.min(-2, height[k]);
  }
  const relief = up(reg.rangeRelief, 'bspline');
  // a region made on a grid twice as coarse: its ranges, stretched to the map's own cells, would
  // show smooth facets close up; the water cuts their small valleys again on the map's grid (only
  // round the ranges, where the cut shows)
  if (rg.step > 1 && reg.ranges.length) {
    progress('Carving fine valleys', 0);
    const carveBy = relief;
    let x0 = full.w;
    let y0 = full.h;
    let x1 = -1;
    let y1 = -1;
    for (let k = 0; k < relief.length; k++)
      if (carveBy[k] > 30) {
        const x = k % full.w;
        const y = (k / full.w) | 0;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    if (x1 > x0 && y1 > y0) {
      const win = makeGrid(full.W, full.H, full.R, 1, { x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }, full.proj);
      const hw = new Float32Array(win.w * win.h);
      for (let j = 0; j < win.h; j++) for (let i = 0; i < win.w; i++) hw[j * win.w + i] = height[(y0 + j) * full.w + x0 + i];
      const before = hw.slice();
      // (a drawn layout: its ground uneven in proportion to its slope, so water on it branches rather
      // than running in parallel lines, and cut harder: its valleys as fine as the map's own cell)
      if (p.plan) {
        const pn = new Simplex3(subSeed(p.seed, 64));
        const at = (i: number, j: number) => before[Math.min(win.h - 1, Math.max(0, j)) * win.w + Math.min(win.w - 1, Math.max(0, i))];
        for (let j = 0; j < win.h; j++)
          for (let i = 0; i < win.w; i++) {
            const k = j * win.w + i;
            if (before[k] <= 0) continue;
            const slopeCell = Math.hypot(at(i + 1, j) - at(i - 1, j), at(i, j + 1) - at(i, j - 1)) / 2;
            hw[k] += slopeCell * (1.5 * pn.fbm((x0 + i) / 5, (y0 + j) / 5, 0.5, 1, 2) + 1.2 * pn.fbm((x0 + i) / 14, (y0 + j) / 14, 3.5, 1, 2));
          }
      }
      const iters = p.plan ? 12 : 8;
      erode(win, hw, null, iters, p.plan ? 0.08 : 0.045, (i) => progress('Carving fine valleys', (i + 1) / iters));
      for (let j = 0; j < win.h; j++)
        for (let i = 0; i < win.w; i++) {
          const k = (y0 + j) * full.w + x0 + i;
          if (height[k] <= 0) continue;
          // in the ranges, fading out over their foothills
          const t = smoothstep(30, 400, carveBy[k]);
          const cut = (before[j * win.w + i] - hw[j * win.w + i]) * t;
          height[k] -= cut;
          relief[k] = Math.max(0, relief[k] - cut);
        }
    }
  }
  // (real mountains again at the map's own cell: the same land as on the coarser grid, finer)
  if (p.plan?.belts) applyBelts(full, p.flat!.cellKm!, p.plan.belts, height, subSeed(p.seed, 411));
  carveRivers(full, height, rivers, cellKm);
  // hollows for a drawn layout's lakes, dug after the rivers: a river across one is its outlet
  if (p.plan?.basins) {
    const bn = new Simplex3(subSeed(p.seed, 65));
    for (const q of p.plan.basins) {
      const cx = q.u * full.w;
      const cy = q.v * full.h;
      const a = (q.deg * Math.PI) / 180;
      const r = Math.ceil((1.6 * Math.max(q.rxKm, q.ryKm)) / cellKm);
      for (let j = Math.max(0, Math.floor(cy) - r); j <= Math.min(full.h - 1, Math.floor(cy) + r); j++)
        for (let i = Math.max(0, Math.floor(cx) - r); i <= Math.min(full.w - 1, Math.floor(cx) + r); i++) {
          const k = j * full.w + i;
          if (height[k] <= 0) continue;
          const dx = (i + 0.5 - cx) * cellKm;
          const dy = (j + 0.5 - cy) * cellKm;
          const al = (dx * Math.cos(a) + dy * Math.sin(a)) / q.rxKm;
          const ac = (-dx * Math.sin(a) + dy * Math.cos(a)) / q.ryKm;
          const d = Math.hypot(al, ac) * (1 + 0.3 * bn.fbm((i * cellKm) / Math.max(12, q.ryKm), (j * cellKm) / Math.max(12, q.ryKm), 7.5, 1, 3, 0.55));
          if (d < 1.5) height[k] = Math.max(3, height[k] - q.depthM * (1 - smoothstep(0.55, 1.5, d)));
        }
    }
  }

  progress('Painting biomes', 0);
  const bw = Math.ceil(full.w / 2);
  const bh = Math.ceil(full.h / 2);
  const biome = p.biomes ? paintBiomes(p, mid, h, clim, coastKm, flow, maxFlow, rivers, { x0: 0, y0: 0, w: bw, h: bh }) : null;
  const maxE = p.maxElevation;
  for (let k = 0; k < height.length; k++) height[k] = clamp(p.seaLevel + height[k], p.minElevation, p.seaLevel + maxE);

  for (let k = 0; k < relief.length; k++) relief[k] = Math.max(0, Math.min(relief[k], height[k] - p.seaLevel));
  progress('Done', 1);
  return {
    height,
    biome,
    biomeRegion: { x0: 0, y0: 0, w: bw, h: bh },
    region: { x0: 0, y0: 0, w: full.w, h: full.h },
    rivers,
    // (a drawn layout's mountains are plain terrain: there is more to them than lines could rebuild)
    ranges: p.plan ? [] : reg.ranges.map((r) => ({ points: r.points, heightM: r.heightM, widthKm: r.widthKm })),
    relief: p.plan ? undefined : relief,
  };
}
