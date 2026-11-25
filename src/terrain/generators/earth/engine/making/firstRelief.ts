import { clamp, mulberry32, smoothstep } from '../../../../../core/math';
import { Simplex3, subSeed } from '../../../../../core/noise3';
import { climate, type Climate } from '../../../../gen/climate';
import { sketchClimate } from '../../../../gen/sketch';
import { blurKm, distanceField, dyKm, makeGrid, resample, sampleAt, sphereTables, worldBelts, worldForms, worldZoom, type Grid } from '../../../../gen/grid';
import { accumulate, diffuse, drain, frameOf, hiddenRelief, steadyState, steepest, type Lakes } from '../../../../gen/hydrology';
import type { Realism } from '../../../contract';
import { AGE_HILLS, AGE_OLD, AGE_YOUNG, ANEW_FROM, ANEW_TO, FOOT_KM, FRONT_KM, FRONT_OLD, FRONT_YOUNG, MAX_SLOPE_M_PER_KM, OLD_STEEP, RANGES_KM, ROWS_MEAN, SWELL_KM, THETA, TROUGH, UPLAND_KM, UPLIFT } from '../constants';
import type { Struck } from '../craters';
import type { Outer } from '../params';
import { lowField } from '../shape';
import { creepOver } from './creep';
import type { Shaped } from './landAndSea';
import type { Making } from './making';

/** A land's heights and climate on a working grid, as uplift in balance with its rivers makes them. */
export interface Relief {
  /** Heights, m (the sea below zero). */
  h: Float32Array;
  /** Uplift (channel steepness), and how rugged the land is, 0..1. */
  U: Float32Array;
  rug: Float32Array;
  /** What uplift and incision do not make: tablelands, volcanoes, a crater. */
  built: Float32Array;
  /** The land beneath the young ranges (where they become range lines), else null. */
  baseMid: Float32Array | null;
  clim: Climate;
  /** The rain incision sees: never less than a modest rainfall. */
  erosionRain: Float32Array;
  /** The channels' height over what is built, m; without the young ranges; and the relief hidden inside each cell. */
  rel: Float32Array;
  relB: Float32Array | null;
  hid: Float32Array;
  hidB: Float32Array | null;
  /** Eases the highest ranges into the summit height asked for. */
  soft: (v: number) => number;
  /** The grid's edge, where the land runs on past it. */
  edge: ReturnType<typeof frameOf> | null;
  /** The young ranges are to be range lines. */
  ranged: boolean;
  maxE: number;
  rough: number;
  lakes: Lakes | null;
  /** Each lake's level, m. */
  lakeLevel: Float32Array;
  /** How far inside a belt each cell lies, from its front, km. */
  strike: Float32Array;
  /** How old the land's mountains or uplands are, 0 young to 1 ancient, and how much that counts. */
  ageM: Float32Array;
  agedM: Float32Array;
  /** The belts, young and old, as the mountains' age setting draws them. */
  oro: Float32Array;
  anc: Float32Array;
}

/**
 * The relief on a working grid (`outer`: the land about the grid, worked out on a coarser one;
 * `light`: the quick making of that land about; `struck`: a meteorite's crater on the grid).
 */
export function raiseRelief(m: Making, mid: Grid, shaped: Shaped, outer: Outer | null, light: boolean, struck: Struck | null): Relief {
  const { p, progress, R, realism, whole, piece, climOptsOf, willLay } = m;
  const N = mid.w * mid.h;
  const { s, land, coastKm } = shaped;
  // ---- elevation (metres above sea level) on the working grid
  progress('Raising mountains', 0);
  // h: a first sketch of the relief that only routes the rivers; the land's
  // final heights come from uplift (U) in balance with river incision
  const h = new Float32Array(N);
  const rug = new Float32Array(N);
  const U = new Float32Array(N);
  // (how old the land's mountains or uplands are, 0 young to 1 ancient, and how much that counts: nothing on a plain)
  const ageM = new Float32Array(N);
  const agedM = new Float32Array(N);
  // the young ranges' share of the uplift (they become range objects, carved over the land without them)
  const rangeU = new Float32Array(N);
  const built = new Float32Array(N);
  const nA = new Simplex3(subSeed(p.seed, 40));
  const nB = new Simplex3(subSeed(p.seed, 41));
  const nC = new Simplex3(subSeed(p.seed, 42));
  const T = sphereTables(mid);
  // slow-varying fields are computed 4× coarser and interpolated
  const lo = makeGrid(mid.W, mid.H, mid.R, mid.step * 4, mid.wrap ? undefined : { x0: mid.x0, y0: mid.y0, w: mid.w * mid.step, h: mid.h * mid.step }, mid.proj);
  const up = (f: (x: number, y: number, z: number) => number) => resample(lowField(lo, f), lo, mid, 'bspline');
  const plateauN = up((x, y, z) => smoothstep(0.12, 0.42, nA.fbm(x, y, z, 2.4, 3)));
  // (about half the land is level, a quarter hills, a quarter mountains: Meybeck et al. 2001)
  // (hill country is a land of its own kind with an edge to it, not a roughness that comes and
  // goes: beside it the plain is a plain)
  // (an upland's outline is no round patch: it runs out in lobes and takes in bays of the plain)
  const hillN = up((x, y, z) => {
    const wx = 0.24 * nC.fbm(x + 3.3, y - 1.7, z + 0.4, 2.1, 2);
    const wy = 0.24 * nC.fbm(x - 5.2, y + 2.9, z - 1.1, 2.1, 2);
    return smoothstep(0.36, 0.52, nA.fbm(x + 6.1 + wx, y + wy, z - wx + wy, 3.2, 3));
  });
  // broad sinking lowlands (sedimentary basins) between rising shields
  const basinN = up((x, y, z) => 0.3 + 1.1 * smoothstep(-0.35, 0.35, nA.fbm(x - 4.2, y + 1.3, z, 1.8, 3)));
  // broad swells of the land, a thousand km and more across: whole regions of a continent stand
  // high without being mountains (the African plateau, the high plains of Mongolia and Brazil)
  const swellN = up((x, y, z) => smoothstep(-0.25, 0.45, nA.fbm(x + 2.9, y - 5.7, z + 1.1, 1.25, 2)));
  const seaN = up((x, y, z) => 1.05 + 0.12 * nA.fbm(x, y, z, 2.2, 3) + 0.03 * nB.fbm(x, y, z, 9, 2));
  const maxE = p.maxElevation;
  const rough = clamp(p.roughness, 0, 1);
  const rangeScale = 0.4 + 1.2 * clamp(p.ranges ?? 0.5, 0, 1);
  const mtnTop = maxE * clamp(p.mountains, 0, 1);
  const abyssBase = Math.max(2500, -p.oceanFloor + p.seaLevel);
  const deepest = Math.max(abyssBase + 500, p.seaLevel - p.minElevation);
  // (the place for noise: on a flat map's smaller world its forms are as many times smaller)
  const Z = worldZoom(mid);
  // (and on a world smaller than 3000 km, how far inland and how broad a shelf: smaller in proportion)
  const forms = worldForms(mid);
  // as many octaves as take the crests' forms from the world's scale down to three cells
  // (a narrow belt stands nearly as high as a broad one, the Caucasus as the Andes: by Flint's
  // and Hack's laws a range's height grows only as the 0.24th power of its width; that little is
  // made up, so the mountains asked for are as high on a small world as on a great one)
  const lift = Math.pow(Math.max(0.2, worldBelts(mid)), -0.24);
  const crestKm = (2 * Math.PI * R) / (11 * Z);
  const ridgeOctaves = clamp(Math.ceil(Math.log2(crestKm / (3 * dyKm(mid)))), 4, 10);
  const warpOctaves = clamp(ridgeOctaves + 1, 2, 10);
  // A mountain belt is not a swelling of the land but a structure: slices of crust thrust up
  // one behind another along the belt, each a range, with troughs between them that fill with
  // what the ranges shed (the Tian Shan and its Issyk-Kul, Naryn and Ili basins; the Alps and
  // their long valleys), and it ends at a front, where the last slice stands over the plain.
  // So a belt's rise is in rows that follow its front, and stops at it.
  const young = new Float32Array(N);
  const worn = new Float32Array(N);
  const outside = new Uint8Array(N);
  // How old the mountains are. The plates leave belts of two ages: where plates meet today,
  // young ones; along the joins of an earlier arrangement, old ones. And an old belt does not
  // stay worn for good: where the crust is squeezed anew, far from the plates' edges, it is
  // raised again along its old lines and stands as high and as sharp as a young one (the Tian
  // Shan and the Altai, made as long ago as the Urals; the Rockies). So of a world's old belts
  // some stand high again, some lie worn low as the Appalachians do, and the rest are between,
  // stretch by stretch over a thousand km and more: of the maps of a piece of a continent that
  // show mountains, two in three have high ones (the height asked for), one in five ancient
  // ones (half of it), the rest between (measured over 72 maps). The setting draws all belts
  // toward one age: an old belt made young stands as the young do, a young one made ancient is
  // worn as the old.
  const older = clamp(p.mountainAge ?? 0, -1, 1);
  const anewN = piece ? up((x, y, z) => smoothstep(ANEW_FROM, ANEW_TO, nC.fbm(x - 6.3, y + 4.1, z + 8.2, 0.8, 2))) : null;
  const oro = new Float32Array(N);
  const anc = new Float32Array(N);
  for (let k = 0; k < N; k++) {
    const y = Math.max(0, s.orogen[k]);
    const o = s.old[k];
    const anew = anewN ? clamp(anewN[k], 0, 1) : 0;
    const again = older >= 0 ? anew * (1 - older) : anew - older * (1 - anew);
    oro[k] = Math.max(older >= 0 ? y * (1 - older) : y, again * o);
    anc[k] = Math.max(o * (1 - again), older >= 0 ? older * Math.min(1, y) : 0);
  }
  for (let k = 0; k < N; k++) {
    if (land[k]) {
      // (more or fewer mountains: the belts widen or narrow)
      young[k] = Math.min(1.2, oro[k] * smoothstep(0.08, 0.4, oro[k]) * rangeScale);
      worn[k] = anc[k] * smoothstep(0.1, 0.45, anc[k]);
    }
    // (on a whole world an old belt is worn country, not ranges; on a piece of a continent it is the mountains)
    outside[k] = land[k] && (young[k] >= FRONT_YOUNG || (piece && worn[k] >= FRONT_OLD)) ? 0 : 1;
  }
  // (how far inside a belt, from its front, km; and how far outside one)
  const into = distanceField(mid, outside, 600).dist;
  const before = distanceField(mid, Uint8Array.from(outside, (v) => 1 - v), 4 * FOOT_KM).dist;
  // (as far apart as the world's belts are broad: closer on a small world's narrow belts. A
  // length of the world's, not of this grid's: the same rows whatever the map's detail)
  const rowsKm = clamp(RANGES_KM * Math.sqrt(worldBelts(mid)), 14, RANGES_KM);
  // (the distance is counted along the grid's eight ways, so its level lines have corners and
  // straight runs between them, and rows of ranges drawn along them would too: rounded off)
  {
    const round = blurKm(into, mid, rowsKm / 3, 2);
    for (let k = 0; k < N; k++) into[k] = outside[k] ? 0 : Math.max(0.5 * dyKm(mid), round[k]);
  }
  const swayF = (2 * Math.PI * R) / (5 * rowsKm * Z);
  const uplandF = (2 * Math.PI * R) / (Math.max(UPLAND_KM, 4 * dyKm(mid)) * Z);
  // (no finer than the grid can show: three cells and more)
  const swellF = (2 * Math.PI * R) / (Math.max(SWELL_KM, 3 * dyKm(mid)) * Z);
  const rowsShown = smoothstep(rowsKm / 2.5, rowsKm / 5, dyKm(mid));
  const row = (k: number, x: number, y: number, z: number) => {
    if (outside[k]) return 0;
    // (land that is to be laid from real land has its ranges and troughs from that land, as
    // the Earth built them; the map says only where a belt stands higher, a massif, and where
    // lower, a saddle)
    if (willLay) return ROWS_MEAN * (0.7 + 0.6 * smoothstep(-0.35, 0.3, nC.fbm(x + 1.9, y + 6.4, z - 3.3, swayF * 1.3, 3)));
    // (the rows sway along the belt at every scale down to a few km: a range's foot is no
    // ruled line; here a trough lies open between two ranges, there they stand as one; and a
    // range is high along one stretch and low along the next, down to a pass)
    const sway = rowsKm * (0.35 * nC.fbm(x + 9.1, y - 4.7, z + 2.3, swayF * 0.6, 2) + 0.12 * nC.fbm(x - 2.6, y + 8.3, z - 5.1, swayF * 4, 3));
    const wave = 0.5 - 0.5 * Math.cos(2 * Math.PI * ((into[k] + sway) / rowsKm + 0.18));
    const open = smoothstep(-0.25, 0.05, nC.fbm(x - 4.1, y + 2.2, z + 0.9, swayF * 0.35, 2));
    const high = 0.55 + 0.45 * smoothstep(-0.35, 0.3, nC.fbm(x + 1.9, y + 6.4, z - 3.3, swayF * 1.3, 3));
    // (and here and there the rows are lost in a knot of mountains, a massif as broad as two or three of them)
    const knot = smoothstep(0.18, 0.4, nC.fbm(x - 7.7, y - 1.4, z + 6.2, swayF * 0.45, 2));
    // (cells too coarse to show a range and a trough apart show the belt as their mean)
    return ROWS_MEAN + (high * (1 - open * (1 - knot) * (1 - smoothstep(0.15, 0.7, wave))) - ROWS_MEAN) * rowsShown;
  };
  for (let j = 0; j < mid.h; j++)
    for (let i = 0; i < mid.w; i++) {
      const k = j * mid.w + i;
      const x = Z * T.cosLat[j] * T.cosLon[i];
      const y = Z * T.cosLat[j] * T.sinLon[i];
      const z = Z * T.sinLat[j];
      // (the distance to the coast, as on a world of true size)
      const d = coastKm[k] / forms;
      if (land[k]) {
        const o = young[k];
        // (a belt stands over the plain at its front, within a few km, and in rows)
        // (and higher behind the first range than at it)
        const front = smoothstep(0, FRONT_KM, into[k]) * (0.6 + 0.4 * smoothstep(0, 2 * rowsKm, into[k]));
        const rows = row(k, x, y, z);
        const standsY = front * smoothstep(FRONT_YOUNG - 0.06, FRONT_YOUNG, o) * (TROUGH + (1 - TROUGH) * rows);
        const standsO = front * smoothstep(FRONT_OLD - 0.08, FRONT_OLD, worn[k]) * (TROUGH + (1 - TROUGH) * rows);
        const inland = smoothstep(0, 900, d);
        // the land bent down at the mountains' foot: a low, level plain (and little raised or roughened there)
        // (and along a rift, where it is pulled apart: a trough's floor between raised shoulders)
        const sunk = (1 - 0.75 * (s.basin?.[k] ?? 0)) * (1 - 0.6 * smoothstep(0.45, 0.85, s.rift[k]));
        const shoulder = smoothstep(0.12, 0.4, s.rift[k]) * (1 - smoothstep(0.45, 0.8, s.rift[k]));
        const base = 6 + 170 * Math.pow(inland, 0.75) * sunk;
        // broad flat uplands (high plains / plateaus) away from coasts and ranges
        // (not under a belt: a belt is its own height; an old one worn low stands on low ground, not on a tableland)
        const plateau = (620 * plateauN[k] * smoothstep(120, 600, d) + (s.age ? 700 * swellN[k] * smoothstep(200, 900, d) : 0)) * (1 - Math.min(1, o * 1.5 + worn[k])) * sunk;
        // crust thickened behind a collision or within a broad cordillera: a high plateau (Tibet, the Altiplano)
        // (not a level slab: higher here and lower there)
        const thick = 4300 * clamp(p.mountains, 0, 1) * (s.plateau?.[k] ?? 0) * (0.8 + 0.3 * nC.fbm(x + 3.3, y, z - 2.1, 6, 3));
        // where hills grow at all; elsewhere the land stays flat (plains, steppe)
        const hillZone = hillN[k];
        const r = clamp(0.03 + 0.04 * rough + hillZone * (0.1 + 0.75 * rough) * sunk + 1.1 * o + 0.7 * anc[k] + 0.5 * s.arc[k] + 0.5 * s.hot[k], 0, 1);
        rug[k] = r;
        {
          const wy = smoothstep(FRONT_YOUNG - 0.06, FRONT_YOUNG, o);
          const wo = smoothstep(0.12, FRONT_OLD, worn[k]);
          const wh = 0.7 * hillZone;
          const all = wy + wo + wh;
          ageM[k] = all > 1e-3 ? (AGE_YOUNG * wy + AGE_OLD * wo + AGE_HILLS * wh) / all : 0.5;
          agedM[k] = Math.min(1, all);
        }
        const hills = r * (120 + 520 * rough) * (0.5 + 0.5 * nB.fbm(x, y, z, 16, 4));
        // (the crests wander at every scale down to a few cells: a ridge is not ruled across a
        // map that shows a hundred km of it)
        const wx = 0.08 * nC.fbm(x, y, z, 5, warpOctaves, 0.6);
        const wy = 0.08 * nC.fbm(x + 7.7, y - 3.1, z + 5.3, 5, warpOctaves, 0.6);
        const ridges = o > 0.01 ? nB.ridged(x + wx, y - wy, z + wx - wy, 11, ridgeOctaves) : 0;
        // a range is a raised massif with ridges on it (the Andes, the Himalaya and Tibet), not
        // ridges alone on low ground
        const mtn = mtnTop * Math.pow(Math.min(1, o), 1.15) * (0.5 + 0.6 * ridges) * (0.3 + 0.7 * standsY);
        const oldM = anc[k] > 0.01 ? 1700 * clamp(p.mountains, 0, 1) * anc[k] * (0.3 + 0.7 * nB.ridged(x - 3 + wy, y + wx, z + wy - wx, 13, ridgeOctaves)) * (piece ? 0.3 + 0.7 * standsO : 1) : 0;
        // (a hotspot under a continent makes no great cone: the thick crust spreads its heat)
        const volc = (s.arc[k] > 0.01 ? 2400 * s.arc[k] * (0.35 + 0.65 * smoothstep(-0.2, 0.6, nC.fbm(x, y, z, 20, 2))) : 0) + 3600 * Math.pow(s.hot[k], 1.6) * (1 - 0.8 * smoothstep(0.5, 0.9, s.crust[k]));
        const coastSoft = 0.45 + 0.55 * smoothstep(0, 60, d);
        h[k] = Math.max(2, base + plateau + (hills + mtn + oldM + volc + thick) * coastSoft);
        // channel steepness (m/km at 1 km² of upstream area): tens on plains, hundreds in young ranges
        const het = 0.65 + 0.7 * (0.5 + 0.5 * nC.fbm(x - 1.7, y, z, 7, 3));
        // (a piece's old belts are ranges too, and follow the mountains asked for; where a
        // young belt stands on an old one, the mountains are the young one's)
        rangeU[k] = lift * het * UPLIFT.range * clamp(p.mountains, 0, 1) * (standsY * (0.7 + 0.3 * Math.min(1, o)) + (piece ? OLD_STEEP * standsO * (0.6 + 0.4 * worn[k]) * (1 - smoothstep(FRONT_YOUNG - 0.06, FRONT_YOUNG, o)) : 0));
        // (a plateau stands high but is not steep: rivers cut canyons into it and wear its edges back)
        // (a plain hardly rises at all: what relief it has its rivers have laid down; only here
        // and there it rolls)
        // (and no plain is a ruled slope: low swells some km across, a few metres high, turn its
        // streams this way and that, so they gather into rivers instead of running side by side)
        const swell = Math.exp(1.3 * nB.fbm(x + 12.7, y - 8.1, z + 4.4, swellF, 3));
        // (hill country has a build of its own: uplands a dozen km and more across, standing
        // over vales between them, not one even roughness)
        const upland = 0.4 + 1.2 * nB.ridged(x - 5.5, y + 9.2, z + 1.1, uplandF, 2);
        // (along some stretches of its front a belt has foothills before it, the folded edge of
        // what it shed; along others it stands straight up from the plain)
        const foot = outside[k] ? smoothstep(FOOT_KM, 0.15 * FOOT_KM, before[k]) * smoothstep(-0.05, 0.3, nC.fbm(x + 6.6, y + 1.2, z - 7.4, swayF * 0.3, 2)) : 0;
        // (before a belt the plain is its fans, laid down lobe beside lobe and cut again: it
        // rolls more than a plain far from any mountains)
        const piedmont = outside[k] ? smoothstep(3 * FOOT_KM, 0, before[k]) : 0;
        // (and a high plain is an old land raised: it rolls too, and its streams have cut into it)
        U[k] = het * (UPLIFT.level * swell * (1 + 3 * piedmont + 2.5 * smoothstep(150, 700, plateau)) + 0.5 * UPLIFT.plain * basinN[k] * basinN[k] * sunk + UPLIFT.hills * Math.max(hillZone * sunk, 1.3 * foot) * (0.25 + rough) * upland + (piece ? 0 : UPLIFT.old * worn[k]) + UPLIFT.arc * s.arc[k] + 0.4 * UPLIFT.hills * (s.plateau?.[k] ?? 0) + 0.8 * UPLIFT.old * shoulder) + rangeU[k];
        // what uplift and incision don't make: tablelands and volcanoes
        // (arcs already rise through uplift; their volcanoes add only cones on top)
        built[k] = 6 + plateau + (thick + 0.45 * volc) * coastSoft;
      } else {
        const crust = s.crust[k];
        // a continent's shelf is wide and its slope long; an oceanic island's flanks drop to the deep
        // sea within tens of km (Hawaii, the Azores), so it stands alone, not in a broad halo; both
        // widths wander along the coast
        const wob = 0.6 + 0.8 * clamp((seaN[k] - 0.93) / 0.24, 0, 1);
        // (on Earth a shelf is ~80 km wide on average, a few hundred only in places: Siberia, the
        // North Sea; shelves are about 15 % of the land's area)
        // (broad where the continent trails its ocean behind it, a passive margin; a few tens of km
        // where plates meet at the coast and the floor falls to a trench)
        const shelfW = s.active ? (14 + 170 * clamp(1.6 * crust, 0, 1) * (1 - 0.88 * s.active[k])) * wob * wob : (12 + 150 * crust * crust * (1 - 0.6 * Math.min(1, s.orogen[k] * 2))) * wob * wob;
        const shelf = 20 + 130 * smoothstep(0, shelfW, d);
        // the ocean floor sinks as it cools: some 2.5 km deep at the ridge where it is made, 4 to
        // 5 km where it is old (depth grows as the square root of its age)
        const abyss = s.age ? abyssBase * (0.7 + 0.62 * Math.sqrt(s.age[k])) * (0.94 + 0.06 * seaN[k]) : abyssBase * seaN[k];
        let depth = shelf + (abyss - shelf) * smoothstep(shelfW, shelfW + (60 + 240 * crust) * wob, d);
        // a sea over a continent's own crust is a shallow one however far its shores (Hudson Bay,
        // the North Sea, the Sunda shelf): the deep begins where the crust ends
        if (s.age) depth = shelf + 60 * smoothstep(0, 400, d) + (depth - shelf - 60 * smoothstep(0, 400, d)) * (1 - smoothstep(0.55, 0.85, crust));
        depth -= (s.age ? 450 : 2300) * s.ridge[k] + 2400 * s.hot[k] + 1800 * Math.max(0, s.arc[k]);
        depth += (deepest - abyss) * 0.92 * s.trench[k];
        // seamounts and ridges stay submerged away from the coast (no almost-islands awash at the surface)
        h[k] = -clamp(depth, 3 + Math.min(60, 0.45 * d), deepest);
        rug[k] = 0.15;
      }
    }
  // a meteorite's crater: its rim and peaks built up, its floor sunk, its ground broken
  if (struck && !light)
    for (let k = 0; k < N; k++) {
      if (!land[k]) continue;
      // (its floor no lower than the sea: on low land a crater is as much shallower)
      const down = Math.min(struck.drop[k], 0.6 * h[k]);
      built[k] += struck.rise[k] - down;
      h[k] = Math.max(2, h[k] + struck.rise[k] - down);
      U[k] += UPLIFT.hills * struck.rough[k];
    }
  // the sea floor smoothed (over the sea alone): its depths come from the distance to the
  // nearest coast cell, whose rays and arcs would show as ribs, scallops and a sharp ledge at the
  // shelf's edge; the water by the shore keeps its own depth
  {
    const seaM = new Float32Array(N);
    const dep = new Float32Array(N);
    for (let k = 0; k < N; k++)
      if (!land[k]) {
        seaM[k] = 1;
        dep[k] = h[k];
      }
    const r = Math.max(35 * forms, 2.2 * dyKm(mid));
    const sd = blurKm(dep, mid, r, 3);
    const sm = blurKm(seaM, mid, r, 3);
    for (let k = 0; k < N; k++) {
      if (land[k] || sm[k] < 1e-3) continue;
      const t = smoothstep(4 * forms, 40 * forms, coastKm[k]);
      h[k] = Math.min(-3, h[k] + (sd[k] / sm[k] - h[k]) * t);
    }
  }

  // ---- climate: prevailing winds and rain shadows at every realism level, so previews match the result
  progress('Simulating climate', 0);
  // The air that comes in over the grid's edge. A map that is a window on a world takes it as
  // that world left it (after its seas, its plains and its ranges: a land behind mountains, or
  // deep in a continent, is steppe and desert). The world about an inland country lies itself
  // far from the ocean: its air has come a long way over land already.
  const hum = p.wind?.humidity ?? 0;
  const air = outer?.air;
  const inflow = air
    ? (i: number, j: number) => sampleAt(air, outer!.g, mid.x0 + (i + 0.5) * mid.step, mid.y0 + (j + 0.5) * mid.step)
    : light && (piece === 'inland' || piece === 'crater')
      ? () => 0.42 + 0.35 * hum
      : undefined;
  const climOpts = climOptsOf(inflow);
  let clim = climate(mid, h, coastKm, climOpts);
  if (p.sketch) sketchClimate(p.sketch, mid, clim.temp, clim.rain);

  // ---- lakes: each a level floor in the land (what is built under it as low as its lowest);
  // in a dry land a lake has no outflow (the Aral Sea, Lake Chad): it stands below its rim
  const { lakeId, lakeKind } = shaped;
  const lakes: Lakes | null = lakeKind.length ? { id: lakeId, closed: new Uint8Array(lakeKind.length), drop: new Float32Array(lakeKind.length) } : null;
  if (lakes) {
    const low = new Float32Array(lakeKind.length).fill(Infinity);
    const rain = new Float32Array(lakeKind.length);
    const cells = new Float32Array(lakeKind.length);
    for (let k = 0; k < N; k++) {
      const l = lakeId[k];
      if (l < 0) continue;
      low[l] = Math.min(low[l], built[k]);
      rain[l] += clim.rain[k];
      cells[l]++;
    }
    for (let k = 0; k < N; k++) if (lakeId[k] >= 0) built[k] = low[lakeId[k]];
    const rnd = mulberry32(subSeed(p.seed, 91));
    for (let l = 0; l < lakeKind.length; l++) {
      lakes.closed[l] = rain[l] / Math.max(1, cells[l]) < 0.4 ? 1 : 0;
      lakes.drop[l] = 6 + 30 * rnd();
    }
  }

  // ---- relief: uplift in balance with river incision (wetter land wears lower); more passes let the network settle
  const PASSES: Record<Realism, number> = { easy: 2, medium: 3, high: 4, ultra: 4 };
  const passes = light ? 2 : PASSES[realism];
  // dry land still wears down in flash floods: incision never sees less than a modest rainfall
  const erosionRain = clim.rain.map((r) => Math.max(0.4, r));
  // (the grid's edge, where the land runs on past it: as high as the land beyond, whose rivers
  // come in over it)
  const edge = outer ? frameOf(outer.g, outer.h, outer.d, [outer.rel, outer.relB ?? outer.rel], [outer.flowE, outer.flow], mid, h) : null;
  // (the relief hidden inside each cell: a cell's height is its channel's and this)
  const hid = hiddenRelief(mid, U, erosionRain, { theta: THETA, maxSlope: MAX_SLOPE_M_PER_KM });
  if (lakes) for (let k = 0; k < N; k++) if (lakeId[k] >= 0) hid[k] = 0;
  const rel = steadyState(mid, h, U, erosionRain, { theta: THETA, maxSlope: MAX_SLOPE_M_PER_KM, passes, lakes, frame: edge && { shut: edge.shut, base: edge.bases[0], inflow: edge.inflows[0] } }, (i) => progress('Carving valleys', (i + 1) / passes));
  // the land beneath the young ranges (what is left if one is reshaped or taken away): the same
  // balance without their uplift (whole worlds, not the small previews)
  const ranged = whole && !p.sketch && !p.surface && Math.max(p.W, p.H) >= 1024;
  let baseMid: Float32Array | null = null;
  let relB: Float32Array | null = null;
  let hidB: Float32Array | null = null;
  if (ranged) {
    const Ub = Float32Array.from(U, (u, k) => u - rangeU[k]);
    hidB = hiddenRelief(mid, Ub, erosionRain, { theta: THETA, maxSlope: MAX_SLOPE_M_PER_KM });
    if (lakes) for (let k = 0; k < N; k++) if (lakeId[k] >= 0) hidB[k] = 0;
    relB = steadyState(mid, h, Ub, erosionRain, { theta: THETA, maxSlope: MAX_SLOPE_M_PER_KM, passes: 1, lakes, frame: edge && { shut: edge.shut, base: edge.bases[1], inflow: edge.inflows[0] } });
    baseMid = new Float32Array(N);
    for (let k = 0; k < N; k++) baseMid[k] = land[k] ? Math.max(2, built[k] + relB[k] + hidB[k]) : h[k];
  }
  // the highest ranges ease into the chosen summit height instead of piling past it
  const knee = 0.55 * mtnTop;
  const soft = (v: number) => (v <= knee ? v : knee + (mtnTop - knee) * Math.tanh((v - knee) / Math.max(1, mtnTop - knee)));
  for (let k = 0; k < N; k++)
    if (land[k]) {
      h[k] = Math.max(2, soft(built[k] + rel[k] + hid[k]));
      rug[k] = clamp(U[k] / 500, 0.03, 1);
    }
  creepOver(mid, h, land, U);
  diffuse(mid, h, realism === 'easy' ? 1 : 2);
  // (a lake's surface is level, whatever smoothed the land about it)
  const lakeLevel = new Float32Array(lakeKind.length);
  if (lakes) {
    for (let k = 0; k < N; k++) if (lakeId[k] >= 0) lakeLevel[lakeId[k]] = Math.max(2, soft(built[k] + rel[k]));
    for (let k = 0; k < N; k++) if (lakeId[k] >= 0) h[k] = lakeLevel[lakeId[k]];
  }
  if (!light) {
    clim = climate(mid, h, coastKm, climOpts);
    if (p.sketch) sketchClimate(p.sketch, mid, clim.temp, clim.rain);
  }
  return { h, U, rug, built, baseMid, clim, erosionRain, rel, relB, hid, hidB, soft, edge, ranged, maxE, rough, lakes, lakeLevel, strike: into, ageM, agedM, oro, anc };
}

/**
 * The land about a piece of a continent, worked out coarsely over its whole world: how high that
 * land stands at the map's frame, and what rivers and what air it sends across it.
 */
export function landAbout(m: Making, og: Grid, around: Shaped): Outer {
  const b = raiseRelief(m, og, around, null, true, null);
  const d = steepest(og, b.h, drain(og, b.h, 'winding'));
  return { g: og, h: b.h, d, rel: b.rel, relB: b.relB, flowE: accumulate(og, d, b.erosionRain), flow: accumulate(og, d, b.clim.rain), air: b.clim.air ?? null };
}
