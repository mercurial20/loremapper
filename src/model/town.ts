import { COVER_TONES, groundUnder, kindOf, type Building, type BuildingShape, type RoofCover, type Scale } from './buildings';
import { inWater, nearestOnRoad, onRoad, overlaps, pointAlong, roadLength, rowAlong, runOf, settleBeside, type RoadLine } from './buildingRules';
import { economyOf, fieldsReach, MIXED, pick, plotChances } from './economy';
import { planOf, type Plot, type PlotUse } from './plots';
import { behind, trades, varyHouses } from './settlementParts';
import { VILLAGE_HOUSE, type VillagePlan } from './village';
import { layOut, lineOf, slopeAt, thin, type PlannedStreet, type VillageEnv } from './villageStreets';

/*
 * A town, planned: a small market town of a few hundred buildings, the kind there was every ten
 * kilometres or so, a day's walk there and back for the villages about it. In its middle a
 * market square, paved, with the market hall and the well on it, and by it the church, the town
 * hall and the inns; out of the square the streets that lead to the roads, lanes off them and
 * lanes off the lanes, each ending where it meets another. About the square the houses stand
 * wall to wall, two and three storeys, on narrow plots with a yard behind; farther out they are
 * lower and stand a little apart; at the town's edge they are a village's, each in its garden.
 * What the town lives by is built about it as about a village (settlementParts.ts), and its
 * fields lie round it. A plan only, as a village's is (model/village.ts): what is made of it is
 * the editor's.
 *
 * Sizes are a real small town's: a square of a quarter of a hectare, plots some 7 m broad on the
 * street and 20 to 35 m deep in the middle, 30 to 50 houses to the hectare there.
 */

/** How far from the square's middle the houses stand wall to wall, and how far they are a town's at all, metres: beyond, a village's. */
const CORE_M = 105;
const TOWN_M = 215;
/** How broad a street out of the square and a lane are, metres. */
const STREET_M = 6;
const LANE_M = 3.5;
/** A road that is there already this near the middle, metres, sets the way the town lies: its high street runs along it. */
const ROAD_NEAR_M = 220;
/** What a town roofs its houses with, and how likely each is. */
const TOWN_COVERS: [RoofCover, number][] = [['tile', 0.55], ['slate', 0.2], ['shingle', 0.25]];

/** The houses of a town by how far from its middle they stand: their shape, how close they stand, and how deep their plots are, metres. */
const ZONES: { shape: BuildingShape; loose: number; least: number; gap: number; turned: number; depths: number[] }[] = [
  { shape: { w: 6.6, d: 10.5, rot: 0, storeys: 2, roof: 'gable', cover: 'tile', kind: 'townhouse' }, loose: 0.5, least: 0.3, gap: 0.2, turned: 0.08, depths: [24, 16, 10] },
  { shape: { w: 8, d: 7, rot: 0, storeys: 1, roof: 'gable', cover: 'tile' }, loose: 3.5, least: 1, gap: 0.8, turned: 0.25, depths: [36, 26, 16] },
  { shape: VILLAGE_HOUSE, loose: 17, least: 3, gap: 1, turned: 0.18, depths: [60, 42, 26] },
];

/** The buildings near a building, found quickly: a town has hundreds, and each new one is asked of its neighbours alone. */
class Near {
  private cells = new Map<number, Building[]>();
  private taken = 0;
  private readonly s: Scale;
  private readonly side = 48;

  constructor(s: Scale) {
    this.s = s;
  }

  private key(b: { x: number; y: number }, dx = 0, dy = 0): number {
    return (Math.floor((b.x * this.s.mx) / this.side) + dx) * 2097152 + Math.floor((b.y * this.s.my) / this.side) + dy;
  }

  add(b: Building) {
    const k = this.key(b);
    const list = this.cells.get(k);
    if (list) list.push(b);
    else this.cells.set(k, [b]);
  }

  /** The buildings that may meet `b`: those of the list not yet taken in are taken in first. */
  about(b: { x: number; y: number }, list: Building[]): Building[] {
    for (; this.taken < list.length; this.taken++) this.add(list[this.taken]);
    const out: Building[] = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) out.push(...(this.cells.get(this.key(b, dx, dy)) ?? []));
    return out;
  }
}

/** A town planned about a point (see the file's head). Null: there is no room for one there. */
export function planTown(env: VillageEnv): VillagePlan | null {
  const rnd = runOf(env.seed + '-town');
  const s = env.scale;
  const [cx, cy] = env.centre;
  if (env.wetAt(cx, cy) || !env.inPlace(cx, cy)) return null;
  const eco = env.about ? economyOf(env.about) : MIXED;
  const mOf = (x: number, y: number): [number, number] => [(x - cx) * s.mx, (y - cy) * s.my];
  const farM = (x: number, y: number) => Math.hypot(...mOf(x, y));

  // ---- which way the town lies: along a road that is there; else along the slope, or any way on level ground
  let rot = rnd() * Math.PI;
  let by: { d: number; tx: number; ty: number } | null = null;
  for (const road of env.roads) {
    const n = nearestOnRoad(road, s, cx, cy);
    if (n && n.d <= ROAD_NEAR_M && (!by || n.d < by.d)) by = n;
  }
  const [gx, gy] = slopeAt(env, cx, cy);
  if (by) rot = Math.atan2(by.ty, by.tx);
  else if (Math.hypot(gx, gy) > 0.02) rot = Math.atan2(gx, -gy);
  const c = Math.cos(rot);
  const n = Math.sin(rot);
  /** A point of the town's own frame, metres along its high street and across, in the world. */
  const at = (u: number, v: number): [number, number] => [cx + (u * c - v * n) / s.mx, cy + (u * n + v * c) / s.my];

  // ---- the market square, in the middle
  const square: Plot = { id: env.newId(), x: cx, y: cy, w: 54 + rnd() * 20, d: 34 + rnd() * 10, rot, use: 'square' };
  const hw = square.w / 2;
  const hd = square.d / 2;
  const lot = planOf(square);

  // ---- the streets: four out of the square, lanes off them, lanes off the lanes; each ends where it meets another
  const streets: PlannedStreet[] = [];
  const laid: [number, number][] = [];
  for (const road of env.roads)
    for (const p of road.pts) {
      const [u, v] = mOf(...p);
      if (Math.hypot(u, v) < 900) laid.push([u, v]);
    }
  const met = (x: number, y: number, within: number): boolean => {
    const [u, v] = mOf(x, y);
    for (const [pu, pv] of laid) if (Math.abs(pu - u) < within && Math.abs(pv - v) < within && Math.hypot(pu - u, pv - v) < within) return true;
    return false;
  };
  const lay = (from: [number, number], a: number, length: number, main: boolean): RoadLine | null => {
    const pts = layOut(env, from, [Math.cos(a), Math.sin(a)], length, rnd, 0, (x, y, gone) => gone > 40 && met(x, y, 12));
    if (pts.length < 3) return null;
    const street: PlannedStreet = { id: env.newId(), points: thin(pts), widthM: main ? STREET_M : LANE_M, main };
    streets.push(street);
    const line = lineOf(street, s);
    for (const p of line.pts) laid.push(mOf(...p));
    return line;
  };
  const arms = [
    lay(at(hw, 0), rot, 200 + rnd() * 80, true),
    lay(at(-hw, 0), rot + Math.PI, 200 + rnd() * 80, true),
    lay(at(0, hd), rot + Math.PI / 2, 150 + rnd() * 70, true),
    lay(at(0, -hd), rot - Math.PI / 2, 150 + rnd() * 70, true),
  ].filter((l): l is RoadLine => !!l);
  if (arms.length < 2) return null;
  /** Lanes off a street: one every so often, to this side and that by turns. */
  const lanesOff = (line: RoadLine, first: number, every: () => number, length: () => number): RoadLine[] => {
    const out: RoadLine[] = [];
    const len = roadLength(line, s);
    let side = rnd() < 0.5 ? 1 : -1;
    for (let d = first; d < len - 25; d += every()) {
      const p = pointAlong(line, s, d);
      if (!p) continue;
      const lane = lay([p.x, p.y], Math.atan2(p.tx * side, -p.ty * side) + (rnd() - 0.5) * 0.4, length(), false);
      if (lane) out.push(lane);
      side = -side;
    }
    return out;
  };
  const lanes = arms.flatMap((arm) => lanesOff(arm, 50 + rnd() * 25, () => 78 + rnd() * 36, () => 90 + rnd() * 75));
  const alleys = lanes.flatMap((lane) => (roadLength(lane, s) < 125 ? [] : lanesOff(lane, roadLength(lane, s) * (0.45 + 0.2 * rnd()), () => 1e6, () => 60 + rnd() * 50)));
  const lines = [...arms, ...lanes, ...alleys];
  // (the square's four sides: houses stand along them as along streets, facing the square)
  const corners = [at(-hw, -hd), at(hw, -hd), at(hw, hd), at(-hw, hd)];
  const edges: RoadLine[] = corners.map((from, k) => {
    const to = corners[(k + 1) % 4];
    const steps = Math.ceil(Math.hypot(...mOf(to[0], to[1]).map((v, i) => v - mOf(from[0], from[1])[i])) / 4);
    return { id: `${square.id}-side-${k}`, pts: Array.from({ length: steps + 1 }, (_, i): [number, number] => [from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps]), halfM: 0.5 };
  });

  // ---- where a building may stand
  const roads = [...env.roads.filter((r) => r.pts.some((p) => farM(...p) < 900)), ...lines];
  const made: Building[] = [];
  const near = new Near(s);
  for (const b of env.buildings) if (farM(b.x, b.y) < 1200) near.add(b);
  const free = (b: Building, row: Building[] = [], gap = 1, onSquare = false): boolean =>
    env.inPlace(b.x, b.y) &&
    (onSquare || !overlaps(b, lot, s, 0.5)) &&
    !near.about(b, made).some((o) => overlaps(b, o, s, gap)) &&
    !row.some((o) => overlaps(b, o, s, gap)) &&
    !onRoad(b, roads, s) &&
    !inWater(b, s, env.wetAt) &&
    !groundUnder(b, s, env.groundAt).steep;
  const cover = pick(TOWN_COVERS, rnd());
  const tones = [0, 1, 2].map(() => Math.floor(rnd() * COVER_TONES));
  const kind = (id: string): BuildingShape => ({ ...kindOf(id)!.shape, kind: id, cover, tone: tones[0] });

  // ---- on the square: the market hall and the well
  const hall: Building = { id: env.newId(), ...kind('markethall'), x: at(-hw * 0.32, 0)[0], y: at(-hw * 0.32, 0)[1], rot };
  if (free(hall, [], 1, true)) made.push(hall);
  const well: Building = { id: env.newId(), ...kind('well'), x: at(hw * 0.5, hd * 0.25)[0], y: at(hw * 0.5, hd * 0.25)[1], rot };
  if (free(well, [], 1, true)) made.push(well);
  // ---- by the square, facing it: the church, the town hall, the inns, a warehouse
  const facing = (id: string, side: number, share: number, more: Partial<BuildingShape> = {}) => {
    const edge = edges[side];
    for (const of of [1, -1] as const) {
      const b = settleBeside({ id: env.newId(), x: 0, y: 0, ...kind(id), ...more }, edge, of, roadLength(edge, s) * share, s, (o) => free(o), 30);
      if (b) return made.push(b);
    }
    return 0;
  };
  facing('church', 0, 0.5, { cover: 'slate' });
  facing('townhall', 1, 0.5, { cover: 'slate' });
  facing('inn', 2, 0.25);
  facing('warehouse', 2, 0.75);
  facing('inn', 3, 0.5);

  // ---- the houses: in rows along the square's sides and along every street, by how far out they stand
  const zoneAt = (x: number, y: number) => (farM(x, y) < CORE_M ? 0 : farM(x, y) < TOWN_M ? 1 : 2);
  for (const line of [...edges, ...lines]) {
    const len = roadLength(line, s);
    for (let z = 0; z < ZONES.length; z++) {
      // (the stretch of the street that lies so far out)
      let from = Infinity;
      let to = -Infinity;
      for (let d = 0; d <= len; d += 6) {
        const p = pointAlong(line, s, d);
        if (!p || zoneAt(p.x, p.y) !== z) continue;
        from = Math.min(from, d);
        to = Math.max(to, d + 6);
      }
      if (to - from < 10) continue;
      const zone = ZONES[z];
      made.push(...rowAlong(line, { ...zone.shape, cover, tone: tones[0] }, s, rnd, env.newId, (b, row) => zoneAt(b.x, b.y) === z && free(b, row, zone.gap), from, Math.min(to, len), 500, zone.loose, zone.least, zone.turned));
    }
  }
  if (made.length < 20) return null;
  // (the roofs: most of one tone of the town's roofing, the rest of two more; the houses out of the middle of several plans)
  for (const b of made) {
    if (b.kind && b.kind !== 'townhouse') continue;
    const r = rnd();
    b.tone = tones[r < 0.6 ? 0 : r < 0.85 ? 1 : 2];
  }
  varyHouses(made, rnd);

  // ---- behind every house its plot: a yard in the middle of the town, a garden farther out, a village's plot at its edge
  const plots: Plot[] = [square];
  const chances = plotChances(eco);
  const fronts = [...edges, ...roads];
  for (const b of made.slice()) {
    if (b.kind && b.kind !== 'townhouse' && !b.kind.startsWith('house-')) continue;
    const back = behind(b, fronts, s);
    if (!back) continue;
    const z = zoneAt(b.x, b.y);
    const use: PlotUse = z === 0 ? 'yard' : z === 1 ? (rnd() < 0.5 ? 'yard' : 'garden') : pick(chances, rnd());
    for (const depth of ZONES[z].depths) {
      const off = back.back + 0.6 + depth / 2;
      const plot: Plot = { id: env.newId(), x: b.x + ((back.ox / back.len) * off) / s.mx, y: b.y + ((back.oy / back.len) * off) / s.my, w: z === 2 ? back.front : back.front - 4, d: depth, rot: back.rot, use, house: b.id };
      const plan = planOf(plot);
      if (!env.inPlace(plot.x, plot.y) || inWater(plan, s, env.wetAt) || onRoad(plan, roads, s) || overlaps(plan, lot, s, 0.5)) continue;
      if (near.about(plot, made).some((o) => o.id !== b.id && overlaps(plan, o, s, 0)) || plots.some((o) => o !== square && overlaps(plan, planOf(o), s, 0))) continue;
      plots.push(plot);
      break;
    }
  }

  // ---- what the town lives by: smithies at its edge, mills and a tannery by the water, and the rest as a village's
  let reach = 0;
  for (const b of made) reach = Math.max(reach, farM(b.x, b.y));
  const outer = made.filter((b) => !b.kind && zoneAt(b.x, b.y) > 0).sort((a, b) => farM(b.x, b.y) - farM(a.x, a.y));
  for (const b of outer.slice(0, 3)) b.kind = 'smithy';
  const byWater: string[] = ['mill', 'tannery', 'mill'];
  water: for (let r = 40; r <= reach + 160 && byWater.length; r += 20)
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * 2 * Math.PI;
      const on = (m: number): [number, number] => [cx + (Math.cos(a) * m) / s.mx, cy + (Math.sin(a) * m) / s.my];
      if (env.wetAt(...on(r)) || !env.wetAt(...on(r + 14))) continue;
      const b: Building = { id: env.newId(), x: on(r)[0], y: on(r)[1], ...kind(byWater[0]), rot: a + Math.PI / 2 };
      if (!free(b) || plots.some((o) => overlaps(b, planOf(o), s, 1)) || made.some((o) => (o.kind === 'mill' || o.kind === 'tannery') && Math.hypot((o.x - b.x) * s.mx, (o.y - b.y) * s.my) < 70)) continue;
      made.push(b);
      byWater.shift();
      if (!byWater.length) break water;
    }
  trades({ env, eco, rnd, made, plots, free: (b) => free(b), cover, tone: tones[0], reach });

  return { streets, buildings: made, plots, economy: eco, form: 'market', fields: { x: cx, y: cy, rM: Math.min(900, Math.max(620, reach * 1.4 + 260)) * fieldsReach(eco) + 20, turn: rot, innerM: TOWN_M + 20 } };
}
