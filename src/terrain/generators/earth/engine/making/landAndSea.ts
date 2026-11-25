import { clamp, smoothstep } from '../../../../../core/math';
import { Simplex3, subSeed } from '../../../../../core/noise3';
import { sketchShape, type Shape } from '../../../../gen/sketch';
import { cellAreaKm2, components, distanceField, dxKm, dyKm, resample, sphereTables, thresholdForFraction, worldForms, worldZoom, type Grid } from '../../../../gen/grid';
import { OLD_BELT } from '../constants';
import type { LakeKind } from '../craters';
import { regionShape, worldShape } from '../shape';
import type { Making } from './making';

/** Where land goes on a grid: the fields its relief is raised from, the sea's level, the land, and the lakes the land closes round. */
export interface Shaped {
  s: Shape;
  /** The sea's level in `s.landness`. */
  t: number;
  land: Uint8Array;
  /** Each cell's distance to the coast, km. */
  coastKm: Float32Array;
  /** Each cell's lake (-1: none); and of each lake its kind, and its depth where its kind does not say it. */
  lakeId: Int32Array;
  lakeKind: LakeKind[];
  lakeDeep: (number | undefined)[];
}

/** What the land about a map is shaped by, known from the map's own shaping: the sea's level, and how much its belts were raised. */
export interface Known {
  t: number;
  beltGain: number;
}

/**
 * Where land goes, on a working grid: the map's own, or the land about a piece of a continent
 * (`known`: the sea's level and the belts' gain, where the map's own shaping has set them; `win`:
 * the part of the grid that is the map, where the grid reaches past it; `about`: makes the land
 * about the grid, once the sea's level is known).
 */
export function landAndSea(m: Making, mid: Grid, known: Known | null, win: Grid | null, about?: (known: Known) => void): Shaped {
  const { p, progress, R, whole, piece, layout, given } = m;
  const tGiven = known ? known.t : null;
  let beltGain = known ? known.beltGain : 1;
  const N = mid.w * mid.h;
  // (lakes: on the map's own land; the land about a piece is worked out without)
  const lakesHere = whole && !p.sketch && !p.surface && tGiven === null;
  const lakeId = new Int32Array(N).fill(-1);
  const lakeKind: LakeKind[] = [];
  const mapKm2 = mid.proj ? p.W * p.H * (dyKm(mid) / mid.step) ** 2 : 4 * Math.PI * R * R;
  // (the sea's level gives the share of land asked for on the map itself)
  const seaAt = (f: Float32Array, fraction: number) => {
    if (tGiven !== null) return tGiven;
    const on = win ? resample(f, mid, win, 'catmull') : f;
    // (land all over: the sea below the lowest of it)
    if (fraction >= 0.995 && win) return on.reduce((a, v) => Math.min(a, v), Infinity) - 0.05;
    return thresholdForFraction(on, win ?? mid, fraction);
  };
  const s = p.sketch ? sketchShape(p.sketch, mid, p.seed) : whole ? worldShape(p, layout, mid, R, progress, given, (f) => seaAt(f, p.landFraction)) : regionShape(p, mid);
  // A map shows its mountains at their full strength: its strongest belt is a range as high as
  // the mountains asked for, whatever plates happened to meet on it (and on a piece of a
  // continent, wherever on its world the map lies).
  let t = p.sketch ? 0 : seaAt(s.landness, p.landFraction);
  // (the strongest belt on the map's own land: one under the sea, or beyond the map's frame,
  // raises no mountains the map shows)
  if (whole && !p.sketch && tGiven === null) {
    const i0 = win ? Math.round((win.x0 - mid.x0) / mid.step) : 0;
    const j0 = win ? Math.round((win.y0 - mid.y0) / mid.step) : 0;
    const i1 = win ? i0 + win.w : mid.w;
    const j1 = win ? j0 + win.h : mid.h;
    let most = 0;
    for (let j = j0; j < j1; j++)
      for (let i = i0; i < i1; i++) {
        const k = j * mid.w + i;
        if (s.landness[k] > t) most = Math.max(most, s.orogen[k], piece ? OLD_BELT * s.old[k] : 0);
      }
    // (a land with no more than a modest upland is a low land: its hills are not made a range)
    beltGain = most > 0.45 ? clamp(0.95 / most, 1, 2.2) : 1;
  }
  if (beltGain > 1 && !p.sketch) for (let k = 0; k < N; k++) s.orogen[k] = Math.min(1.1, s.orogen[k] * beltGain);
  const isCoast = new Uint8Array(N);
  const land = new Uint8Array(N);
  for (let k = 0; k < N; k++) land[k] = s.landness[k] > t ? 1 : 0;
  // pockets of sea inside the land read as noise, not lakes: keep only real inland seas
  {
    // Seas are told apart with the land's necks closed: a bay of the ocean behind a strait
    // narrower than about 2·NECK_KM counts as a sea of its own (else a ring of land broken by
    // straits leaves its whole inside as blotches of shelf "ocean")
    const inner = layout === 'innerSea';
    const narrowSeas = layout === 'archipelago' || layout === 'shattered' || !!p.sketch;
    // (on a world smaller than 3000 km the straits and seas are smaller in proportion)
    const forms = worldForms(mid);
    const NECK_KM = narrowSeas ? 0 : 90 * forms;
    let closedLand = land;
    if (NECK_KM > 0) {
      const toLand = distanceField(mid, land, NECK_KM * 2).dist;
      const grown = Uint8Array.from(toLand, (d) => (d <= NECK_KM ? 1 : 0));
      const toSea = distanceField(mid, Uint8Array.from(grown, (v) => 1 - v), NECK_KM * 2).dist;
      closedLand = Uint8Array.from(toSea, (d, k) => (land[k] || d > NECK_KM ? 1 : 0));
    }
    const water = new Uint8Array(N);
    for (let k = 0; k < N; k++) water[k] = closedLand[k] ? 0 : 1;
    const wc = components(mid, water);
    let biggest = 0;
    for (let c = 1; c < wc.count; c++) if (wc.area[c] > wc.area[biggest]) biggest = c;
    // (a sea worth the name: 0.15 % of a planet; on a flat map, 0.4 % of the map, whatever the
    // world the map is a piece of)
    const minSea = mid.proj ? 0.004 * mapKm2 : 4 * Math.PI * R * R * 1.5e-3;
    // and an inland sea is broad (the Caspian, the Black Sea), not a winding channel through the
    // land: one whose middle lies less than 120 km from its shores is land too
    const fromLand = distanceField(mid, land, 400 * forms).dist;
    const broad = new Float32Array(wc.count);
    for (let k = 0; k < N; k++) {
      const c = wc.label[k];
      if (c >= 0 && fromLand[k] > broad[c]) broad[c] = fromLand[k];
    }
    // and few of them: on Earth enclosed seas are about 1 % of the land (the Caspian, the Black
    // Sea); one is kept at most (an inner-sea world: its sea and one more), and outside the
    // inner-sea layout only one no larger than a few per cent of the land; the rest are land
    let landKm2 = 0;
    for (let k = 0; k < N; k++) if (land[k]) landKm2 += cellAreaKm2(mid, (k / mid.w) | 0);
    // the water the closing took (necks, and narrow bays all along the coasts) goes with the
    // nearer of the seas it lies between: kept with the ocean or a kept sea, land with a dropped one
    // (on a flat map the open sea is also any water that reaches the map's edge: the sea runs on
    // past it, however narrow its strip between the land and the edge)
    const reachesEdge = new Uint8Array(wc.count);
    // (the land about a piece of a continent is made now, with the sea's level known)
    about?.({ t, beltGain });
    if (mid.proj)
      for (let k = 0; k < N; k++) {
        const i = k % mid.w;
        const j = (k - i) / mid.w;
        if (wc.label[k] >= 0 && (i === 0 || j === 0 || i === mid.w - 1 || j === mid.h - 1)) reachesEdge[wc.label[k]] = 1;
      }
    const ocean = (c: number) => c === biggest || !!reachesEdge[c];
    // The waters the land truly closes round (a bay behind a strait is none) are lakes: water
    // with a level of its own, above the sea, on land that is land. No greater than the greatest
    // lake on Earth, the Caspian, and a small share of the map's land; the least are land.
    const lakeOf = new Int32Array(wc.count).fill(-1);
    if (lakesHere) {
      const least = Math.max(9 * cellAreaKm2(mid, mid.h >> 1), 0.0003 * mapKm2);
      const real = components(mid, Uint8Array.from(land, (v) => 1 - v));
      const joined = new Uint8Array(real.count);
      for (let k = 0; k < N; k++) if (wc.label[k] >= 0 && ocean(wc.label[k])) joined[real.label[k]] = 1;
      const closed = new Uint8Array(wc.count).fill(1);
      for (let k = 0; k < N; k++) if (wc.label[k] >= 0 && joined[real.label[k]]) closed[wc.label[k]] = 0;
      [...Array(wc.count).keys()]
        .filter((c) => !ocean(c) && closed[c] && wc.area[c] >= least && wc.area[c] <= Math.min(450000 * forms * forms, 0.08 * landKm2))
        .sort((a, b) => wc.area[b] - wc.area[a])
        .slice(0, 8)
        .forEach((c) => {
          lakeOf[c] = lakeKind.length;
          lakeKind.push('pocket');
        });
    }
    // A water too great for a lake is a sea at the ocean's level (the Caspian, the Black Sea).
    // Few of them: on Earth enclosed seas are about 1 % of the land; a world keeps one at most
    // (the lands round a sea: their sea and one more), and outside that layout only one no larger
    // than a few per cent of the land; the rest are land. On a piece of a continent every one
    // is kept: what the map shows closed round may be an arm of its world's sea.
    const ranked = [...Array(wc.count).keys()]
      .filter((c) => !ocean(c) && lakeOf[c] < 0 && wc.area[c] >= minSea && broad[c] >= (inner ? 120 : 200) * forms && (inner || !!win || wc.area[c] <= 0.04 * landKm2))
      .sort((a, b) => wc.area[b] - wc.area[a]);
    const keep = new Set(ranked.slice(0, inner ? 2 : win ? 8 : 1));
    const dropped = new Uint8Array(N);
    const open = new Uint8Array(N);
    for (let k = 0; k < N; k++) {
      const c = wc.label[k];
      if (c < 0) continue;
      if (ocean(c) || keep.has(c)) open[k] = 1;
      else dropped[k] = 1;
    }
    const dDrop = distanceField(mid, dropped, NECK_KM * 3 + 1).dist;
    const dOpen = distanceField(mid, open, NECK_KM * 3 + 1).dist;
    const filled = new Uint8Array(N);
    let filledKm2 = 0;
    let allKm2 = 0;
    // (counted on the map itself, where the grid reaches past it)
    const wi0 = win ? Math.round((win.x0 - mid.x0) / mid.step) : 0;
    const wj0 = win ? Math.round((win.y0 - mid.y0) / mid.step) : 0;
    const wi1 = win ? wi0 + win.w : mid.w;
    const wj1 = win ? wj0 + win.h : mid.h;
    for (let k = 0; k < N; k++) {
      const j = (k / mid.w) | 0;
      const i = k - j * mid.w;
      const onMap = i >= wi0 && i < wi1 && j >= wj0 && j < wj1;
      const a = onMap ? cellAreaKm2(mid, j) : 0;
      allKm2 += a;
      if (land[k]) continue;
      if (dropped[k] || (wc.label[k] < 0 && dDrop[k] < dOpen[k])) {
        land[k] = 1;
        filled[k] = 1;
        // (a lake is water still: no land beyond the share asked for)
        if (dropped[k] && lakeOf[wc.label[k]] >= 0) lakeId[k] = lakeOf[wc.label[k]];
        else filledKm2 += a;
      }
    }
    // And the narrow waters the land closes round (long lakes, too narrow to have counted as a
    // sea above): lakes too if great enough, else land. No water on the land is left at the
    // sea's level but a sea.
    if (lakesHere) {
      const real = components(mid, Uint8Array.from(land, (v) => 1 - v));
      const sea = new Uint8Array(real.count);
      for (let k = 0; k < N; k++) {
        if (land[k]) continue;
        const i = k % mid.w;
        const j = (k - i) / mid.w;
        if (open[k] || (mid.proj && (i === 0 || j === 0 || i === mid.w - 1 || j === mid.h - 1))) sea[real.label[k]] = 1;
      }
      const least = Math.max(6 * cellAreaKm2(mid, mid.h >> 1), 0.0002 * mapKm2);
      const most = Math.min(450000 * forms * forms, 0.08 * landKm2);
      const lake = new Int32Array(real.count).fill(-1);
      for (let c = 0; c < real.count; c++)
        if (!sea[c] && real.area[c] >= least && real.area[c] <= most && lakeKind.length < 24) {
          lake[c] = lakeKind.length;
          lakeKind.push('pocket');
        }
      for (let k = 0; k < N; k++) {
        if (land[k] || sea[real.label[k]]) continue;
        land[k] = 1;
        filled[k] = 1;
        if (lake[real.label[k]] >= 0) lakeId[k] = lake[real.label[k]];
        else {
          const j = (k / mid.w) | 0;
          const i = k - j * mid.w;
          if (i >= wi0 && i < wi1 && j >= wj0 && j < wj1) filledKm2 += cellAreaKm2(mid, j);
        }
      }
    }
    // The pockets made land are land beyond the share asked for: the sea rises a little on the
    // other coasts to give it back (some per cent at most: more would drown the land's shape).
    if (!p.sketch && tGiven === null && filledKm2 > 0.01 * allKm2) {
      const giveBack = Math.min(filledKm2 / allKm2, 0.14);
      const t2 = seaAt(s.landness, Math.max(0.01, p.landFraction - giveBack));
      for (let k = 0; k < N; k++) if (land[k] && !filled[k] && s.landness[k] <= t2) land[k] = 0;
      t = t2;
      // (the sea rises on the sea's own coasts: water it would leave closed round by land, or
      // by a lake's shore, stays land)
      const reached = new Uint8Array(N);
      const stack = new Int32Array(N);
      let sp = 0;
      for (let k = 0; k < N; k++)
        if (open[k] && !land[k]) {
          reached[k] = 1;
          stack[sp++] = k;
        }
      while (sp) {
        const k = stack[--sp];
        const j = (k / mid.w) | 0;
        const i = k - j * mid.w;
        for (let q = 0; q < 4; q++) {
          const jj = j + (q === 2 ? 1 : q === 3 ? -1 : 0);
          let ii = i + (q === 0 ? 1 : q === 1 ? -1 : 0);
          if (jj < 0 || jj >= mid.h) continue;
          if (mid.wrap) ii = (ii + mid.w) % mid.w;
          else if (ii < 0 || ii >= mid.w) continue;
          const n = jj * mid.w + ii;
          if (!reached[n] && !land[n]) {
            reached[n] = 1;
            stack[sp++] = n;
          }
        }
      }
      for (let k = 0; k < N; k++)
        if (!land[k] && !reached[k]) {
          land[k] = 1;
          filled[k] = 1;
        }
    }
  }
  for (let j = 0; j < mid.h; j++)
    for (let i = 0; i < mid.w; i++) {
      const k = j * mid.w + i;
      const r = mid.wrap ? j * mid.w + ((i + 1) % mid.w) : i + 1 < mid.w ? k + 1 : k;
      const d = j + 1 < mid.h ? k + mid.w : k;
      if (land[r] !== land[k]) isCoast[k] = isCoast[r] = 1;
      if (land[d] !== land[k]) isCoast[k] = isCoast[d] = 1;
    }
  const coastKm = distanceField(mid, isCoast, 4000).dist;
  // ---- lakes in the land's own hollows: long and deep along a rift where the land is pulled
  // apart (Tanganyika, Baikal); broad and shallow where it sags or is bent down before a range
  if (lakesHere) {
    const Zl = worldZoom(mid);
    const forms = worldForms(mid);
    const nearBy = Math.max(0.5, 1 / Zl) * forms;
    const n = new Simplex3(subSeed(p.seed, 90));
    const T = sphereTables(mid);
    const wet = new Uint8Array(N);
    const sigma = (layout === 'shattered' ? 230 : 150) * nearBy;
    for (let j = 0; j < mid.h; j++) {
      const dy = dyKm(mid, j);
      const dx = dxKm(mid, j);
      for (let i = 0; i < mid.w; i++) {
        const k = j * mid.w + i;
        if (!land[k] || lakeId[k] >= 0) continue;
        const x = Zl * T.cosLat[j] * T.cosLon[i];
        const y = Zl * T.cosLat[j] * T.sinLon[i];
        const z = Zl * T.sinLat[j];
        const rf = s.rift[k];
        if (rf > 0.42 && coastKm[k] > 50 * forms) {
          // (how far from the rift's axis: the trough's floor is where its sides level out)
          const l = mid.wrap ? j * mid.w + ((i - 1 + mid.w) % mid.w) : j * mid.w + Math.max(0, i - 1);
          const r = mid.wrap ? j * mid.w + ((i + 1) % mid.w) : j * mid.w + Math.min(mid.w - 1, i + 1);
          const u = Math.max(0, j - 1) * mid.w + i;
          const d = Math.min(mid.h - 1, j + 1) * mid.w + i;
          const axisKm = (Math.hypot((s.rift[r] - s.rift[l]) / (2 * dx), (s.rift[d] - s.rift[u]) / (2 * dy)) / rf) * sigma * sigma;
          // (some reaches of a rift hold water, others are dry floor; a lake swells and narrows)
          const half = Math.max(0.6 * dy, (12 + 20 * smoothstep(-0.2, 0.5, n.fbm(x + 5.1, y, z, 11, 2))) * nearBy);
          if (n.fbm(x, y, z, 5, 2) > 0.08 && axisKm < half) wet[k] = 1;
        }
        const b = s.basin?.[k] ?? 0;
        if (!wet[k] && b > 0.5 && coastKm[k] > 120 * forms && b + 0.3 * n.fbm(x - 3.3, y + 2.1, z, 6, 3) > 0.94) wet[k] = 2;
      }
    }
    // the greatest first, while the lakes are a couple of per cent of the land (as on Earth)
    let landKm2 = 0;
    for (let k = 0; k < N; k++) if (land[k]) landKm2 += cellAreaKm2(mid, (k / mid.w) | 0);
    const wc = components(mid, Uint8Array.from(wet, (v) => (v ? 1 : 0)));
    const least = 3 * cellAreaKm2(mid, mid.h >> 1);
    const lakeOf = new Int32Array(wc.count).fill(-1);
    let sum = 0;
    for (const c of [...Array(wc.count).keys()].sort((a, b) => wc.area[b] - wc.area[a])) {
      if (wc.area[c] < least || wc.area[c] > 0.012 * landKm2 || sum + wc.area[c] > 0.022 * landKm2) continue;
      sum += wc.area[c];
      lakeOf[c] = lakeKind.length;
      lakeKind.push('rift');
    }
    for (let k = 0; k < N; k++) {
      const c = wc.label[k];
      if (c < 0 || lakeOf[c] < 0) continue;
      lakeId[k] = lakeOf[c];
      if (wet[k] === 2) lakeKind[lakeOf[c]] = 'basin';
    }
  }
  return { s, t, land, coastKm, lakeId, lakeKind, lakeDeep: [] };
}
