import { COVER_TONES, kindOf, type Building, type BuildingShape, type RoofCover, type Scale } from './buildings';
import { inWater, nearestOnRoad, onRoad, overlaps, pointAlong, refusal, roadLength, rowAlong, runOf, settleBeside, type RoadLine } from './buildingRules';
import { sampleSpline } from './curves';
import { cropChances, economyOf, fieldsReach, MIXED, pick, plotChances, tilledShare, type Economy } from './economy';
import { planOf, type Plot, type PlotUse } from './plots';
import type { Surroundings } from './site';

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
  /** What lies about the village's site (see model/site.ts): what it lives by follows from it. Not given: a village of mixed farming. */
  about?: Surroundings;
  /** Which biome a point of the world is of, by its id: a hunter's lodge stands in the forest, a paddock on grass. Not given: anywhere will do. */
  biomeAt?(x: number, y: number): string | undefined;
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
  /** Every house's own plot behind it, and the village's own beside its common fields: the green, paddocks, jetties (see model/plots.ts). */
  plots: Plot[];
  /** What the village lives by (see model/economy.ts). */
  economy: Economy;
  /** The round of fields about the village: its middle (the world's cells), its radius, metres, and which way its main street runs by its middle (the furlongs are laid along it). */
  fields: { x: number; y: number; rM: number; turn: number };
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
/** How deep a house's own plot is by its use, metres: the deepest there is room for (a pen's: see where it is asked). */
const PLOT_DEPTHS: Partial<Record<PlotUse, number[]>> = { garden: [75, 55, 38, 24], orchard: [75, 55, 38, 24], woodyard: [24, 16], apiary: [20, 14], racks: [16, 12] };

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
  const eco = env.about ? economyOf(env.about) : MIXED;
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
  const cover = pick(VILLAGE_COVERS, rnd());
  const tones = [0, 1, 2].map(() => Math.floor(rnd() * COVER_TONES));
  for (const b of made) {
    if (b.kind) continue;
    const r = rnd();
    b.cover = cover;
    b.tone = tones[r < 0.6 ? 0 : r < 0.85 ? 1 : 2];
    // (the longer houses: long houses, barns where the village ploughs, byres where it keeps herds)
    if (b.w > 11.5 && rnd() < 0.5) b.kind = pick([['longhouse', 0.5], ['barn', 0.2 + 0.6 * eco.arable], ['byre', 0.9 * eco.herds]], rnd());
  }

  // ---- every house's own plot: behind it, at right angles to its street, as deep as there is room for, fenced
  const plots: Plot[] = [];
  const chances = plotChances(eco);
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
    // (what the plot is used for: by what the village lives by)
    const use: PlotUse = pick(chances, rnd());
    for (const depth of PLOT_DEPTHS[use] ?? (eco.herds > 0.5 ? [40, 30, 20] : [26, 18])) {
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

  // ---- what the village lives by, beside its houses: built about it where each belongs
  let reachOut = 0;
  for (const b of made) reachOut = Math.max(reachOut, Math.hypot((b.x - cx) * s.mx, (b.y - cy) * s.my));
  const clearOf = (b: Building, gap = 3) => free(b) && !plots.some((o) => overlaps(b, planOf(o), s, gap));
  /** A place for a building about the village: between two distances of its middle, where `where` says, the nearest ring first and round each ring from a turn of its own. */
  const about = (shape: BuildingShape, r0: number, r1: number, where: (x: number, y: number) => boolean, face?: (a: number) => number): Building | null => {
    const turn = rnd() * 2 * Math.PI;
    for (let r = r0; r <= r1; r += 18)
      for (let k = 0; k < 20; k++) {
        const a = turn + (k / 20) * 2 * Math.PI;
        const x = cx + (Math.cos(a) * r) / s.mx;
        const y = cy + (Math.sin(a) * r) / s.my;
        if (!where(x, y)) continue;
        const b: Building = { id: env.newId(), x, y, ...shape, rot: face ? face(a) : rnd() * Math.PI };
        if (clearOf(b)) return b;
      }
    return null;
  };
  const inBiome = (...ids: string[]) => (x: number, y: number) => !env.biomeAt || ids.includes(env.biomeAt(x, y) ?? '');
  const kind = (id: string): BuildingShape => ({ ...kindOf(id)!.shape, kind: id, cover, tone: tones[0] });
  if (eco.forest >= 0.3) {
    // (hunters' lodges at the forest's edge, each with its smokehouse; charcoal burnt out in the wood)
    for (let i = 0; i < 1 + Math.round(2 * eco.forest); i++) {
      const lodge = about(kind('lodge'), reachOut + 25, reachOut + 150, inBiome('forest'));
      if (!lodge) break;
      made.push(lodge);
      const smoke: Building = { id: env.newId(), ...kind('smokehouse'), x: lodge.x + (11 * Math.cos(lodge.rot)) / s.mx, y: lodge.y + (11 * Math.sin(lodge.rot)) / s.my, rot: lodge.rot };
      if (i === 0 && clearOf(smoke)) made.push(smoke);
    }
    for (let i = 0; i < Math.round(2 * eco.forest); i++) {
      const kiln = about({ ...kind('kiln'), cover: 'turf' }, reachOut + 110, reachOut + 330, inBiome('forest'));
      if (kiln) made.push(kiln);
    }
  }
  if (eco.herds >= 0.45) {
    // (paddocks for the herds on the open ground by the village, a byre beside each)
    for (let i = 0; i < 1 + Math.round(2 * eco.herds); i++) {
      const lot = about({ w: 46, d: 32, rot: 0, storeys: 1, roof: 'flat', cover: 'turf' }, reachOut + 30, reachOut + 140, inBiome('steppe', 'grass', 'farm'));
      if (!lot) break;
      plots.push({ id: lot.id, x: lot.x, y: lot.y, w: lot.w, d: lot.d, rot: lot.rot, use: 'paddock' });
      const byre: Building = { id: env.newId(), ...kind('byre'), x: lot.x - (21 * Math.sin(lot.rot)) / s.mx, y: lot.y + (21 * Math.cos(lot.rot)) / s.my, rot: lot.rot };
      if (clearOf(byre, 1)) made.push(byre);
    }
  }
  if (eco.arable >= 0.6) {
    const granary = about(kind('granary'), 25, 90, () => true);
    if (granary) made.push(granary);
  }
  if (eco.arable >= 0.5 && !made.some((b) => b.kind === 'mill')) {
    // (no water to turn a wheel: a windmill, on the highest ground by the village)
    let best: Building | null = null;
    for (let i = 0; i < 6; i++) {
      const b = about(kind('windmill'), reachOut + 30, reachOut + 240, () => true);
      if (b && (!best || env.groundAt(b.x, b.y) > env.groundAt(best.x, best.y))) best = b;
    }
    if (best) made.push(best);
  }
  if (eco.fishing > 0) {
    // (by the water: boathouses end on to the shore, a jetty out from each, the nets on racks beside)
    let placed = 0;
    shore: for (let r = 30; r <= 720 && placed < 1 + Math.round(3 * eco.fishing); r += 12)
      for (let k = 0; k < 36; k++) {
        const a = (k / 36) * 2 * Math.PI;
        const at = (m: number): [number, number] => [cx + (Math.cos(a) * m) / s.mx, cy + (Math.sin(a) * m) / s.my];
        if (env.wetAt(...at(r)) || !env.wetAt(...at(r + 9)) || !env.wetAt(...at(r + 24))) continue;
        const boat: Building = { id: env.newId(), ...kind('boathouse'), x: at(r - 2)[0], y: at(r - 2)[1], rot: a };
        if (!clearOf(boat) || made.some((o) => o.kind === 'boathouse' && Math.hypot((o.x - boat.x) * s.mx, (o.y - boat.y) * s.my) < 28)) continue;
        made.push(boat);
        // (the water begins somewhere within those nine metres: the jetty starts on the land and runs out)
        plots.push({ id: env.newId(), x: at(r + 13)[0], y: at(r + 13)[1], w: 20, d: 2.6, rot: a, use: 'jetty' });
        const racks: Plot = { id: env.newId(), x: at(r - 2)[0] - (10 * Math.sin(a)) / s.mx, y: at(r - 2)[1] + (10 * Math.cos(a)) / s.my, w: 12, d: 9, rot: a, use: 'racks' };
        if (!inWater(planOf(racks), s, env.wetAt) && !made.some((o) => overlaps(planOf(racks), o, s, 1)) && !plots.some((o) => overlaps(planOf(racks), planOf(o), s, 1))) plots.push(racks);
        if (++placed >= 1 + Math.round(3 * eco.fishing)) break shore;
      }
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

  // ---- the fields: a round about the houses, well past the farthest of them (some 400 to 700 m from the middle)
  // (its houses: what stands out in the forest or by the water is not counted)
  const reachM = reachOut;
  const at = pointAlong(main, s, mid);
  return { streets, buildings: made, plots, economy: eco, fields: { x: cx, y: cy, rM: Math.min(700, Math.max(420, reachM * 2.2)) * fieldsReach(eco) + 20, turn: Math.atan2(at?.ty ?? 0, at?.tx ?? 1) } };
}

/** A furlong's side and a strip's breadth, metres; a strip is cut where it meets what it may not lie on, and a piece shorter than this is left out. */
const FURLONG_M = 200;
const STRIP_M = 20;
const STRIP_LEAST_M = 40;
/** The fields' ground is asked about on lattices of this many metres: where it is joined to the village by dry land, and what stands on it. */
const REACH_STEP_M = 8;
const TAKEN_STEP_M = 2;
/** A strip keeps this far from a road's edge, a house and a house's own plot, metres; and off ground steeper than this along it. */
const STRIP_OFF_ROAD_M = 2.5;
const STRIP_OFF_HOUSE_M = 6;
const STRIP_OFF_PLOT_M = 2;
const STRIP_STEEP = 0.2;
/** How many kinds of crop a strip may bear (see Plot.crop). */
export const CROPS = 6;

/**
 * How far the fields reach from the village's middle the way of an angle, metres: the round's
 * edge wanders, the fields reaching farther here and less far there (which way, by where the
 * village is).
 */
export function fieldsReachM(f: VillagePlan['fields'], angle: number): number {
  const turn = f.x * 7.3 + f.y * 3.1;
  return f.rM * (0.84 + 0.1 * Math.sin(2 * angle + turn) + 0.06 * Math.sin(5 * angle + 2.3 * turn));
}

export interface VillageFields {
  /** The strips of the common fields. */
  strips: Plot[];
  /** Whether a point of the round is the village's ground: dry, and joined to its middle by dry land or by a road. */
  reach(x: number, y: number): boolean;
}

/**
 * The common fields of a planned village: furlongs of long strips about it, each furlong's
 * strips side by side and bearing one crop, furlong by furlong turned the other way. Planned
 * after the village's roads to its neighbours are known (`roads`: every road there will be),
 * for a field gives way to a road. A strip lies only on the village's own ground: dry land
 * joined to its middle without crossing water (a road over the water joins the banks). Where a
 * strip meets a road, water, a house, a house's plot, steep ground or the place's edge it is
 * cut, and goes on beyond if there is room.
 */
export function planFields(env: VillageEnv, plan: VillagePlan, roads: RoadLine[]): VillageFields {
  const s = env.scale;
  const rnd = runOf(env.seed + '-fields');
  const { x: cx, y: cy, rM, turn } = plan.fields;
  const mOf = (x: number, y: number): [number, number] => [(x - cx) * s.mx, (y - cy) * s.my];
  const wOf = (u: number, v: number): [number, number] => [cx + u / s.mx, cy + v / s.my];

  // ---- what stands on the round, on a fine lattice: roads with their verges, houses with their yards, the houses' plots
  const tn = Math.ceil((2 * rM) / TAKEN_STEP_M) + 2;
  const th = (tn * TAKEN_STEP_M) / 2;
  const taken = new Uint8Array(tn * tn);
  const stamp = (of: Uint8Array, u: number, v: number, r: number) => {
    const i0 = Math.max(0, Math.floor((u - r + th) / TAKEN_STEP_M));
    const i1 = Math.min(tn - 1, Math.ceil((u + r + th) / TAKEN_STEP_M));
    const j0 = Math.max(0, Math.floor((v - r + th) / TAKEN_STEP_M));
    const j1 = Math.min(tn - 1, Math.ceil((v + r + th) / TAKEN_STEP_M));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (Math.hypot(i * TAKEN_STEP_M - th - u, j * TAKEN_STEP_M - th - v) <= r) of[j * tn + i] = 1;
  };
  // (and where a road runs, broadly: a road over water joins its banks)
  const way = new Uint8Array(tn * tn);
  for (const r of roads)
    for (let k = 1; k < r.pts.length; k++) {
      const [au, av] = mOf(...r.pts[k - 1]);
      const [bu, bv] = mOf(...r.pts[k]);
      // (a piece that passes the round by on one side)
      const out = th + 20;
      if ((au > out && bu > out) || (au < -out && bu < -out) || (av > out && bv > out) || (av < -out && bv < -out)) continue;
      const len = Math.hypot(bu - au, bv - av);
      for (let d = 0; d <= len; d += 1) {
        const f = len ? d / len : 0;
        const u = au + (bu - au) * f;
        const v = av + (bv - av) * f;
        stamp(taken, u, v, r.halfM + STRIP_OFF_ROAD_M);
        stamp(way, u, v, REACH_STEP_M);
      }
    }
  const cover = (b: Building, pad: number) => {
    const hw = b.w / 2 + pad;
    const hd = b.d / 2 + pad;
    const [bu, bv] = mOf(b.x, b.y);
    const r = Math.hypot(hw, hd);
    if (Math.abs(bu) > th + r || Math.abs(bv) > th + r) return;
    const cs = Math.cos(b.rot);
    const sn = Math.sin(b.rot);
    for (let j = Math.max(0, Math.floor((bv - r + th) / TAKEN_STEP_M)); j <= Math.min(tn - 1, Math.ceil((bv + r + th) / TAKEN_STEP_M)); j++)
      for (let i = Math.max(0, Math.floor((bu - r + th) / TAKEN_STEP_M)); i <= Math.min(tn - 1, Math.ceil((bu + r + th) / TAKEN_STEP_M)); i++) {
        const du = i * TAKEN_STEP_M - th - bu;
        const dv = j * TAKEN_STEP_M - th - bv;
        if (Math.abs(du * cs + dv * sn) <= hw && Math.abs(-du * sn + dv * cs) <= hd) taken[j * tn + i] = 1;
      }
  };
  for (const b of [...env.buildings, ...plan.buildings]) cover(b, STRIP_OFF_HOUSE_M);
  for (const p of plan.plots) cover(planOf(p), STRIP_OFF_PLOT_M);
  const at = (of: Uint8Array, u: number, v: number): number => {
    const i = Math.round((u + th) / TAKEN_STEP_M);
    const j = Math.round((v + th) / TAKEN_STEP_M);
    return i >= 0 && j >= 0 && i < tn && j < tn ? of[j * tn + i] : 0;
  };

  // ---- the village's own ground: dry land of the round joined to the middle, step by step, never over water but by a road
  const rn = Math.ceil((2 * rM) / REACH_STEP_M) + 2;
  const rh = (rn * REACH_STEP_M) / 2;
  const own = new Uint8Array(rn * rn);
  const open = (i: number, j: number): boolean => {
    const u = i * REACH_STEP_M - rh;
    const v = j * REACH_STEP_M - rh;
    if (Math.hypot(u, v) > rM) return false;
    const [x, y] = wOf(u, v);
    return env.inPlace(x, y) && (!env.wetAt(x, y) || at(way, u, v) > 0);
  };
  const mid = Math.floor(rn / 2);
  const queue: number[] = [];
  // (from the middle, or the nearest open ground to it)
  seed: for (let r = 0; r < 6; r++)
    for (let j = mid - r; j <= mid + r; j++)
      for (let i = mid - r; i <= mid + r; i++)
        if (open(i, j)) {
          own[j * rn + i] = 1;
          queue.push(j * rn + i);
          break seed;
        }
  while (queue.length) {
    const k = queue.pop()!;
    const i = k % rn;
    const j = (k - i) / rn;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ni = i + di;
      const nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= rn || nj >= rn || own[nj * rn + ni] || !open(ni, nj)) continue;
      own[nj * rn + ni] = 1;
      queue.push(nj * rn + ni);
    }
  }
  const reachM = (u: number, v: number): boolean => {
    const i = Math.round((u + rh) / REACH_STEP_M);
    const j = Math.round((v + rh) / REACH_STEP_M);
    return i >= 0 && j >= 0 && i < rn && j < rn && own[j * rn + i] > 0;
  };
  const reach = (x: number, y: number) => reachM(...mOf(x, y)) && !env.wetAt(x, y);

  // ---- the furlongs, on a lattice laid along the main street; each strip walked along and cut where it may not lie
  const strips: Plot[] = [];
  const share = tilledShare(plan.economy);
  const crops = cropChances(plan.economy);
  const STEP = 2;
  const half = (STRIP_M - 1.5) / 2;
  const cells = Math.ceil(rM / FURLONG_M) + 1;
  for (let j = -cells; j <= cells; j++)
    for (let i = -cells; i <= cells; i++) {
      const fu = i * (FURLONG_M + 6);
      const fv = j * (FURLONG_M + 6);
      if (Math.hypot(fu, fv) > rM + FURLONG_M / 2) continue;
      const mu = fu * Math.cos(turn) - fv * Math.sin(turn);
      const mv = fu * Math.sin(turn) + fv * Math.cos(turn);
      const rot = turn + ((i + j) & 1 ? Math.PI / 2 : 0);
      const cs = Math.cos(rot);
      const sn = Math.sin(rot);
      // (a furlong left as it grew, where the village does not live by its fields; else what it bears this year)
      const tilled = rnd() < share;
      const crop = pick(crops.map((v, c): [number, number] => [c, v]), rnd());
      if (!tilled) continue;
      for (let k = 0; k < FURLONG_M / STRIP_M; k++) {
        const across = (k + 0.5) * STRIP_M - FURLONG_M / 2;
        // (the strip's middle line: from its one end to the other)
        const lineAt = (along: number, side: number): [number, number] => [mu + along * cs - (across + side) * sn, mv + along * sn + (across + side) * cs];
        const free = (along: number): boolean => {
          for (const side of [-half, -half / 2, 0, half / 2, half]) {
            const [u, v] = lineAt(along, side);
            if (Math.hypot(u, v) > fieldsReachM(plan.fields, Math.atan2(v, u)) - 12 || at(taken, u, v) || !reachM(u, v)) return false;
            // (the water and the place's edge: asked at the strip's sides and its middle)
            if (side !== -half && side !== 0 && side !== half) continue;
            const [x, y] = wOf(u, v);
            if (!env.inPlace(x, y) || env.wetAt(x, y)) return false;
          }
          return true;
        };
        let from: number | null = null;
        let ground = 0;
        let groundAlong = -Infinity;
        for (let along = -FURLONG_M / 2; along <= FURLONG_M / 2 + STEP; along += STEP) {
          let ok = along <= FURLONG_M / 2 && free(along);
          // (the lie of the ground: every other step)
          if (ok && Math.round(along / STEP) % 2 === 0) {
            const h = env.groundAt(...wOf(...lineAt(along, 0)));
            if (from !== null && along - groundAlong <= 2 * STEP && Math.abs(h - ground) / (2 * STEP) > STRIP_STEEP) ok = false;
            ground = h;
            groundAlong = along;
          }
          if (ok && from === null) from = along;
          else if (!ok && from !== null) {
            const to = along - STEP;
            if (to - from >= STRIP_LEAST_M) {
              const [u, v] = lineAt((from + to) / 2, 0);
              const [x, y] = wOf(u, v);
              strips.push({ id: env.newId(), x, y, w: to - from, d: STRIP_M - 1.5, rot, use: 'strip', crop });
            }
            from = null;
          }
        }
      }
    }
  return { strips, reach };
}
