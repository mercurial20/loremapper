import { COVER_TONES, groundUnder, kindOf, type Building, type BuildingShape, type RoofCover, type Scale } from './buildings';
import { inWater, nearestOnRoad, onRoad, overlaps, pointAlong, refusal, roadLength, rowAlong, runOf, settleBeside, type RoadLine } from './buildingRules';
import { planOf, type Plot, type PlotUse } from './plots';
import { sampleSpline } from './curves';

/*
 * A village, planned. From a place to begin at and the lie of the land: a main street that
 * keeps to level ground (it runs along the slope, not up it) and stops at water, a couple of
 * lanes off it, houses in rows along them all, a larger house by the middle of the street, and
 * the round of fields about it. A plan only: streets as lines, buildings as data; what is made
 * of it is the editor's (see editor/village.ts), and all of it may be changed by hand after.
 *
 * Sizes are a real village's: a street of some 250 m, houses of 9 by 6 m each in its yard, forty
 * of them or so.
 */

export interface VillageEnv {
  /** Where the village is to be, in the world's cells. */
  centre: [number, number];
  scale: Scale;
  /** What the plan's chances are drawn by: the same village for the same seed. */
  seed: string;
  /** The height of the ground at a point of the world, metres. */
  groundAt(x: number, y: number): number;
  /** Whether a point of the world is water. */
  wetAt(x: number, y: number): boolean;
  /** Whether a point of the world may be built on: it lies in the place the village is planned for. */
  inPlace(x: number, y: number): boolean;
  /** The roads and the buildings that are there already. */
  roads: RoadLine[];
  buildings: Building[];
  newId(): string;
}

/** A street of the plan: the points its line is drawn through (the world's cells), and how broad it is, metres. */
export interface PlannedStreet {
  id: string;
  points: [number, number][];
  widthM: number;
  main: boolean;
}

export interface VillagePlan {
  streets: PlannedStreet[];
  buildings: Building[];
  /** Every house's own plot behind it (see model/plots.ts). */
  plots: Plot[];
  /** The round of fields about the village: its middle (the world's cells) and its radius, metres. */
  fields: { x: number; y: number; rM: number };
}

/** The main street's length each way from the middle, metres (the least, and how much more by chance); a lane's. */
const STREET_HALF_M = 110;
const STREET_MORE_M = 50;
const LANE_M = 80;
const LANE_MORE_M = 40;
/** How far apart a village's houses stand at most beyond the least gap, metres: each has its yard. */
const YARD_M = 16;
/** A street is laid out in steps of this many metres; a slope steeper than this along it stops it. */
const STEP_M = 20;
const STEEP_ALONG = 0.14;
/** An existing road this near the village's middle, metres, is its main street: no other is laid. */
const ROAD_NEAR_M = 120;
/** How broad the main street and a lane are, metres. */
const MAIN_M = 5;
const LANE_WIDTH_M = 3;

/** A village house, and the larger house by the middle of the street. */
export const VILLAGE_HOUSE: BuildingShape = { w: 9, d: 6, rot: 0, storeys: 1, roof: 'gable', cover: 'thatch' };
export const VILLAGE_HALL: BuildingShape = { ...kindOf('church')!.shape, kind: 'church' };
/** What a village roofs its houses with, and how likely each is: one roofing to a village, in a few of its tones, so the roofs are alike and not the same. */
const VILLAGE_COVERS: [RoofCover, number][] = [['thatch', 0.55], ['shingle', 0.25], ['turf', 0.1], ['tile', 0.1]];

/** Which way the ground rises at a point: metres up per metre east and south (over a span of 60 m). */
function slopeAt(env: VillageEnv, x: number, y: number): [number, number] {
  const dx = 30 / env.scale.mx;
  const dy = 30 / env.scale.my;
  return [(env.groundAt(x + dx, y) - env.groundAt(x - dx, y)) / 60, (env.groundAt(x, y + dy) - env.groundAt(x, y - dy)) / 60];
}

/**
 * A street laid out from a point in a direction (a unit vector, east and south), `length` metres
 * at most, in steps: it bends a little by chance, turns to run along the slope where the ground
 * is not level, and stops before water, before the place's edge, and before ground too steep to
 * go on along. Returns the points passed (the first: the start).
 */
function layOut(env: VillageEnv, from: [number, number], dir: [number, number], length: number, rnd: () => number): [number, number][] {
  const pts: [number, number][] = [from];
  let [x, y] = from;
  let heading = Math.atan2(dir[1], dir[0]);
  for (let gone = 0; gone < length; gone += STEP_M) {
    heading += (rnd() - 0.5) * 0.3;
    // (along the slope: the way across the rise nearest the way it is going)
    const [gx, gy] = slopeAt(env, x, y);
    const g = Math.hypot(gx, gy);
    if (g > 0.03) {
      let level = Math.atan2(gx, -gy);
      if (Math.cos(level - heading) < 0) level += Math.PI;
      const turn = Math.atan2(Math.sin(level - heading), Math.cos(level - heading));
      heading += turn * Math.min(1, g / 0.12) * 0.6;
    }
    const nx = x + (Math.cos(heading) * STEP_M) / env.scale.mx;
    const ny = y + (Math.sin(heading) * STEP_M) / env.scale.my;
    if (!env.inPlace(nx, ny) || env.wetAt(nx, ny)) break;
    if (Math.abs(env.groundAt(nx, ny) - env.groundAt(x, y)) / STEP_M > STEEP_ALONG) break;
    x = nx;
    y = ny;
    pts.push([x, y]);
  }
  return pts;
}

/** A street's line as buildings see it: the smooth curve through its points, half its breadth. */
export function lineOf(st: PlannedStreet, s: Scale): RoadLine {
  return { id: st.id, pts: sampleSpline(st.points, 2.5 * s.my) as [number, number][], halfM: st.widthM / 2 };
}

/** A village planned about a point (see the file's head). Null: there is no room for one there (water, the place's edge or steep ground all round). */
export function planVillage(env: VillageEnv): VillagePlan | null {
  const rnd = runOf(env.seed);
  const s = env.scale;
  const [cx, cy] = env.centre;
  if (env.wetAt(cx, cy) || !env.inPlace(cx, cy)) return null;
  const streets: PlannedStreet[] = [];

  // ---- the main street: a road that is there already, near the middle; or one laid out
  let main: RoadLine | null = null;
  let from = 0;
  let to = 0;
  let nearest: { road: RoadLine; d: number; along: number } | null = null;
  for (const road of env.roads) {
    const n = nearestOnRoad(road, s, cx, cy);
    if (n && n.d <= ROAD_NEAR_M && (!nearest || n.d < nearest.d)) nearest = { road, d: n.d, along: n.along };
  }
  const half = STREET_HALF_M + rnd() * STREET_MORE_M;
  if (nearest) {
    main = nearest.road;
    from = Math.max(0, nearest.along - half);
    to = Math.min(roadLength(main, s), nearest.along + half);
  } else {
    // (along the slope where the ground is not level; any way where it is)
    const [gx, gy] = slopeAt(env, cx, cy);
    const any = rnd() * Math.PI;
    const dir: [number, number] = Math.hypot(gx, gy) > 0.02 ? [-gy / Math.hypot(gx, gy), gx / Math.hypot(gx, gy)] : [Math.cos(any), Math.sin(any)];
    const one = layOut(env, [cx, cy], dir, half, rnd);
    const other = layOut(env, [cx, cy], [-dir[0], -dir[1]], half, rnd);
    // (every other point of the walk: the line through them is smooth)
    const walk = [...other.slice(1).reverse(), ...one];
    if (walk.length < 4) return null;
    const points = walk.filter((_, i) => i % 2 === 0 || i === walk.length - 1);
    const street: PlannedStreet = { id: env.newId(), points, widthM: MAIN_M, main: true };
    streets.push(street);
    main = lineOf(street, s);
    to = roadLength(main, s);
  }
  const span = to - from;
  if (span < 80) return null;

  // ---- lanes off it: two, three off a long street, to this side and that
  const lanes = span > 270 ? 3 : 2;
  for (let i = 0; i < lanes; i++) {
    const at = pointAlong(main, s, from + (span * (i + 0.6 + 0.3 * rnd())) / (lanes + 0.5));
    if (!at) continue;
    const side = i % 2 === 0 ? 1 : -1;
    const lean = (rnd() - 0.5) * 0.5;
    // (across the street, leaning a little)
    const across = Math.atan2(at.tx * side, -at.ty * side) + lean;
    const pts = layOut(env, [at.x, at.y], [Math.cos(across), Math.sin(across)], LANE_M + rnd() * LANE_MORE_M, rnd);
    if (pts.length < 3) continue;
    streets.push({ id: env.newId(), points: pts.filter((_, k) => k % 2 === 0 || k === pts.length - 1), widthM: LANE_WIDTH_M, main: false });
  }

  // ---- buildings: the larger house by the middle of the main street, then rows along every street
  const lines = streets.map((st) => lineOf(st, s));
  const roads = [...env.roads, ...lines];
  const made: Building[] = [];
  const free = (b: Building, row: Building[] = []) => env.inPlace(b.x, b.y) && !refusal(b, s, [...env.buildings, ...made, ...row], roads, env.groundAt, env.wetAt);
  const mid = (from + to) / 2;
  const hallAt = pointAlong(main, s, mid);
  if (hallAt) {
    const hall = settleBeside({ id: env.newId(), x: 0, y: 0, ...VILLAGE_HALL }, main, rnd() < 0.5 ? 1 : -1, mid, s, (b) => free(b), 60);
    if (hall) made.push(hall);
  }
  made.push(...rowAlong(main, VILLAGE_HOUSE, s, rnd, env.newId, free, from, to, 600, YARD_M));
  for (const line of lines) if (line.id !== main.id) made.push(...rowAlong(line, VILLAGE_HOUSE, s, rnd, env.newId, free, main.halfM + 4, undefined, 600, YARD_M));
  if (made.length < 3) return null;
  // ---- the village's look: one roofing, most roofs of one tone of it, the rest of two more; a few long houses and barns among them
  let pick = rnd();
  const cover = VILLAGE_COVERS.find(([, share]) => (pick -= share) < 0)?.[0] ?? 'thatch';
  const tones = [0, 1, 2].map(() => Math.floor(rnd() * COVER_TONES));
  for (const b of made) {
    if (b.kind) continue;
    const r = rnd();
    b.cover = cover;
    b.tone = tones[r < 0.6 ? 0 : r < 0.85 ? 1 : 2];
    if (b.w > 11.5 && rnd() < 0.5) b.kind = rnd() < 0.5 ? 'longhouse' : 'barn';
  }

  // ---- every house's own plot: behind it, at right angles to its street, as deep as there is room for, fenced
  const plots: Plot[] = [];
  for (const b of made) {
    if (b.kind === 'church') continue;
    let near: { line: RoadLine; n: NonNullable<ReturnType<typeof nearestOnRoad>> } | null = null;
    for (const line of roads) {
      const n = nearestOnRoad(line, s, b.x, b.y);
      if (n && (!near || n.d < near.n.d)) near = { line, n };
    }
    if (!near) continue;
    // (away from the street: from the nearest point of its line to the house)
    const ox = (b.x - near.n.x) * s.mx;
    const oy = (b.y - near.n.y) * s.my;
    const len = Math.hypot(ox, oy) || 1;
    const rot = Math.atan2(near.n.ty, near.n.tx);
    // (how much of the street the house takes, and how far back it reaches: by which way it is turned)
    const along = Math.abs(Math.cos(b.rot - rot)) > 0.7;
    const front = (along ? b.w : b.d) + 4;
    const back = (along ? b.d : b.w) / 2;
    const r = rnd();
    const use: PlotUse = r < 0.5 ? 'garden' : r < 0.72 ? 'orchard' : 'pen';
    for (const depth of use === 'pen' ? [26, 18] : [75, 55, 38, 24]) {
      const off = back + 1 + depth / 2;
      const plot: Plot = { id: env.newId(), x: b.x + ((ox / len) * off) / s.mx, y: b.y + ((oy / len) * off) / s.my, w: front, d: depth, rot, use, house: b.id };
      const plan = planOf(plot);
      if (!env.inPlace(plot.x, plot.y) || inWater(plan, s, env.wetAt) || onRoad(plan, roads, s)) continue;
      if ([...env.buildings, ...made].some((o) => o.id !== b.id && overlaps(plan, o, s, 0)) || plots.some((o) => overlaps(plan, planOf(o), s, 0))) continue;
      plots.push(plot);
      break;
    }
  }

  // ---- what a village has beside houses: a smithy at the street's end, an inn by its middle, a mill by the water
  const houses = made.filter((b) => !b.kind);
  const alongMain = (b: Building) => nearestOnRoad(main!, s, b.x, b.y)?.along ?? 0;
  const byEnd = houses.slice().sort((a, b) => Math.abs(alongMain(b) - mid) - Math.abs(alongMain(a) - mid))[0];
  if (byEnd) byEnd.kind = 'smithy';
  const byMid = houses.filter((b) => b !== byEnd).sort((a, b) => Math.abs(alongMain(a) - mid) - Math.abs(alongMain(b) - mid))[0];
  if (byMid && houses.length > 12) byMid.kind = 'inn';
  // (the mill: on dry ground with water a dozen metres off, the nearest such place to the village's middle)
  mill: for (let r = 40; r <= 320; r += 20)
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * 2 * Math.PI;
      const at = (m: number): [number, number] => [cx + (Math.cos(a) * m) / s.mx, cy + (Math.sin(a) * m) / s.my];
      if (env.wetAt(...at(r)) || !env.wetAt(...at(r + 14))) continue;
      const b: Building = { id: env.newId(), x: at(r)[0], y: at(r)[1], ...kindOf('mill')!.shape, rot: a + Math.PI / 2, kind: 'mill' };
      if (!free(b)) continue;
      made.push(b);
      break mill;
    }

  // ---- the green: open ground by the church, the village's own
  const church = made.find((b) => b.kind === 'church');
  if (church) {
    const n = nearestOnRoad(main, s, church.x, church.y);
    if (n) {
      // (across the street from the church)
      const ox = ((n.x - church.x) * s.mx) / (n.d || 1);
      const oy = ((n.y - church.y) * s.my) / (n.d || 1);
      const off = main.halfM + 2 + 14;
      const green: Plot = { id: env.newId(), x: n.x + (ox * off) / s.mx, y: n.y + (oy * off) / s.my, w: 44, d: 28, rot: Math.atan2(n.ty, n.tx), use: 'green' };
      const plan = planOf(green);
      if (env.inPlace(green.x, green.y) && !inWater(plan, s, env.wetAt) && !plots.some((o) => overlaps(plan, planOf(o), s, 0))) {
        // (the houses that stood there give way to it)
        for (let i = made.length - 1; i >= 0; i--) if (!made[i].kind && overlaps(plan, made[i], s, 0)) made.splice(i, 1);
        for (let i = plots.length - 1; i >= 0; i--) if (!made.some((b) => b.id === plots[i].house)) plots.splice(i, 1);
        if (!made.some((b) => overlaps(plan, b, s, 0))) plots.push(green);
      }
    }
  }

  // ---- the common fields: furlongs of long strips about the village, each furlong's strips side by side, furlong by furlong turned the other way
  let reachM = 0;
  for (const b of made) reachM = Math.max(reachM, Math.hypot((b.x - cx) * s.mx, (b.y - cy) * s.my));
  // (a village's fields reach well past its houses: some 400 to 700 m from its middle)
  const fieldsR = Math.min(700, Math.max(420, reachM * 2.2));
  const turn = Math.atan2(pointAlong(main, s, mid)?.ty ?? 0, pointAlong(main, s, mid)?.tx ?? 1);
  const FURLONG = 200;
  const STRIP = 20;
  const cells = Math.ceil(fieldsR / FURLONG) + 1;
  for (let j = -cells; j <= cells; j++)
    for (let i = -cells; i <= cells; i++) {
      // (the furlong's middle, on a lattice laid along the main street)
      const fu = i * (FURLONG + 6);
      const fv = j * (FURLONG + 6);
      if (Math.hypot(fu, fv) > fieldsR + FURLONG / 2) continue;
      const fx = cx + (fu * Math.cos(turn) - fv * Math.sin(turn)) / s.mx;
      const fy = cy + (fu * Math.sin(turn) + fv * Math.cos(turn)) / s.my;
      const rot = turn + ((i + j) & 1 ? Math.PI / 2 : 0);
      const crop = Math.floor(rnd() * 3);
      const count = FURLONG / STRIP;
      for (let k = 0; k < count; k++) {
        const v = (k + 0.5) * STRIP - FURLONG / 2;
        const strip: Plot = { id: env.newId(), x: fx - (v * Math.sin(rot)) / s.mx, y: fy + (v * Math.cos(rot)) / s.my, w: FURLONG, d: STRIP - 1.5, rot, use: 'strip', crop };
        const plan = planOf(strip);
        if (Math.hypot((strip.x - cx) * s.mx, (strip.y - cy) * s.my) > fieldsR) continue;
        if (![[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([a, b]) => env.inPlace(strip.x + ((a * FURLONG) / 2 / s.mx) * Math.cos(rot), strip.y + ((b * FURLONG) / 2 / s.my) * Math.sin(rot)))) continue;
        if (inWater(plan, s, env.wetAt) || onRoad(plan, roads, s) || groundUnder(plan, s, env.groundAt).drop > 30) continue;
        if (made.some((o) => overlaps(plan, o, s, 6)) || plots.some((o) => o.use !== 'strip' && overlaps(plan, planOf(o), s, 2))) continue;
        plots.push(strip);
      }
    }

  // ---- the fields: a round about the houses, half as far again as the farthest of them
  let reach = 0;
  for (const b of made) reach = Math.max(reach, Math.hypot((b.x - cx) * s.mx, (b.y - cy) * s.my));
  return { streets, buildings: made, plots, fields: { x: cx, y: cy, rM: fieldsR + 20 } };
}
