import { COVER_TONES, kindOf, type Building, type BuildingShape, type RoofCover } from './buildings';
import { flooded, inWater, Near, nearestOnRoad, onRoad, overlaps, pointAlong, refusal, rowAlong, runOf, settleBeside, type RoadLine } from './buildingRules';
import { layFurlongs } from './furlongs';
import { cropChances, economyOf, fieldsReach, MIXED, pick, plotChances, tilledShare, type Economy } from './economy';
import { planOf, type Plot, type PlotUse } from './plots';
import { behind, trades, varyHouses } from './settlementParts';
import { hallOf, headOf, isTemple } from './styles';
import { inOutlines } from './territory';
import type { TownHistory } from './townHistory';
import { breadth, layStreets, lineOf, type PlannedStreet, type TownForm, type VillageEnv, type VillageForm } from './villageStreets';

export { lineOf, type PlannedStreet, type TownForm, type VillageEnv, type VillageForm } from './villageStreets';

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

export interface VillagePlan {
  streets: PlannedStreet[];
  buildings: Building[];
  /** Every house's own plot behind it, and the village's own beside its common fields: the green, paddocks, jetties (see model/plots.ts). */
  plots: Plot[];
  /** What the village lives by (see model/economy.ts), and how it lies (see villageStreets.ts). */
  economy: Economy;
  form: VillageForm | TownForm;
  /** The round of fields about the village: its middle (the world's cells), its radius, metres, and which way its main street runs by its middle (the furlongs are laid along it); `innerM`: no field lies nearer the middle than this (a town's fields begin where its houses end, though there is open ground among them); `keepOut`: outlines, in the world's cells, no field lies within (the ground a town has walled past that round: a new town before a gate). */
  fields: { x: number; y: number; rM: number; turn: number; innerM?: number; keepOut?: [number, number][][] };
  /** Where its roads to its neighbours begin (the world's cells): outside its gates. Not given: at the ends of its main streets. */
  gates?: [number, number][];
  /** Where farmsteads stand among its fields (the world's cells): a town's, see planSettlement.ts. */
  steads?: [number, number][];
  /** Where hamlets of its own stand at the edge of its fields (the world's cells): a town's, see planSettlement.ts. */
  hamlets?: [number, number][];
  /** How a town grew to its size (see townHistory.ts). */
  history?: TownHistory;
}

/** A village house, and the larger house by the middle of the street. */
export const VILLAGE_HOUSE: BuildingShape = { w: 9, d: 6, rot: 0, storeys: 1, roof: 'gable', cover: 'thatch' };
/** What a village roofs its houses with, and how likely each is: one roofing to a village, in a few of its tones, so the roofs are alike and not the same. */
const VILLAGE_COVERS: [RoofCover, number][] = [['thatch', 0.55], ['shingle', 0.25], ['turf', 0.1], ['tile', 0.1]];
/** How deep a house's own plot is by its use, metres: the deepest there is room for (a pen's: see where it is asked). */
const PLOT_DEPTHS: Partial<Record<PlotUse, number[]>> = { garden: [75, 55, 38, 24], orchard: [75, 55, 38, 24], woodyard: [24, 16], apiary: [20, 14], racks: [16, 12] };

/** A village planned about a point (see the file's head). Null: there is no room for one there (water, the place's edge or steep ground all round). */
export function planVillage(env: VillageEnv): VillagePlan | null {
  const rnd = runOf(env.seed);
  const s = env.scale;
  const [cx, cy] = env.centre;
  if (env.wetAt(cx, cy) || !env.inPlace(cx, cy)) return null;
  const eco = env.about ? economyOf(env.about) : MIXED;
  // ---- its streets, by its form (see villageStreets.ts)
  const laid = layStreets(env, eco, rnd);
  if (!laid) return null;
  const { streets, main, from, to, form } = laid;

  // ---- buildings: the larger house by the middle of the main street, then rows along every street
  const lines = streets.map((st) => lineOf(st, s));
  // (the roads and the buildings of the map that are near: a village is not asked about what stands a day's walk off)
  const nearM = (x: number, y: number) => Math.hypot((x - cx) * s.mx, (y - cy) * s.my) < 1500;
  const roads = [...env.roads.filter((r) => r.pts.some((p) => nearM(...p))), ...lines];
  const made: Building[] = [];
  const near = new Near(s);
  for (const b of env.buildings) if (nearM(b.x, b.y)) near.add(b);
  // (nothing is built on a green village's green but its church)
  const green = laid.green ? planOf(laid.green) : null;
  const free = (b: Building, row: Building[] = []) => env.inPlace(b.x, b.y) && !(green && overlaps(b, green, s, 1)) && !refusal(b, s, [...near.about(b, made), ...row], roads, env.groundAt, env.wetAt) && !flooded(b, s, env.floodAt);
  const mid = (from + to) / 2;
  const hallAt = pointAlong(main, s, mid);
  // (the village's house of prayer: its faith's, and lying as the faith asks where it has room to, whatever way the street runs)
  const hall0 = hallOf(env.style);
  const head = headOf(env.style);
  const hallowed = (b: Building): Building => {
    const turned = { ...b, rot: head ?? b.rot };
    return head !== null && free(turned) ? turned : b;
  };
  if (laid.green) {
    // (the church on the green, in its middle, along it)
    const church: Building = { id: env.newId(), ...hall0, x: laid.green.x, y: laid.green.y, rot: laid.green.rot };
    if (env.inPlace(church.x, church.y) && !refusal(church, s, near.about(church, made), roads, env.groundAt, env.wetAt) && !flooded(church, s, env.floodAt)) made.push(hallowed(church));
  }
  if (hallAt && !made.length) {
    const hall = settleBeside({ id: env.newId(), x: 0, y: 0, ...hall0 }, main, rnd() < 0.5 ? 1 : -1, mid, s, (b) => free(b), 60);
    if (hall) made.push(hallowed(hall));
  }
  made.push(...rowAlong(main, VILLAGE_HOUSE, s, rnd, env.newId, free, from, to, 600, laid.loose));
  for (const line of lines) if (line.id !== main.id) made.push(...rowAlong(line, VILLAGE_HOUSE, s, rnd, env.newId, free, main.halfM + 4, undefined, 600, laid.loose));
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
  const fisher = eco.fishing >= 1 && form === 'waterside';
  for (const b of made) {
    if (isTemple(b.kind)) continue;
    const at = behind(b, roads, s);
    if (!at) continue;
    const { ox, oy, len, rot, front, back } = at;
    // (what the plot is used for: by what the village lives by; in a forest row every farm has its own
    // long strip of ploughland behind it, as broad as the farm and running back to the wood)
    const hufe = form === 'row' && at.line.id === main.id;
    const use: PlotUse = hufe ? 'strip' : pick(chances, rnd());
    const crop = hufe ? pick(cropChances(eco).map((v, c): [number, number] => [c, v]), rnd()) : undefined;
    const breadth = hufe ? front + laid.loose * 0.6 : front;
    for (const depth of hufe ? [260, 200, 150, 100, 60] : (PLOT_DEPTHS[use] ?? (eco.herds > 0.5 ? [40, 30, 20] : [26, 18]))) {
      const off = back + 1 + depth / 2;
      const plot: Plot = { id: env.newId(), x: b.x + ((ox / len) * off) / s.mx, y: b.y + ((oy / len) * off) / s.my, w: breadth, d: depth, rot, use, house: b.id, ...(crop === undefined ? {} : { crop }) };
      const plan = planOf(plot);
      if (!env.inPlace(plot.x, plot.y) || inWater(plan, s, env.wetAt) || onRoad(plan, roads, s)) continue;
      // (a fishing village's shore is the boats' ground: no garden comes down to the water)
      if (fisher && inWater({ ...plan, w: plan.w + 2 * SHORE_FREE_M, d: plan.d + 2 * SHORE_FREE_M }, s, env.wetAt)) continue;
      if (near.about(plot, made, Math.hypot(plot.w, plot.d) / 2 + 30).some((o) => o.id !== b.id && overlaps(plan, o, s, 0)) || plots.some((o) => overlaps(plan, planOf(o), s, 0))) continue;
      plots.push(plot);
      break;
    }
  }

  // ---- what a village has beside houses: a smithy at the street's end, an inn by its middle, a mill by the water
  const houses = made.filter((b) => !b.kind);
  // (how far along the street each house stands: told once a house, for the houses are sorted by it)
  const alongs = new Map(houses.map((b) => [b, nearestOnRoad(main!, s, b.x, b.y)?.along ?? 0]));
  const alongMain = (b: Building) => alongs.get(b)!;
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
      // (a wheel is turned by running water: a river, not a lake's or the sea's shore)
      if (breadth(env, cx, cy, a, r + 14, 240) > MILL_WATER_MOST_M) continue;
      const b: Building = { id: env.newId(), x: at(r)[0], y: at(r)[1], ...kindOf('mill')!.shape, rot: a + Math.PI / 2, kind: 'mill' };
      if (!free(b)) continue;
      made.push(b);
      break mill;
    }

  // ---- what the village lives by, beside its houses: built about it where each belongs (see settlementParts.ts)
  let reachOut = 0;
  for (const b of made) reachOut = Math.max(reachOut, Math.hypot((b.x - cx) * s.mx, (b.y - cy) * s.my));
  trades({ env, eco, rnd, made, plots, free, cover, tone: tones[0], reach: reachOut, village: true });

  // ---- the green: open ground by the church, the village's own
  const church = made.find((b) => isTemple(b.kind));
  if (laid.green) plots.push(laid.green);
  else if (church) {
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

  // ---- the fields: a round about the houses, well past the farthest of them (some 600 to 900 m from the middle, less where the village ploughs little)
  // ---- its houses are not one house many times: of several plans, by their size and by chance
  varyHouses(made, rnd);
  // (its houses: what stands out in the forest or by the water is not counted)
  const reachM = reachOut;
  const at = pointAlong(main, s, mid);
  return { streets, buildings: made, plots, economy: eco, form, fields: { x: cx, y: cy, rM: Math.min(FIELDS_MOST_M, Math.max(FIELDS_LEAST_M, reachM * 3.2)) * fieldsReach(eco) + 20, turn: Math.atan2(at?.ty ?? 0, at?.tx ?? 1) } };
}

/**
 * How far a ploughing village's fields reach from its middle, metres: the least and the most. A
 * real village's reach a kilometre and more (some ten hectares of ploughland to a household);
 * here they are held to what a place of a couple of kilometres has room for.
 */
/** A fishing village keeps this much of its shore free of gardens, metres: where the boats are drawn up and the nets dried. */
const SHORE_FREE_M = 18;
/** A water mill stands by water no broader than this, metres: a river; a lake's or the sea's shore turns no wheel. */
const MILL_WATER_MOST_M = 120;
const FIELDS_LEAST_M = 620;
const FIELDS_MOST_M = 900;
/** A strip is cut where it meets what it may not lie on, and a piece shorter than this is left out, metres; between two strips lies a balk this broad. */
const STRIP_LEAST_M = 40;
const STRIP_BALK_M = 1.5;
/** The fields' ground is asked about on lattices of this many metres: where it is joined to the village by dry land, and what stands on it. */
const REACH_STEP_M = 8;
const TAKEN_STEP_M = 2;
/** A strip keeps this far from a road's edge, a house and a house's own plot, metres; and off ground steeper than this along it. */
export const STRIP_OFF_ROAD_M = 2.5;
const STRIP_OFF_HOUSE_M = 6;
const STRIP_OFF_PLOT_M = 2;
const STRIP_STEEP = 0.2;
/** A town tills at least this share of its round of fields, and its round reaches at least this share as far as a ploughing village's would (see economy.ts tilledShare, fieldsReach): a town in a forest cleared its ground all the same. */
export const TOWN_TILLED = 0.8;
/** The furlongs whose middles lie within this of a farmstead among a town's fields are tilled, metres: it works them. */
const STEAD_FIELDS_M = 260;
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
 * strips side by side and bearing one crop, the furlongs of differing length and breadth and
 * their strips of differing breadth (see layFurlongs: how the ploughland is parted). Planned
 * after the village's roads to its neighbours are known (`roads`: every road there will be),
 * for a field gives way to a road. A strip lies only on the village's own ground: dry land
 * joined to its middle without crossing water (a road over the water joins the banks). Where a
 * strip meets a road, water, a house, a house's plot, steep ground or the place's edge it is
 * cut, and goes on beyond if there is room.
 *
 * Where the fields' ground was drawn by hand (see model/territory.ts) the furlongs fill the
 * drawn outlines and lie nowhere else: all of them ploughed, as far from the houses as they were
 * drawn and beyond water if so drawn, for whoever drew them knew where the fields are.
 */
export function planFields(env: VillageEnv, plan: VillagePlan, roads: RoadLine[]): VillageFields {
  const s = env.scale;
  const rnd = runOf(env.seed + '-fields');
  const { x: cx, y: cy, rM, turn } = plan.fields;
  /** Where a field may lie; and whether the fields' ground was drawn. */
  const mayBe = env.drawn?.fieldsAt ?? env.inPlace;
  const filled = !!env.drawn?.fields.length;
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
    for (let j = j0; j <= j1; j++) {
      const dy = j * TAKEN_STEP_M - th - v;
      for (let i = i0; i <= i1; i++) {
        if (of[j * tn + i]) continue;
        const dx = i * TAKEN_STEP_M - th - u;
        const delta = dx * dx + dy * dy - r * r;
        // Keep the original inclusive test on a circle's boundary.
        if (Math.abs(delta) < 1e-9 ? Math.hypot(dx, dy) <= r : delta < 0) of[j * tn + i] = 1;
      }
    }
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
  // (and what others till already: a neighbour's field is not ploughed twice)
  for (const p of env.fields ?? []) cover(planOf(p), STRIP_OFF_PLOT_M);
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
    return mayBe(x, y) && (!env.wetAt(x, y) || at(way, u, v) > 0);
  };
  const mid = Math.floor(rn / 2);
  const queue: number[] = [];
  // (from the middle, or the nearest open ground to it; drawn fields are not asked whether they are joined to it)
  seed: for (let r = 0; r < 6 && !filled; r++)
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
    if (filled) return Math.hypot(u, v) <= rM;
    const i = Math.round((u + rh) / REACH_STEP_M);
    const j = Math.round((v + rh) / REACH_STEP_M);
    return i >= 0 && j >= 0 && i < rn && j < rn && own[j * rn + i] > 0;
  };
  const reach = (x: number, y: number) => reachM(...mOf(x, y)) && !env.wetAt(x, y);

  // ---- the furlongs; each strip walked along and cut where it may not lie
  const strips: Plot[] = [];
  // (a settlement that keeps its fields out of its midst, a town, whose built ground was drawn: they lie outside the
  // outlines drawn for building and not outside a round, for the ground drawn may be of any shape)
  const built = !filled && plan.fields.innerM !== undefined && plan.fields.innerM < rM ? [...new Set((env.drawn?.parts ?? []).map((p) => p.outline))] : [];
  const inner = filled || built.length ? 0 : (plan.fields.innerM ?? 0);
  // (drawn fields: the rectangles that hold their outlines, in metres about the middle; a furlong that touches none is passed over)
  const held = (env.drawn?.fields ?? []).map((o) => {
    const at = o.map((p) => mOf(...p));
    return [Math.min(...at.map((p) => p[0])), Math.min(...at.map((p) => p[1])), Math.max(...at.map((p) => p[0])), Math.max(...at.map((p) => p[1]))];
  });
  // (a forest row's ploughland is its farms' own strips: it has little in common; a town, whose fields begin where its
  // houses end, cleared all its round but its edge, in a forest too: it was fed by them, and burned what grew there)
  const town = plan.fields.innerM !== undefined;
  const share = town ? Math.max(TOWN_TILLED, tilledShare(plan.economy)) : tilledShare(plan.economy) * (plan.form === 'row' ? 0.3 : 1);
  const crops = cropChances(plan.economy);
  const STEP = 2;
  // (ground drawn for the fields, and one farm's holding, is one great field; a village's is two or three, each laid its own way)
  const laid = layFurlongs(rM, turn, runOf(env.seed + '-furlongs'), filled);
  // (which furlongs are tilled: the nearest the middle first, for a village cleared its ground outward from itself and
  // left as it grew what lay farthest; so its woods stand about its fields and not among them, a little by chance at the edge)
  // (and first of all those about a farmstead among a town's fields: it stands there to work them)
  const steads = (plan.steads ?? []).map(([x, y]) => mOf(x, y));
  const worked = (f: { u: number; v: number }) => steads.some(([u, v]) => Math.hypot(f.u - u, f.v - v) < STEAD_FIELDS_M);
  const order = laid.furlongs.map((f, k) => ({ k, key: worked(f) ? -1 : Math.hypot(f.u, f.v) * (0.85 + 0.3 * rnd()), area: f.alongM * f.acrossM })).sort((a, b) => a.key - b.key);
  const tilledOnes = new Set<number>();
  const all = order.reduce((a, o) => a + o.area, 0);
  let ploughed = 0;
  for (const o of order) {
    if (ploughed >= share * all) break;
    tilledOnes.add(o.k);
    ploughed += o.area;
  }
  for (const [index, f] of laid.furlongs.entries()) {
    const { u: mu, v: mv, rot } = f;
    const stripM = f.acrossM / f.strips;
    const half = (stripM - STRIP_BALK_M) / 2;
    const end = f.alongM / 2;
    const span = Math.hypot(f.alongM, f.acrossM) / 2 + stripM;
    if (filled && !held.some(([u0, v0, u1, v1]) => mu + span >= u0 && mu - span <= u1 && mv + span >= v0 && mv - span <= v1)) continue;
    const cs = Math.cos(rot);
    const sn = Math.sin(rot);
    // (a furlong left as it grew, where the village does not live by its fields; else what it bears this year)
    const tilled = tilledOnes.has(index) || filled;
    const crop = pick(crops.map((v, c): [number, number] => [c, v]), rnd());
    if (!tilled) continue;
    for (let k = 0; k < f.strips; k++) {
      const across = (k + 0.5) * stripM - f.acrossM / 2;
      // (the strip's middle line: from its one end to the other)
      const lineAt = (along: number, side: number): [number, number] => [mu + along * cs - (across + side) * sn, mv + along * sn + (across + side) * cs];
      const free = (along: number): boolean => {
        for (const side of [-half, -half / 2, 0, half / 2, half]) {
          const [u, v] = lineAt(along, side);
          if (at(taken, u, v) || !reachM(u, v)) return false;
          const distance = Math.hypot(u, v);
          if (distance < inner || (!filled && distance > fieldsReachM(plan.fields, Math.atan2(v, u)) - 12)) return false;
          // (the water, the place's edge and the great field's: asked at the strip's sides and its middle)
          if (side !== -half && side !== 0 && side !== half) continue;
          if (laid.fieldAt(u, v) !== f.field) return false;
          const [x, y] = wOf(u, v);
          if (!mayBe(x, y) || env.wetAt(x, y) || (built.length && inOutlines(built, x, y)) || (plan.fields.keepOut && inOutlines(plan.fields.keepOut, x, y))) return false;
        }
        return true;
      };
      let from: number | null = null;
      let ground = 0;
      let groundAlong = -Infinity;
      for (let along = -end; along <= end + STEP; along += STEP) {
        let ok = along <= end && free(along);
        // (the lie of the ground: every other step)
        if (ok && Math.round((along + end) / STEP) % 2 === 0) {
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
            strips.push({ id: env.newId(), x, y, w: to - from, d: stripM - STRIP_BALK_M, rot, use: 'strip', crop });
          }
          from = null;
        }
      }
    }
  }
  return { strips, reach };
}
