import { clamp, smoothstep } from '../../../../../core/math';
import { subSeed } from '../../../../../core/noise3';
import { distanceField, dyKm, makeGrid, resample, type Grid } from '../../../../gen/grid';
import { accumulate, openHollows, reliefWithin, valleyFloorKm } from '../../../../gen/hydrology';
import { landLibrary, layLand, type LandLevel } from '../realLand';
import { LAID_BLUFF_KM, LAID_CELLS_UNDER, LAID_FINER_ROUGH, LAID_FINER_UNDER, LAID_FLOOR_FROM, LAID_FLOOR_GENTLE, LAID_FLOOR_MOST, LAID_FLOOR_OVER, LAID_FLOOR_RISE, LAID_GAP_FIRST_KM, LAID_GAP_FIRST_M, LAID_GAP_KM, LAID_GAP_M, LAID_GORGE_KM, LAID_GORGE_M, LAID_GORGE_SIDE, LAID_LAKE_DEEP, LAID_LAKE_ICE, LAID_LAKE_KM2, LAID_LAKE_RAIN, LAID_LEAST, LAID_PLAIN, LAID_PLAIN_UNDER, LAID_ROUGH, LAID_SHORE, MAX_SLOPE_M_PER_KM, THETA } from '../constants';
import type { Made, Making, MapLakes } from './making';
import type { MapGrid } from './mapCells';

/**
 * The land's relief from real land (see realLand.ts). The working grid's land gives the
 * broad forms: where the land stands high and low, and how rough it is to be (as much relief
 * as land of its steepness holds, by the laws of rivers). The forms themselves are the Earth's:
 * laid on a canvas of the library's own cells, which depends on the map's place and size and
 * not on its detail, then brought to the map's cells. Level by level: the library's first
 * level lays the ranges and valleys of some km; on a map of finer cells its second lays, over
 * that land's own broad forms, the spurs and gullies of some hundreds of metres.
 */
export function laidLand(m: Making, made: Made, mg: MapGrid, own: MapLakes, isLandF: Uint8Array, hF: Float32Array, shut: Uint8Array | null): boolean {
  const { p, progress, R, WW, WH, proj, mid, N } = m;
  const { shaped } = made;
  const { land } = shaped;
  const { h, U, clim, erosionRain, soft, edge, lakes, ageM, agedM } = made.relief;
  const { drained, ends } = made.water;
  const { full, carving } = mg;
  const lib = landLibrary();
  const base = lib?.levels[0];
  // (on maps whose cells are no more than twice the library's: a map of coarser cells has no
  // room for forms so fine, and its land is carved as before)
  if (!carving || !lib || !base || dyKm(full) > LAID_CELLS_UNDER * base.cellKm) return false;
  progress('Laying the land', 0);
  const law = { theta: THETA, maxSlope: MAX_SLOPE_M_PER_KM };
  // (the ground the first level's broad land smooths away: the relief within it is what is laid)
  const within = (1.25 * base.sigma * base.cellKm) ** 2;
  const landM = new Float32Array(N);
  const dryM = new Float32Array(N);
  const iceM = new Float32Array(N);
  const plainM = new Float32Array(N);
  for (let k = 0; k < N; k++) {
    if (!land[k]) continue;
    landM[k] = 1;
    // (a land as dry as a desert, as wet as a forest's; and one cold enough for the ice of an
    // ice age to have shaped it: a few degrees above freezing today)
    dryM[k] = 1 - smoothstep(0.15, 0.7, clim.rain[k]);
    iceM[k] = smoothstep(7, -3, clim.temp[k]);
    // (low land by the sea and the great rivers is their sediment, level; a plain that stands
    // higher is cut by its streams)
    plainM[k] = LAID_PLAIN * smoothstep(20, 120, h[k]);
  }
  // One level of the library laid on a land: `from` on grid `fromG` (the working grid's land,
  // or the land a coarser level laid), on a canvas whose cells are `ratio` of the map's.
  const lay = (level: LandLevel, ratio: number, from: Float32Array, fromG: Grid, coarse: number, rough: number, seed: number, done: number, share: number) => {
    const P = 8 * level.pool;
    const O = 2 * level.pool;
    const part = P / 4;
    // (the map and an overlap's breadth about it, in whole patches)
    const span = (cells: number) => O + Math.max(1, Math.ceil((cells / ratio + O) / (P - O))) * (P - O);
    const cw = span(full.w);
    const ch = span(full.h);
    const x0 = full.x0 - O * ratio;
    const y0 = full.y0 - O * ratio;
    const grid = (step: number) => makeGrid(WW, WH, R, ratio * step, { x0, y0, w: (cw / step - 0.5) * ratio * step, h: (ch / step - 0.5) * ratio * step }, proj);
    const C = grid(1);
    const L = coarse === 1 ? C : grid(coarse);
    const parts = grid(part);
    const wishM = new Float32Array(N);
    for (let k = 0; k < N; k++) {
      if (!land[k]) continue;
      const v = LAID_ROUGH * reliefWithin(within, U[k], erosionRain[k], law);
      wishM[k] = rough * (Math.max(LAID_LEAST, v) + plainM[k] * (1 - smoothstep(0, LAID_PLAIN_UNDER, v)));
    }
    const onParts = (f: Float32Array) => resample(f, mid, parts, 'bspline');
    const share01 = onParts(landM);
    for (let k = 0; k < share01.length; k++) share01[k] = clamp(share01[k], 0, 1);
    const laid = layLand(level, { w: cw, h: ch, land: resample(from, fromG, L, fromG === mid ? 'bspline' : 'catmull'), coarse, share: share01, wish: onParts(wishM), dry: onParts(dryM), ice: onParts(iceM), age: onParts(ageM), aged: onParts(agedM), seed, onProgress: (f) => progress('Laying the land', done + share * f) });
    // the land laid: its broad forms and the relief on them, fading out toward the shore
    const H = coarse === 1 ? laid.broad : resample(laid.broad, L, C, 'bspline');
    for (let k = 0; k < H.length; k++) H[k] = H[k] + laid.relief[k] * clamp(H[k] / LAID_SHORE, 0, 1);
    return { C, H, O, ratio };
  };
  // (the canvas's cells: the library's, drawn to a whole power of two of the map's own where
  // that is within a tenth of them, so that the laid land comes to the map's cells unblurred)
  let ratio = base.cellKm / dyKm(full);
  const pow = 2 ** Math.round(Math.log2(ratio));
  if (Math.abs(ratio / pow - 1) < 0.1) ratio = pow;
  const finer = lib.levels[1] && dyKm(full) <= LAID_FINER_UNDER * base.cellKm ? lib.levels[1] : null;
  let laid = lay(base, ratio, h, mid, 1, 1, subSeed(p.seed, 66), 0, finer ? 0.15 : 1);
  {
    // (the sea stays the sea: its floor is no part of the land's forms)
    const seaC = resample(landM, mid, laid.C, 'bspline');
    for (let k = 0; k < seaC.length; k++) laid.H[k] = seaC[k] < 0.5 ? Math.min(laid.H[k], -1) : Math.max(laid.H[k], 1);
    // Where two pieces of the first level meet, a valley of one may end against a whole ridge
    // of the other. The water cuts it through here, on the first level's own cells: a gap as
    // broad as a valley of that land, however deep the ridge (the finer level then lays its
    // forms on a land whose valleys already run through).
    openHollows(laid.C, laid.H, { most: LAID_GAP_FIRST_M, far: Math.max(2, Math.round(LAID_GAP_FIRST_KM / dyKm(laid.C))) });
  }
  if (finer) {
    const times = Math.round(base.cellKm / finer.cellKm);
    laid = lay(finer, ratio / times, laid.H, laid.C, times, LAID_FINER_ROUGH, subSeed(p.seed, 67), 0.15, 0.85);
  }
  // ---- brought to the map's cells: as it is where the canvas's cells are the map's, averaged
  // where they are a whole number of times finer, enlarged smoothly where they are coarser
  let onMap: Float32Array;
  const fold = Math.round(1 / laid.ratio);
  if (fold >= 1 && Math.abs(laid.ratio * fold - 1) < 1e-6) {
    onMap = new Float32Array(full.w * full.h);
    const cw = laid.C.w;
    for (let j = 0; j < full.h; j++)
      for (let i = 0; i < full.w; i++) {
        let v = 0;
        for (let b = 0; b < fold; b++) {
          const row = (laid.O + j * fold + b) * cw + laid.O + i * fold;
          for (let a = 0; a < fold; a++) v += laid.H[row + a];
        }
        onMap[j * full.w + i] = v / (fold * fold);
      }
  } else onMap = resample(laid.H, laid.C, full, 'catmull');
  // ---- the floors of the great rivers, as the working grid has them: how much of each cell
  // is a river's floor, and how high that floor lies (the river's own level beside it)
  let floorF: Float32Array | null = null;
  let bedF: Float32Array | null = null;
  {
    const carried = accumulate(mid, drained, erosionRain, undefined, edge?.inflows[0], ends);
    const great = new Uint8Array(N);
    let some = false;
    for (let k = 0; k < N; k++)
      if (land[k] && carried[k] >= LAID_FLOOR_FROM && !(lakes && lakes.id[k] >= 0)) {
        great[k] = 1;
        some = true;
      }
    if (some) {
      const { dist, near } = distanceField(mid, great, 60);
      const floorM = new Float32Array(N);
      const levelM = new Float32Array(N);
      for (let k = 0; k < N; k++) {
        const r = near[k];
        if (!land[k] || r < 0) continue;
        const half = Math.min(LAID_FLOOR_MOST, valleyFloorKm(carried[r], U[r]));
        const gentle = 1 - smoothstep(LAID_FLOOR_GENTLE, 3 * LAID_FLOOR_GENTLE, LAID_ROUGH * reliefWithin(within, U[k], erosionRain[k], law));
        const part = (1 - smoothstep(half, half + Math.max(LAID_BLUFF_KM, 0.5 * half), dist[k])) * gentle;
        floorM[k] = part;
        levelM[k] = part * (h[r] + LAID_FLOOR_RISE * dist[k]);
      }
      floorF = resample(floorM, mid, full, 'bspline');
      bedF = resample(levelM, mid, full, 'bspline');
    }
  }
  for (let k = 0; k < hF.length; k++) {
    if (!isLandF[k]) continue;
    let v = onMap[k];
    if (floorF && bedF && floorF[k] > 1e-3) {
      // (the floor lies where the land is already the valley's bottom: a spur that stands
      // high over the river within the floor's breadth stays a spur)
      const bed = bedF[k] / floorF[k];
      const part = Math.min(1, floorF[k]) * (1 - smoothstep(LAID_FLOOR_OVER / 3, LAID_FLOOR_OVER, v - bed));
      v += part * (bed - v);
    }
    hF[k] = Math.max(1, soft(v));
  }
  // (the lakes level, and the land's hollows opened to the water about them)
  if (own.lakes) for (let k = 0; k < hF.length; k++) if (own.lakes.id[k] >= 0 && isLandF[k]) hF[k] = own.levels[own.lakes.id[k]];
  const was = openHollows(full, hF, { most: LAID_GAP_M, far: Math.max(2, Math.round(LAID_GAP_KM / dyKm(full))), deep: LAID_GORGE_M, near: Math.max(2, Math.round(LAID_GORGE_KM / dyKm(full))), side: LAID_GORGE_SIDE, shut, keep: own.lakes?.id });
  // ---- a hollow the water could not open stands full: in a wet land a lake, where it is deep
  // and broad enough to be one (in a dry land its floor is a level pan, and stays as it was
  // filled). Each new lake joins the map's own, with its level.
  {
    const fw = full.w;
    const fh = full.h;
    const km2 = dyKm(full) ** 2;
    const seen = new Uint8Array(fw * fh);
    const stack = new Int32Array(fw * fh);
    const found: { cells: Int32Array; level: number }[] = [];
    for (let k0 = 0; k0 < fw * fh; k0++) {
      if (seen[k0] || !isLandF[k0] || hF[k0] - was[k0] < 1 || (own.lakes && own.lakes.id[k0] >= 0)) continue;
      let top = 0;
      let count = 0;
      let deep = 0;
      let level = Infinity;
      stack[top++] = k0;
      seen[k0] = 1;
      while (top > count) {
        const c = stack[count++];
        deep += hF[c] - was[c];
        if (hF[c] < level) level = hF[c];
        const ci = c % fw;
        const cj = (c / fw) | 0;
        for (let dj = -1; dj <= 1; dj++)
          for (let di = -1; di <= 1; di++) {
            const i = ci + di;
            const j = cj + dj;
            if (i < 0 || j < 0 || i >= fw || j >= fh) continue;
            const q = j * fw + i;
            if (seen[q] || !isLandF[q] || hF[q] - was[q] < 1 || (own.lakes && own.lakes.id[q] >= 0)) continue;
            seen[q] = 1;
            stack[top++] = q;
          }
      }
      if (count * km2 < LAID_LAKE_KM2 || deep / count < LAID_LAKE_DEEP) continue;
      // (how wet the land is there, as the working grid has it)
      const mk = Math.min(mid.h - 1, Math.max(0, Math.floor((full.y0 + ((k0 / fw) | 0) + 0.5 - mid.y0) / mid.step))) * mid.w + Math.min(mid.w - 1, Math.max(0, Math.floor((full.x0 + (k0 % fw) + 0.5 - mid.x0) / mid.step)));
      // (a lake where the land is wet and the ice has been: elsewhere the rivers have had
      // their time, and a hollow's floor is what they laid down)
      if (clim.rain[mk] < LAID_LAKE_RAIN || iceM[mk] < LAID_LAKE_ICE) continue;
      found.push({ cells: stack.slice(0, count), level });
    }
    if (found.length) {
      const before = own.levels.length;
      const levels = new Float32Array(before + found.length);
      levels.set(own.levels);
      const closed = new Uint8Array(before + found.length);
      const drop = new Float32Array(before + found.length);
      if (own.lakes) {
        closed.set(own.lakes.closed);
        drop.set(own.lakes.drop);
      }
      const id = own.lakes ? own.lakes.id : new Int32Array(fw * fh).fill(-1);
      found.forEach((lake, n) => {
        levels[before + n] = lake.level;
        shaped.lakeKind.push('basin');
        shaped.lakeDeep.push(undefined);
        for (const c of lake.cells) {
          // (the water stands level: ground a little above it at the hollow's edge is its shore)
          if (was[c] >= lake.level) hF[c] = was[c];
          else {
            id[c] = before + n;
            hF[c] = lake.level;
          }
        }
      });
      own.lakes = { id, closed, drop };
      own.levels = levels;
    }
  }
  return true;
}
