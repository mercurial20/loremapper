import { clamp, smoothstep } from '../../../../../core/math';
import { Simplex3, subSeed } from '../../../../../core/noise3';
import { blurKm, cellAreaKm2, dyKm, resample, sphereTables, type Grid } from '../../../../gen/grid';
import { HEAD_KM2, accumulate, frameOf, hiddenRelief, valleyFloorKm } from '../../../../gen/hydrology';
import { carve } from '../carve';
import { BEDS, BEDS_BELT, BEDS_COUNT, BEDS_KM, CARVED_STEEPER, CARVE_CELLS, CARVE_KM, CREEP_KM, MAX_SLOPE_M_PER_KM, ROCK, ROCK_BARE, ROCK_KM, START_KM, STRIKE_KM, THETA } from '../constants';
import type { Made, Making, MapLakes } from './making';
import type { MapGrid } from './mapCells';

/**
 * The land's valleys and ridges on a flat map: carved by rivers and rounded by creeping
 * soil together (see carve.ts), from the working grid's land, whose great valleys stay where
 * they run. Carved on cells of about a quarter of a km (finer, valleys would lie closer than on
 * real land; and no more cells than can be carved in good time), then enlarged smoothly to the
 * map's own cells: the same land whatever the map's detail.
 */
export function carvedLand(m: Making, made: Made, mg: MapGrid, own: MapLakes, isLandF: Uint8Array, hF: Float32Array): boolean {
  const { p, progress, R, realism, G, mid } = m;
  const { shaped, outer } = made;
  const { land } = shaped;
  const { h, U, built, erosionRain, rel, soft, edge, lakeLevel, strike } = made.relief;
  const { drained, ends } = made.water;
  const { full, same, carving } = mg;
  if (!carving) return false;
  progress('Carving fine valleys', 0);
  // (a power of two of the map's cells, so that maps of one land at 1024, 2048 and 4096 cells
  // are carved on one and the same grid, and are the same land)
  let fineStep = Math.max(1, 2 ** Math.round(Math.log2(CARVE_KM / dyKm(full))));
  while ((full.w / fineStep) * (full.h / fineStep) > CARVE_CELLS) fineStep *= 2;
  // (the land to start from: what the working grid has above what is built, its great valleys
  // kept and its own fine gullies smoothed away: the carving cuts the small valleys anew, as
  // tributaries of the great ones)
  const startMid = blurKm(Float32Array.from(rel, (v, k) => (land[k] ? Math.max(0, v) : 0)), mid, START_KM, 2);
  const nR = new Simplex3(subSeed(p.seed, 64));
  // (a carving grid's frame, from the land worked out about the map: the working grid's where
  // it reaches past the map, else the world's)
  let flowMid: Float32Array | null = null;
  const frameOn = (S: Grid, hS: Float32Array) =>
    full.wrap
      ? null
      : !same
        ? frameOf(mid, h, drained, [rel], [(flowMid ??= accumulate(mid, drained, erosionRain, undefined, edge?.inflows[0], ends))], S, hS)
        : outer
          ? frameOf(outer.g, outer.h, outer.d, [outer.rel], [outer.flowE], S, hS)
          : null;
  // The land carved on a grid of `step` map cells, for `steps` steps, from the working grid's
  // land or from a coarser carving (`from`).
  const carveOn = (step: number, steps: number, from: { g: Grid; z: Float32Array } | null, done: number, share: number) => {
    const S = step === 1 ? full : G(step);
    const n = S.w * S.h;
    const onto = (f: Float32Array) => (S === mid ? f : resample(f, mid, S, 'bspline'));
    const builtS = onto(built);
    // (rivers that have had time to take each other's water run lower than the first sketch of
    // them on the working grid, by about an eighth: the land is that much steeper for it, so the
    // mountains asked for stand as high carved as sketched)
    const upliftS = onto(U);
    const strikeS = onto(strike);
    for (let k = 0; k < n; k++) upliftS[k] *= CARVED_STEEPER;
    const rainS = onto(erosionRain);
    const startS = from ? resample(from.z, from.g, S, 'bspline') : onto(startMid);
    const fixed = new Uint8Array(n);
    const lakeS = new Int32Array(n).fill(-1);
    const softS = new Float32Array(n);
    const TS = sphereTables(S);
    const rockOctaves = clamp(Math.floor(Math.log2(ROCK_KM / dyKm(S))), 1, 6);
    for (let j = 0; j < S.h; j++)
      for (let i = 0; i < S.w; i++) {
        const k = j * S.w + i;
        // (land where most of the cell's own cells are land)
        let landCells = 0;
        let all = 0;
        let lakeCell = -1;
        for (let b = 0; b < step; b++)
          for (let a = 0; a < step; a++) {
            const fi = i * step + a;
            const fj = j * step + b;
            if (fi >= full.w || fj >= full.h) continue;
            const fk = fj * full.w + fi;
            all++;
            if (isLandF[fk]) landCells++;
            if (own.lakes && own.lakes.id[fk] >= 0) lakeCell = own.lakes.id[fk];
          }
        if (2 * landCells < all) {
          fixed[k] = 1;
          startS[k] = 0;
          continue;
        }
        if (lakeCell >= 0) {
          // (a lake keeps its level)
          fixed[k] = 1;
          lakeS[k] = lakeCell;
          startS[k] = Math.max(0.5, lakeLevel[lakeCell] - builtS[k]);
          continue;
        }
        startS[k] = Math.max(0.5, startS[k]);
        if (i === 0 || j === 0 || i === S.w - 1 || j === S.h - 1) fixed[k] = 1;
        // Nothing on real land is even. The land the carving starts from is a little rough at
        // every scale from a cell to some km, so the first channels pick their own ways and not
        // the grid's axes; and its rock is harder here and softer there, in patches some km
        // across, so valleys bunch and spread instead of lying at one spacing.
        const x = TS.cosLat[j] * TS.cosLon[i];
        const y = TS.cosLat[j] * TS.sinLon[i];
        const z = TS.sinLat[j];
        // Rock differs from place to place, at every scale from some km down to the grid's
        // cell (as many octaves as the grid shows), and it lies in beds: the level lines of a
        // broad field are the beds' traces, hard and soft by turns.
        // (inside a belt the beds lie along it, slice behind slice: strike ridges and the long
        // valleys between them)
        const beds = strikeS[k] > 0 ? strikeS[k] / STRIKE_KM + 0.5 * nR.fbm(x - 3.1, y + 4.4, z - 0.7, R / 25, 2) : nR.fbm(x - 3.1, y + 4.4, z - 0.7, R / BEDS_KM, 2) * BEDS_COUNT;
        // (level land lies under its own sediment, much the same everywhere: the rock beneath
        // shows the less the gentler the land)
        const bare = clamp(upliftS[k] / ROCK_BARE, 0.2, 1);
        softS[k] = Math.exp(bare * (ROCK * nR.fbm(x + 5.3, y - 2.2, z + 1.7, R / ROCK_KM, rockOctaves) + (strikeS[k] > 0 ? BEDS_BELT : BEDS) * nR.fbm(beds + 11.3, 0.37, -0.61, 1, 3)));
        if (!from) startS[k] *= 1 + 0.02 * nR.fbm(x, y, z, R / 3, 4, 0.6) + 0.02 * ((Math.imul(k ^ 0x9e3779b9, 0x85ebca6b) >>> 0) / 4294967296 - 0.5);
      }
    // The grid's rim, where the land runs on past it. Where the water of the land beyond runs
    // out, the rim stands at that land's level, an outlet; where it runs in, the rim is land
    // like any other, and the rivers that come in over it bring the land they drain with them
    // (without them a great river's valley across the map would be a dry one, and fill up).
    const frame = frameOn(S, Float32Array.from(startS, (v, k) => (fixed[k] && v <= 0 ? -1 : Math.max(1, builtS[k] + v))));
    let inflowS: Float32Array | null = null;
    if (frame) {
      inflowS = new Float32Array(n);
      for (let j = 0; j < S.h; j++) {
        const km2 = cellAreaKm2(S, j);
        const across = j === 0 || j === S.h - 1 ? 1 : S.w - 1;
        for (let i = 0; i < S.w; i += across) {
          const k = j * S.w + i;
          if (!fixed[k] || startS[k] <= 0 || lakeS[k] >= 0) continue;
          if (frame.shut[k]) fixed[k] = 0;
          else startS[k] = Math.max(0.5, frame.bases[0][k]);
          inflowS[k] = frame.inflows[0][k] / km2;
        }
      }
    }
    const z = carve({ g: S, scatter: step > fineStep, floorKm: valleyFloorKm, inflow: inflowS, start: startS, uplift: upliftS, rain: rainS, soft: softS, fixed, theta: THETA, maxSlope: MAX_SLOPE_M_PER_KM, steps, creepKm: CREEP_KM, onStep: (i) => progress('Carving fine valleys', done + (share * (i + 1)) / steps) });
    // A cell's height is the mean height of its ground. Where cells are much finer than the
    // land that drains to a channel's head, the carving has cut the hillsides themselves; where
    // they are as coarse as that and coarser, every cell is a channel's, and its hillsides
    // stand hidden above the channel (see `hiddenRelief`).
    const hidS = hiddenRelief(S, upliftS, rainS, { theta: THETA, maxSlope: MAX_SLOPE_M_PER_KM });
    for (let j = 0; j < S.h; j++) {
      const shown = smoothstep(HEAD_KM2 / 8, HEAD_KM2, cellAreaKm2(S, j));
      for (let i = 0; i < S.w; i++) {
        const k = j * S.w + i;
        hidS[k] = fixed[k] ? 0 : hidS[k] * shown;
      }
    }
    return { S, z, builtS, fixed, lakeS, startS, hidS };
  };
  // Coarse to fine. Rivers take each other's water a cell a step, so the great valleys and the
  // divides between them settle on coarse cells, where a step reaches far (and costs little);
  // each finer grid takes that land and cuts only the valleys the coarser could not show.
  const plan = realism === 'easy' ? [16, 8, 4, 3] : realism === 'medium' ? [40, 20, 10, 5] : realism === 'high' ? [60, 30, 14, 8] : [80, 40, 20, 12];
  const levels: [number, number][] = [];
  [8, 4, 2, 1].forEach((times, n) => {
    if (times === 1 || Math.min(full.w, full.h) / (fineStep * times) >= 96) levels.push([fineStep * times, plan[n]]);
  });
  let work = 0;
  for (const [step, steps] of levels) work += steps / (step * step);
  let done = 0;
  let fine: ReturnType<typeof carveOn> | null = null;
  for (const [step, steps] of levels) {
    const share = steps / (step * step) / work;
    fine = carveOn(step, steps, fine && { g: fine.S, z: fine.z }, done, share);
    done += share;
  }
  if (!fine) return false;
  const { S, z, builtS, fixed, lakeS, startS, hidS } = fine;
  const HS = new Float32Array(z.length);
  for (let k = 0; k < z.length; k++) HS[k] = fixed[k] && lakeS[k] < 0 && startS[k] <= 0 ? -1 : Math.max(1, soft(builtS[k] + z[k] + hidS[k]));
  const HF = S === full ? HS : resample(HS, S, full, 'bspline');
  for (let k = 0; k < HF.length; k++) if (isLandF[k]) hF[k] = Math.max(1, HF[k]);
  return true;
}
