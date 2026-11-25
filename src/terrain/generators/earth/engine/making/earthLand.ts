import { clamp } from '../../../../../core/math';
import { subSeed } from '../../../../../core/noise3';
import { climate } from '../../../../gen/climate';
import type { Shape } from '../../../../gen/sketch';
import { distanceField } from '../../../../gen/grid';
import type { Lakes } from '../../../../gen/hydrology';
import { earth } from '../earth';
import { LAND_LEAST, fineJobs, fineLand, holds, jobsOn, landOn, ownersOn, planOf, quilt, type Target } from '../pieces';
import type { Job } from '../tiles';
import { EARTH_RAISE, PLAN_CELLS } from '../constants';
import type { LakeKind } from '../craters';
import type { Draft, EarthOptions } from '../params';
import type { Relief } from './firstRelief';
import type { Shaped } from './landAndSea';
import type { Making } from './making';

/** A map's land as the real Earth has it, on the working grid: its shape and its relief as the other stages take them, the ground itself, and the same land on the map's own cells where they are finer. */
export interface EarthLand {
  shaped: Shaped;
  relief: Relief;
  ground: Float32Array;
  fine: { h: Float32Array; lake: Int32Array } | null;
}

/**
 * The land itself from the real Earth (see pieces.ts), by the map's plan (`d`: this same map as
 * the generator makes it by its own rules, coarsely). Whole pieces of the Earth are found that fit
 * the plan and sewn; here they are read at the working grid's cells and the map's own, and joined.
 * The land's shape, its shores and its lakes are then the Earth's; the climate, the rivers and the
 * land cover are worked out on it as on any land. Stops once, to be given the cells of the places
 * it needs; null where they could not be had.
 */
export function* landOfEarth(m: Making, options: EarthOptions, d: Draft): Generator<Job[], EarthLand | null, Float32Array[] | undefined> {
  const { p, progress, flatKm, WW, WH, ox, oy, rx0, ry0, rw, rh, midStep, mid, N, climOptsOf } = m;
  const e = earth()!;
  progress('Laying the land', 0);
  // the plan on the canvas's cells (two of the draft's a side: a block of the plan is an eighth of the map)
  const cw = Math.ceil(d.w / 2);
  const ch = Math.ceil(d.h / 2);
  const wanted = new Float32Array(cw * ch).fill(NaN);
  for (let j = 0; j < ch; j++)
    for (let i = 0; i < cw; i++) {
      let all = 0;
      let count = 0;
      let sum = 0;
      for (let b = 0; b < 2; b++)
        for (let a = 0; a < 2; a++) {
          if (2 * i + a >= d.w || 2 * j + b >= d.h) continue;
          const v = d.land[(2 * j + b) * d.w + 2 * i + a];
          all++;
          if (v > 0) {
            count++;
            sum += v;
          }
        }
      if (all) wanted[j * cw + i] = 2 * count >= all ? Math.max(1, sum / count) : -1;
    }
  // (a map whose draft has the sea all along its frame is a map of land in the sea: its land keeps off the frame)
  const mx0 = Math.round(ox / (d.cellKm / p.flat!.cellKm!)) - d.x0;
  const my0 = Math.round(oy / (d.cellKm / p.flat!.cellKm!)) - d.y0;
  const mw = Math.round(flatKm / d.cellKm / (Math.max(p.W, p.H) / p.W));
  const mh = Math.round(flatKm / d.cellKm / (Math.max(p.W, p.H) / p.H));
  let dry = 0;
  for (let j = my0; j < my0 + mh; j++)
    for (let i = mx0; i < mx0 + mw; i++) {
      if (i < 0 || j < 0 || i >= d.w || j >= d.h) continue;
      if ((i < mx0 + 2 || j < my0 + 2 || i >= mx0 + mw - 2 || j >= my0 + mh - 2) && d.land[j * d.w + i] > 0) dry++;
    }
  const mapOn = { x0: mx0 / 2, y0: my0 / 2, x1: (mx0 + mw) / 2, y1: (my0 + mh) / 2 };
  const island = dry <= 0.005 * 4 * (mw + mh) ? mapOn : undefined;
  const laid = quilt(e, planOf(wanted, cw, ch), flatKm / (PLAN_CELLS / 2), { seed: subSeed(p.seed, 300), allLand: p.landFraction >= 0.995, fold: options.fold, withheld: options.withheld, island });
  options.laid?.(
    laid.pieces.map((q) => ({ lat: q.lat, lon: q.lon })),
    { laid, map: mapOn, wanted: { h: wanted, w: cw } },
  );
  const hold = holds(laid);
  // (the map's cells to one of the draft's; a grid's place on the canvas)
  const times = d.cellKm / p.flat!.cellKm!;
  const target = (x0: number, y0: number, step: number, w: number, h: number): Target => ({ x0: (x0 / times - d.x0) / 2, y0: (y0 / times - d.y0) / 2, cell: step / times / 2, w, h });
  const tm = target(mid.x0, mid.y0, mid.step, mid.w, mid.h);
  const ownM = ownersOn(laid, hold, tm);
  const jobsM = jobsOn(laid, tm, (q, k) => ownM[k] === q, 1);
  // (a map finer than the working grid: the same places read finer again, over the map alone)
  const tf = midStep > 1 ? target(rx0, ry0, 1, rw, rh) : null;
  const jobsF = tf ? fineJobs(laid, hold, tf) : [];
  const cells = yield [...jobsM, ...jobsF];
  // (the tiles could not be had: the map is the generator's own)
  if (!cells) return null;
  progress('Laying the land', 0.6);
  const landM = landOn(laid, tm, ownM, jobsM, cells.slice(0, jobsM.length));
  const fine = tf ? fineLand(laid, hold, tf, jobsF, cells.slice(jobsM.length), landM, tm) : null;
  // The mountains asked for. The land's heights are the Earth's own, and its highest summit is
  // what the pieces happen to hold. It is brought no higher than the height asked for ("up to"),
  // the whole land lowered in proportion; and where more than the usual is asked for (the
  // setting above its middle) the land is raised toward it, by no more than EARTH_RAISE at the
  // setting's end: a land half as high again is the Earth's land still, twice as high is not.
  {
    const asked = 0.95 * clamp(p.mountains, 0, 1) * p.maxElevation;
    let top = 0;
    for (let j = 0; j < mid.h; j++) {
      const y = mid.y0 + (j + 0.5) * mid.step;
      if (y < ry0 || y >= ry0 + rh) continue;
      for (let i = 0; i < mid.w; i++) {
        const x = mid.x0 + (i + 0.5) * mid.step;
        if (x >= rx0 && x < rx0 + rw && landM.h[j * mid.w + i] > top) top = landM.h[j * mid.w + i];
      }
    }
    const most = 1 + (EARTH_RAISE - 1) * clamp((p.mountains - 0.4) / 0.6, 0, 1);
    const gain = top > 0 ? Math.min(most, Math.max(0.05, asked / top)) : 1;
    if (gain !== 1) {
      for (let k = 0; k < landM.h.length; k++) if (landM.h[k] > 0) landM.h[k] = Math.max(LAND_LEAST, landM.h[k] * gain);
      if (fine) for (let k = 0; k < fine.h.length; k++) if (fine.h[k] > 0) fine.h[k] = Math.max(LAND_LEAST, fine.h[k] * gain);
      for (let l = 0; l < landM.level.length; l++) landM.level[l] = Math.max(LAND_LEAST, landM.level[l] * gain);
    }
  }
  const hM = new Float32Array(landM.h);
  const landMask = Uint8Array.from(hM, (v) => (v > 0 ? 1 : 0));
  const isCoast = new Uint8Array(N);
  for (let j = 0; j < mid.h; j++)
    for (let i = 0; i < mid.w; i++) {
      const k = j * mid.w + i;
      const r = i + 1 < mid.w ? k + 1 : k;
      const dn = j + 1 < mid.h ? k + mid.w : k;
      if (landMask[r] !== landMask[k]) isCoast[k] = isCoast[r] = 1;
      if (landMask[dn] !== landMask[k]) isCoast[k] = isCoast[dn] = 1;
    }
  const coast = distanceField(mid, isCoast, 4000).dist;
  const air = d.air;
  const clim = climate(mid, hM, coast, climOptsOf(air ? (i, j) => air((mid.x0 + (i + 0.5) * mid.step) / WW, (mid.y0 + (j + 0.5) * mid.step) / WH) : undefined));
  // (the lakes the Earth's own data holds: each a level water; in a dry land a lake's water ends in it)
  const kinds: LakeKind[] = landM.level.map(() => 'basin');
  const lakesM: Lakes | null = kinds.length ? { id: landM.lake, closed: new Uint8Array(kinds.length), drop: new Float32Array(kinds.length) } : null;
  if (lakesM) {
    const rain = new Float32Array(kinds.length);
    const count = new Float32Array(kinds.length);
    for (let k = 0; k < N; k++) {
      const l = landM.lake[k];
      if (l < 0) continue;
      rain[l] += clim.rain[k];
      count[l]++;
    }
    for (let l = 0; l < kinds.length; l++) lakesM.closed[l] = rain[l] / Math.max(1, count[l]) < 0.4 ? 1 : 0;
  }
  // (nothing of the generator's own relief is on this land: what stands for it below is level ground)
  const none = new Float32Array(N);
  return {
    shaped: { s: null as unknown as Shape, t: 0, land: landMask, coastKm: coast, lakeId: landM.lake, lakeKind: kinds, lakeDeep: [] },
    relief: { h: hM, U: none, rug: none, built: none, baseMid: null, clim, erosionRain: clim.rain.map((r) => Math.max(0.4, r)), rel: none, relB: null, hid: none, hidB: null, soft: (v: number) => v, edge: null, ranged: false, maxE: p.maxElevation, rough: clamp(p.roughness, 0, 1), lakes: lakesM, lakeLevel: Float32Array.from(landM.level), strike: none, ageM: none, agedM: none, oro: none, anc: none },
    ground: landM.h,
    fine,
  };
}
