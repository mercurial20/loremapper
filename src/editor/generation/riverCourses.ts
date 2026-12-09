import { chaikin, evenSpacing, mulberry32 } from '../../core/math';
import { alongCurve, nearestOnCurve, riverCurve, RIVER_HW_MIN } from '../../model/rivers';
import type { PathFeature, Vec2 } from '../../model/types';
import { isOpenWater } from '../../terrain/lakes';
import { RiverSegments, selfCrossing } from '../../terrain/riverSegments';
import { targetSinuosity } from '../../terrain/sourceRun';
import { isLake, type TerrainModel } from '../../terrain/TerrainModel';

/*
 * A generated river as it lies on the land: as wide as it truly is, winding over its floodplain as
 * a river of that width winds, and ending where it ends, in the sea or in the river it joins.
 *
 * The generator traces its rivers on a grid coarser than the map's, and they were drawn as it gave
 * them: a smoothed line through points a kilometre or more apart, a cell or two wide whatever they
 * carried. Seen close, a stream of a few tens of metres was a channel 150 to 500 m broad (2 km on a
 * map of 2000 km), running in straight reaches a kilometre long with sharp turns between, and a
 * tributary stopped beside the river it fed, joined to nothing (seen by the users: «слишком огромной
 * ширины и по формам не такие как земные», «не доходят в никуда»).
 */

/**
 * The narrowest loops a river is wound in, cells: the map keeps, for each cell near rivers, the two
 * pieces of river nearest it (see riverField.ts), and loops finer than this bring a third strand of
 * the same river into a cell, which is then left undrawn, a gap in the river.
 */
const MIN_LOOP = 0.5;
/** Bends a river makes, in its widths from one to the next (8 to 12 on Earth's rivers; Leopold & Wolman 1960). */
const WAVELENGTH = 8.3;

export interface GeneratedRiver {
  /** Its course as the generator traced it, source to mouth, map cells. */
  points: Vec2[];
  /** Its width at the mouth, map cells (its true one). */
  width: number;
}

export interface LaidRiver {
  points: Vec2[];
  width: number;
  outlet?: PathFeature['outlet'];
}

/**
 * The generator's rivers laid on the land (greatest first, each wound clear of those already
 * laid), each ending in the sea or joined to the river it flows into (`outlet`, by its index here
 * once the rivers are made paths: see `riverOutlets`).
 */
export function layRivers(model: TerrainModel, rivers: GeneratedRiver[], seed: number): (LaidRiver & { into: number | null })[] {
  const order = rivers.map((_, i) => i).sort((a, b) => rivers[b].width - rivers[a].width);
  const laid: ((LaidRiver & { into: number | null }) | null)[] = rivers.map(() => null);
  const segments = new RiverSegments<number>(model.geo);
  // the cells beside a river laid (only a bend there need be checked against crossing it)
  const near = new Uint8Array(model.W * model.H);
  const besideLaid = (p: Vec2) => {
    const x = model.geo.wrapX(Math.floor(p[0]));
    const y = Math.floor(p[1]);
    return y >= 0 && y < model.H && x >= 0 && x < model.W && near[y * model.W + x] === 1;
  };
  const crossesNone = (a: Vec2, b: Vec2) => (!besideLaid(a) && !besideLaid(b)) || !segments.first(a, b);
  const curves: (Vec2[] | null)[] = rivers.map(() => null);
  for (const i of order) {
    const r = rivers[i];
    let points = winding(model, r, (seed ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0, crossesNone);
    // where it ends: in the river it meets (a greater one, laid already), or in the sea
    let into: number | null = null;
    let t = 0;
    const end = points[points.length - 1];
    let best = Infinity;
    for (const j of order) {
      const c = curves[j];
      if (!c) continue;
      const near = nearestOnCurve(c, end);
      if (near.d < best) {
        best = near.d;
        into = j;
        t = near.t;
      }
    }
    if (into !== null && best < Math.max(1.5, laid[into]!.width * 2) && !inSea(model, end)) {
      // ended on the river it joins: the course is cut where it first comes to that river's bank, and
      // runs on to the very point of its line it joins (no gap, no stub across it)
      const trunk = curves[into]!;
      const bank = laid[into]!.width / 2 + 0.25;
      let cut = points.length - 1;
      for (let k = Math.max(1, points.length - 40); k < points.length - 1; k++)
        if (nearestOnCurve(trunk, points[k]).d < bank) {
          cut = k;
          break;
        }
      const join = nearestOnCurve(trunk, points[cut]);
      points = [...points.slice(0, Math.max(1, cut)), alongCurve(trunk, join.t).at];
      t = join.t;
    } else into = null;
    const out: LaidRiver & { into: number | null } = { points, width: r.width, into, ...(into === null && inSea(model, end) ? { outlet: { kind: 'water' as const } } : {}) };
    if (into !== null) out.outlet = { kind: 'path', id: '', t };
    laid[i] = out;
    const c = riverCurve(points);
    curves[i] = c;
    for (let k = 1; k < c.length; k++) segments.add(c[k - 1], c[k], i);
    for (const [px, py] of c)
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const x = model.geo.wrapX(Math.floor(px) + dx);
          const y = Math.floor(py) + dy;
          if (y >= 0 && y < model.H && x >= 0 && x < model.W) near[y * model.W + x] = 1;
        }
  }
  return laid as (LaidRiver & { into: number | null })[];
}

/** Whether a point is in the sea (or lies so low on the shore that the river is at its mouth). */
function inSea(model: TerrainModel, p: Vec2): boolean {
  const x = model.geo.wrapX(p[0]);
  return model.heightAt(x, p[1]) < model.seaLevel + 0.5 || isOpenWater(model, x, p[1]);
}

/**
 * A river's course wound over its floodplain: freely where the land is level, hardly at all on a
 * steep reach (its sinuosity by the slope, as Earth's rivers: about 2 under 0.1 m a km, 1.1 at 2 %),
 * held at its source and mouth, never out into the sea, up the valley side or across a river laid.
 */
function winding(model: TerrainModel, r: GeneratedRiver, seed: number, crossesNone: (a: Vec2, b: Vec2) => boolean): Vec2[] {
  const course = evenSpacing(chaikin(r.points as [number, number][], 2), 0.5) as Vec2[];
  const n = course.length;
  if (n < 3) return course;
  const lengths = [0];
  for (let k = 1; k < n; k++) lengths.push(lengths[k - 1] + Math.hypot(course[k][0] - course[k - 1][0], course[k][1] - course[k - 1][1]));
  const total = lengths[n - 1];
  if (total < 4) return course;
  const position = (s: number): [number, number] => {
    let lo = 1;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (lengths[mid] < s) lo = mid + 1;
      else hi = mid;
    }
    return [lo, Math.max(0, Math.min(1, (s - lengths[lo - 1]) / Math.max(1e-9, lengths[lo] - lengths[lo - 1])))];
  };
  const at = (s: number): Vec2 => {
    const [i, f] = position(Math.max(0, Math.min(total, s)));
    return [course[i - 1][0] + f * (course[i][0] - course[i - 1][0]), course[i - 1][1] + f * (course[i][1] - course[i - 1][1])];
  };
  const ground = course.map(([x, y]) => model.heightAt(model.geo.wrapX(x), y));
  const groundAt = (s: number) => {
    const [i, f] = position(Math.max(0, Math.min(total, s)));
    return ground[i - 1] + f * (ground[i] - ground[i - 1]);
  };
  const cellM = model.geo.kmPerCellY * 1000;
  // its width along the way, as the map draws a tapering river (see ownWidth)
  const width = (s: number) => Math.max(2 * RIVER_HW_MIN, r.width * (0.22 + 0.78 * Math.pow(Math.max(0, s / total), 0.8)));
  const loops = (s: number) => Math.max(MIN_LOOP, width(s));
  const slopeAt = (s: number) => {
    const half = Math.max(5, 20 * loops(s));
    const distance = Math.hypot(at(s - half)[0] - at(s + half)[0], at(s - half)[1] - at(s + half)[1]) * cellM;
    return Math.max(0, groundAt(s - half) - groundAt(s + half)) / Math.max(1e-6, distance);
  };
  const mobility = (s: number) => {
    const w = loops(s);
    const ends = Math.min(1, s / (3 * w), (total - s) / (3 * w));
    if (ends <= 0) return 0;
    const [x, y] = at(s);
    return inSea(model, [x, y]) ? 0 : ends;
  };
  // how far above its course it may wander up the floodplain
  const rise = (s: number) => 3 + 1.5e-3 * width(s) * cellM;
  const allowed = (x: number, y: number, s: number) => {
    if (y < 0 || y >= model.H || (!model.geo.wraps && (x < 0 || x >= model.W))) return false;
    const wx = model.geo.wrapX(x);
    const g = model.heightAt(wx, y);
    if (g < model.seaLevel + 0.5) return false;
    const lv = model.lake.get(Math.floor(wx), Math.floor(y));
    if (isLake(lv) && lv > g) return false;
    // (a bend moves along its valley too: the floor it is held to is the valley's where it moves)
    const [i, f] = position(Math.max(0, Math.min(total, s)));
    const base: Vec2 = [course[i - 1][0] + f * (course[i][0] - course[i - 1][0]), course[i - 1][1] + f * (course[i][1] - course[i - 1][1])];
    const dx = course[i][0] - course[i - 1][0];
    const dy = course[i][1] - course[i - 1][1];
    const along = ((x - base[0]) * dx + (y - base[1]) * dy) / Math.max(1e-9, Math.hypot(dx, dy));
    return g <= groundAt(s + along) + rise(s);
  };
  // The bends: a sine-generated curve, the shape Earth's free meanders take (Langbein & Leopold
  // 1966), with Kinoshita's (1961) skew, the loops leaning downstream: the river's heading off its
  // valley's swings as ω·sin φ, ω set by the reach's sinuosity, one swing every WAVELENGTH widths,
  // no two loops alike. Where a bend would leave the floodplain or meet a river laid, the swings of
  // that reach are made smaller and the course drawn again.
  const bins = Math.ceil(total) + 1;
  const damp = new Float32Array(bins).fill(1);
  const rnd = mulberry32(seed);
  const waves = Array.from({ length: 4096 }, () => [0.7 + 0.6 * rnd(), 0.65 + 0.5 * rnd()]);
  const target = Array.from({ length: bins }, (_, b) => omegaFor(targetSinuosity(slopeAt(b))));
  let points: Vec2[] = course;
  for (let pass = 0; pass < 6; pass++) {
    const out: Vec2[] = [course[0]];
    const bad = new Set<number>();
    let sigma = 0;
    let y = 0;
    let phi = 0;
    let wave = 0;
    let [mult, amp] = waves[0];
    let prev: Vec2 = course[0];
    for (let step = 0; sigma < total && step < 400000; step++) {
      const b = Math.min(bins - 1, Math.floor(sigma));
      const M = WAVELENGTH * loops(sigma) * mult;
      const ds = M / 24;
      const omega = Math.min(1.5, target[b] * amp * damp[b] * mobility(sigma));
      phi += (2 * Math.PI * ds) / M;
      if (phi >= 2 * Math.PI) {
        // a new loop: its own length and swing
        phi -= 2 * Math.PI;
        wave = (wave + 1) % waves.length;
        [mult, amp] = waves[wave];
      }
      const o3 = omega * omega * omega;
      const theta = omega * Math.sin(phi) + o3 * (KINOSHITA_SKEW * Math.cos(3 * phi) - KINOSHITA_FLAT * Math.sin(3 * phi)) - Math.max(-0.6, Math.min(0.6, (0.5 * y) / M));
      sigma += ds * Math.cos(theta);
      y += ds * Math.sin(theta);
      if (sigma >= total) break;
      // (held at its source and mouth)
      const hold = Math.min(1, sigma / (3 * M), (total - sigma) / (3 * M));
      const [cx, cy] = at(sigma);
      const [ax, ay] = at(sigma - 0.25);
      const [bx, by] = at(sigma + 0.25);
      const l = Math.hypot(bx - ax, by - ay) || 1;
      const p: Vec2 = [cx - ((by - ay) / l) * y * hold, cy + ((bx - ax) / l) * y * hold];
      if (Math.hypot(p[0] - cx, p[1] - cy) > 0.05 && (!allowed(p[0], p[1], sigma) || !crossesNone(prev, p))) bad.add(b);
      if (step % 3 === 0) {
        out.push(p);
        prev = p;
      }
    }
    out.push(course[n - 1]);
    points = out;
    if (!bad.size) break;
    for (const b of bad) for (let d = -2; d <= 2; d++) if (b + d >= 0 && b + d < bins) damp[b + d] *= pass < 4 ? 0.55 : 0;
  }
  // a neck the spline crosses is cut off, as a river cuts through the neck of a loop
  for (let pass = 0; pass < 64; pass++) {
    const curve = riverCurve(points);
    const hit = selfCrossing(curve, model.geo);
    if (!hit) break;
    const per = (curve.length - 1) / (points.length - 1);
    const from = Math.floor(hit.from / per);
    const to = Math.ceil((hit.to + 1) / per);
    const first = to > from + 1 ? from + 1 : Math.min(points.length - 2, Math.max(1, from + 1));
    const last = Math.max(first + 1, to);
    points = [...points.slice(0, first), ...points.slice(last)];
  }
  return points;
}

/** Kinoshita's skew and flattening of a loop (the third harmonic of its heading). */
const KINOSHITA_SKEW = 1 / 32;
const KINOSHITA_FLAT = 1 / 192;

/** J0, the Bessel function of the first kind: a sine-generated curve swinging ω is 1/J0(ω) times as long as its valley. */
function besselJ0(w: number): number {
  let sum = 0;
  const N = 64;
  for (let k = 0; k < N; k++) sum += Math.cos(w * Math.sin(((k + 0.5) / N) * Math.PI));
  return sum / N;
}

/** The swing of a sine-generated curve as winding as `sinuosity` (its length over its valley's). */
export function omegaFor(sinuosity: number): number {
  if (sinuosity <= 1) return 0;
  let lo = 0;
  let hi = 2.2;
  for (let k = 0; k < 30; k++) {
    const mid = (lo + hi) / 2;
    if (1 / besselJ0(mid) < sinuosity) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Laid rivers made paths: the river each joins named by its path's id. */
export function riverOutlets(laid: (LaidRiver & { into: number | null })[], ids: string[]): (PathFeature['outlet'] | undefined)[] {
  return laid.map((r) => (r.into !== null && r.outlet?.kind === 'path' ? { kind: 'path', id: ids[r.into], t: r.outlet.t } : r.outlet));
}
