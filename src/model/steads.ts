import { COVER_TONES, isGatehouse, WALL_KINDS, kindOf, type Building, type RoofCover, type Scale } from './buildings';
import { flooded, inWater, Near, nearestOnRoad, onRoad, overlaps, pointAlong, refusal, roadLength, rowAlong, runOf, type RoadLine } from './buildingRules';
import { economyOf, MIXED, pick } from './economy';
import { planOf, type Plot, type PlotUse } from './plots';
import { behind, varyHouses } from './settlementParts';
import { VILLAGE_HOUSE, type VillagePlan } from './village';
import { layOut, lineOf, slopeAt, thin, type PlannedStreet, type VillageEnv } from './villageStreets';

/*
 * What stands alone in a country, beside its villages and towns, planned as a village is (a plan
 * only: see model/village.ts; what is made of it is the editor's). Each is laid out as such
 * places were:
 *
 *   farm       a farmstead on its own land. Of the plans farmsteads have everywhere: a regular
 *              courtyard (house, barn and byre about a yard that opens to the road), an L (house
 *              and barn at a right angle), or, in herding country, a long house with its byre in
 *              one line and pens before it. Its garden and orchard by the house, a paddock, and
 *              its own fields about it in one piece, some 200 m out (a holding of a dozen
 *              hectares or so, a yardland and more).
 *   fort       a garrison's fort: a walled rectangle a little longer than broad, a gate in each
 *              short side and one street through from gate to gate (the plan the Roman forts
 *              had, some 110 by 84 m for five hundred men), towers at the corners; within, the
 *              headquarters hall and the commander's house in the middle, barracks in rows before
 *              them, stables, granaries, a smithy behind. A timber fort is smaller and palisaded.
 *              Outside the front gate the houses of those who live off the garrison, and an inn.
 *   castle     a lord's castle on the height: the castle itself at the back of its ward, a
 *              curtain wall about the ward with towers and one gatehouse, the ward's own stable,
 *              barracks, smithy and chapel within; a road down from the gate, and at the foot
 *              the hamlet that grew under the castle, with its fields.
 *   monastery  an abbey within its precinct wall: the church lying east and west with the
 *              cloister on its south, sunny side (the plan of St Gall, and of every abbey
 *              after); the infirmary east of the cloister with the physic garden by it, the
 *              abbot's hall, the guest house and the stable by the gate in the west, the bakehouse,
 *              brewhouse, barn and byre in the outer court, gardens, an orchard and hives; a mill
 *              on the water, and the home farm's fields about the wall.
 *   camp       the camps of two armies before a battle, some 600 m of open field between them:
 *              each the men's tents in rows either side of a lane, the commander's pavilion
 *              behind them with its banner, the horse lines and the wagons at the back, a line
 *              of stakes before the camp; and the field itself open and trodden.
 */
export type SteadKind = 'farm' | 'fort' | 'castle' | 'monastery' | 'camp';
/** What can be generated in a place: a village, a town, or what stands alone. */
export type SettlementKind = 'village' | 'town' | 'aul' | 'orda' | SteadKind;
export const isEncampment = (what: string): what is 'aul' | 'orda' => what === 'aul' || what === 'orda';
export const isStead = (what: SettlementKind): what is SteadKind => what !== 'village' && what !== 'town' && !isEncampment(what);

/** One of them planned about a point (see the file's head). Null: there is no room for it there. */
export function planStead(kind: SteadKind, env: VillageEnv): VillagePlan | null {
  if (env.wetAt(...env.centre) || !env.inPlace(...env.centre)) return null;
  return kind === 'farm' ? planFarm(env) : kind === 'fort' ? planFort(env) : kind === 'castle' ? planCastle(env) : kind === 'monastery' ? planMonastery(env) : planCamp(env);
}

/**
 * Which of them a settlement that stands is, told by its buildings (what was generated bears no
 * word of what it was generated as), and where its middle is (the world's cells): so that one
 * can be built anew as what it is, where it stands. Null: a village or a town.
 */
export function steadOf(buildings: Building[]): { kind: SteadKind; x: number; y: number } | null {
  const has = (kind: string) => buildings.some((b) => b.kind === kind);
  const n = buildings.length;
  // (each is told by what only it has, and its middle is where that stands: the pavilions of the two camps, the abbey, the castle, the fort's wall, the farm's house)
  const found: [SteadKind, string[]] | null = has('pavilion')
    ? ['camp', ['pavilion']]
    : has('monastery') && n < 60
      ? ['monastery', ['monastery']]
      : has('castle') && n < 70
        ? ['castle', ['castle']]
        : buildings.some(isGatehouse) && has('barracks') && n < 80
          ? ['fort', WALL_KINDS]
          : n <= 12 && !['church', 'mosque', 'masjid', 'temple'].some(has) && (has('farmhouse') || (has('longhouse') && has('byre')))
            ? ['farm', ['farmhouse', 'longhouse']]
            : null;
  if (!found) return null;
  const about = buildings.filter((b) => found[1].includes(b.kind ?? ''));
  if (!about.length) return null;
  return { kind: found[0], x: about.reduce((sum, b) => sum + b.x, 0) / about.length, y: about.reduce((sum, b) => sum + b.y, 0) / about.length };
}

/** How far before its commander's pavilion a camp's line of stakes stands, metres; and how broad the field between two camps is. */
const STAKES_BEFORE_M = 82;
const FIELD_BROAD_M = 240;

/**
 * The ground a settlement keeps open beside what its buildings, plots and streets take: between
 * the camps of two armies, the field itself, from one line of stakes to the other (two armies
 * meet where they can see each other, whatever grew there). Told from the buildings, and so the
 * same when the camps are made and when they are taken away; as plots, though none is kept.
 */
export function openGroundOf(buildings: Building[], s: Scale): Plot[] {
  const lords = buildings.filter((b) => b.kind === 'pavilion');
  if (lords.length !== 2) return [];
  const [a, b] = lords;
  const apart = Math.hypot((b.x - a.x) * s.mx, (b.y - a.y) * s.my);
  if (apart < 2 * STAKES_BEFORE_M + 60) return [];
  return [{ id: `field-${a.id}`, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, w: apart - 2 * (STAKES_BEFORE_M + 8), d: FIELD_BROAD_M, rot: Math.atan2((b.y - a.y) * s.my, (b.x - a.x) * s.mx), use: 'green' }];
}

/** What a corner of a wall bears: a tower, a gatehouse (and which way its ridge lies: across the street through it), or nothing (two lengths of wall meet). */
type Corner = [u: number, v: number, what: 'tower' | 'roundtower' | 'gatehouse' | 'none', ridge?: 'u' | 'v'];

/**
 * The work of a plan: what is made so far, and how a thing is put down. All is laid out in a
 * frame of the stead's own, metres about a middle: `v` the way it looks (to its gate, its road),
 * `u` to the right of that; a building's ridge lies along `u` (across the way it looks) or along
 * `v`.
 */
export function workOf(env: VillageEnv, rnd: () => number) {
  const s = env.scale;
  const [cx, cy] = env.centre;
  const nearM = (x: number, y: number) => Math.hypot((x - cx) * s.mx, (y - cy) * s.my) < 1500;
  const roads: RoadLine[] = env.roads.filter((r) => r.pts.some((p) => nearM(...p)));
  const made: Building[] = [];
  const plots: Plot[] = [];
  const streets: PlannedStreet[] = [];
  const near = new Near(s);
  for (const b of env.buildings) if (nearM(b.x, b.y)) near.add(b);
  /** Whether a building may stand as it is: in the place, clear of the others, of the roads and the plots, on dry ground not too steep. */
  const free = (b: Building, row: Building[] = []): boolean =>
    env.inPlace(b.x, b.y) && !refusal(b, s, [...near.about(b, made, 90), ...row], roads, env.groundAt, env.wetAt) && !flooded(b, s, env.floodAt) && !plots.some((q) => overlaps(b, planOf(q), s, 0));
  const street = (points: [number, number][], widthM: number, main: boolean): RoadLine => {
    const st: PlannedStreet = { id: env.newId(), points, widthM, main };
    streets.push(st);
    const line = lineOf(st, s);
    roads.push(line);
    return line;
  };
  const frame = (centre: [number, number], turn: number) => {
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    const at = (u: number, v: number): [number, number] => [centre[0] + (v * cos - u * sin) / s.mx, centre[1] + (v * sin + u * cos) / s.my];
    const shaped = (kind: string, u: number, v: number, ridge: 'u' | 'v', over: Partial<Building>): Building => {
      const [x, y] = at(u, v);
      return { id: env.newId(), x, y, ...kindOf(kind)!.shape, kind, rot: ridge === 'u' ? turn + Math.PI / 2 : turn, ...over };
    };
    /** A building of a kind put down, if it may stand there. */
    const put = (kind: string, u: number, v: number, ridge: 'u' | 'v' = 'u', over: Partial<Building> = {}): Building | null => {
      const b = shaped(kind, u, v, ridge, over);
      if (!free(b)) return null;
      made.push(b);
      return b;
    };
    /** One set down whatever the ground under it, if it is dry: a wall and its towers take the ground as it lies. */
    const set = (kind: string, u: number, v: number, ridge: 'u' | 'v' = 'u', over: Partial<Building> = {}): Building | null => {
      const b = shaped(kind, u, v, ridge, over);
      if (!env.inPlace(b.x, b.y) || env.wetAt(b.x, b.y)) return null;
      made.push(b);
      return b;
    };
    /** A plot, so broad along `u` and so deep along `v`; `under`: buildings may stand on it (a yard). */
    const plot = (use: PlotUse, u: number, v: number, w: number, d: number, under = false): Plot | null => {
      const [x, y] = at(u, v);
      const q: Plot = { id: env.newId(), x, y, w, d, rot: turn + Math.PI / 2, use };
      const plan = planOf(q);
      if (!env.inPlace(x, y) || inWater(plan, s, env.wetAt) || onRoad(plan, roads, s)) return null;
      if ((!under && made.some((b) => overlaps(plan, b, s, 0))) || plots.some((o) => overlaps(plan, planOf(o), s, 0))) return null;
      plots.push(q);
      return q;
    };
    /** A straight way from one point of the frame to another, as far as the ground is dry and the place's. */
    const way = (from: [number, number], to: [number, number], widthM: number, main: boolean): RoadLine | null => {
      const n = Math.max(1, Math.round(Math.hypot(to[0] - from[0], to[1] - from[1]) / 20));
      const pts: [number, number][] = [];
      for (let k = 0; k <= n; k++) {
        const p = at(from[0] + ((to[0] - from[0]) * k) / n, from[1] + ((to[1] - from[1]) * k) / n);
        if (env.inPlace(...p) && !env.wetAt(...p)) pts.push(p);
        else if (pts.length) break;
      }
      return pts.length >= 2 ? street(pts, widthM, main) : null;
    };
    /** A road out from a point of the frame the way it looks, as the land lets it run (see layOut); `lead`: the points it comes through before that. */
    const track = (u: number, v: number, length: number, widthM: number, main: boolean, lead: [number, number][] = [], straight = false): RoadLine | null => {
      const walk = thin(layOut(env, at(u, v), [cos, sin], length, rnd, 0, undefined, straight));
      const pts = [...lead.map((p) => at(...p)), ...walk];
      return pts.length >= 2 ? street(pts, widthM, main) : null;
    };
    /**
     * A wall about the stead, from corner to corner and back to the first: at each what it bears,
     * lengths of wall between, no longer than a building may be, stopping short of a tower or a
     * gatehouse. `look`: the roofing of all of it; `wall`, `tower`: how these differ from the pack's.
     */
    const ring = (corners: Corner[], look: Partial<Building>, wall: Partial<Building> = {}, tower: Partial<Building> = {}) => {
      const thick = wall.d ?? kindOf('wall')!.shape.d;
      // (a wall stops short of a gatehouse's side, of a round tower's round, of a square tower's corner; at a bare corner two lengths meet)
      const side = (what: 'tower' | 'roundtower') => tower.w ?? kindOf(what)!.shape.w;
      const trim = (what: Corner[2]) => (what === 'gatehouse' ? 9.5 : what === 'none' ? -thick / 2 : what === 'roundtower' ? side(what) / 2 + 1.3 : (side(what) / 2) * Math.SQRT2 + 0.8);
      corners.forEach(([u, v, what, ridge], j) => {
        const [nu, nv, next] = corners[(j + 1) % corners.length];
        // (the wall's run from this corner on, as a turn of the world: a tower stands square to it)
        const run = turn + Math.atan2(nu - u, nv - v);
        if (what === 'gatehouse') set(what, u, v, ridge ?? 'u', look);
        else if (what !== 'none') set(what, u, v, 'u', { ...look, ...tower, rot: run });
        const len = Math.hypot(nu - u, nv - v);
        const from = trim(what);
        const to = len - trim(next);
        if (to - from < 4) return;
        const pieces = Math.ceil((to - from) / 70);
        for (let p = 0; p < pieces; p++) {
          const f = (from + ((to - from) * (p + 0.5)) / pieces) / len;
          set('wall', u + (nu - u) * f, v + (nv - v) * f, 'u', { ...look, ...wall, w: (to - from) / pieces, rot: run });
        }
      });
    };
    return { turn, at, put, set, plot, way, track, ring };
  };
  return { env, s, rnd, roads, made, plots, streets, free, frame };
}
type Work = ReturnType<typeof workOf>;

/** Which way the nearest road lies from a point, and how far, metres: within `reach`, and not at the door. */
function roadBy(w: Work, x: number, y: number, reach: number): { a: number; d: number } | null {
  let best: { a: number; d: number } | null = null;
  for (const r of w.roads) {
    const n = nearestOnRoad(r, w.s, x, y);
    if (n && n.d > 25 && n.d < (best?.d ?? reach)) best = { a: Math.atan2((n.y - y) * w.s.my, (n.x - x) * w.s.mx), d: n.d };
  }
  return best;
}

/** Which way the ground falls at a point; null: it lies level. */
function fall(env: VillageEnv, x: number, y: number): number | null {
  const [gx, gy] = slopeAt(env, x, y);
  return Math.hypot(gx, gy) > 0.02 ? Math.atan2(-gy, -gx) : null;
}

/** A house's own plot behind it (see settlementParts.behind): of a use, as deep as there is room for. */
function croft(w: Work, b: Building, use: PlotUse, depths: number[]): void {
  const at = behind(b, w.roads, w.s);
  if (!at) return;
  for (const depth of depths) {
    const off = at.back + 1 + depth / 2;
    const q: Plot = { id: w.env.newId(), x: b.x + ((at.ox / at.len) * off) / w.s.mx, y: b.y + ((at.oy / at.len) * off) / w.s.my, w: at.front, d: depth, rot: at.rot, use, house: b.id };
    const plan = planOf(q);
    if (!w.env.inPlace(q.x, q.y) || inWater(plan, w.s, w.env.wetAt) || onRoad(plan, w.roads, w.s)) continue;
    if (w.made.some((o) => o.id !== b.id && overlaps(plan, o, w.s, 0)) || w.plots.some((o) => overlaps(plan, planOf(o), w.s, 0))) continue;
    w.plots.push(q);
    return;
  }
}

/**
 * The houses that grow by a gate: in rows along the road out of it, from `from` metres along
 * the road on, about `most` of them on its two sides, each with its croft; the one nearest the gate an inn,
 * where there are houses enough for one (`withInn`: not by a monastery, whose guest house is within).
 */
function hamlet(w: Work, line: RoadLine, from: number, most: number, look: { cover: RoofCover; tone: number }, withInn = true): Building[] {
  // (on both sides of the road: so many houses take some eight metres of it each, a side)
  const to = Math.min(roadLength(line, w.s) - 6, from + 12 + most * 8);
  if (to - from < 30 || most < 1) return [];
  const row = rowAlong(line, { ...VILLAGE_HOUSE, ...look }, w.s, w.rnd, w.env.newId, (b, r) => w.free(b, r), from, to, most + 2, 8);
  w.made.push(...row);
  const along = (b: Building) => nearestOnRoad(line, w.s, b.x, b.y)?.along ?? 0;
  const inn = withInn && row.length >= 5 ? row.slice().sort((a, b) => along(a) - along(b))[0] : null;
  if (inn) inn.kind = 'inn';
  for (const b of row) if (b !== inn) croft(w, b, w.rnd() < 0.7 ? 'garden' : 'orchard', [38, 26, 16]);
  return row;
}

/** A mill on dry ground with water a dozen metres off, the nearest such place within `reach` metres of a point. */
function millBy(w: Work, x: number, y: number, reach: number, look: Partial<Building>): Building | null {
  const { env, s } = w;
  for (let r = 40; r <= reach; r += 20)
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * 2 * Math.PI;
      const at = (m: number): [number, number] => [x + (Math.cos(a) * m) / s.mx, y + (Math.sin(a) * m) / s.my];
      if (env.wetAt(...at(r)) || !env.wetAt(...at(r + 14))) continue;
      const b: Building = { id: env.newId(), x: at(r)[0], y: at(r)[1], ...kindOf('mill')!.shape, kind: 'mill', rot: a + Math.PI / 2, ...look };
      if (!w.free(b)) continue;
      w.made.push(b);
      return b;
    }
  return null;
}

/** How far the farthest of the buildings stands from a point, metres. */
function reachOf(w: Work, x: number, y: number): number {
  let reach = 0;
  for (const b of w.made) reach = Math.max(reach, Math.hypot((b.x - x) * w.s.mx, (b.y - y) * w.s.my) + Math.max(b.w, b.d) / 2);
  return reach;
}

/** What a farm roofs with, and how likely each is. */
const FARM_COVERS: [RoofCover, number][] = [['thatch', 0.6], ['shingle', 0.25], ['tile', 0.15]];

/** A farm (see the file's head). */
function planFarm(env: VillageEnv): VillagePlan | null {
  const rnd = runOf(env.seed);
  const w = workOf(env, rnd);
  const [cx, cy] = env.centre;
  const eco = env.about ? economyOf(env.about) : MIXED;
  // (the yard opens to the road, if one passes; else down the slope; on level ground, any way)
  const road = roadBy(w, cx, cy, 350);
  const f = w.frame(env.centre, road?.a ?? (env.toward ? Math.atan2((env.toward[1] - cy) * w.s.my, (env.toward[0] - cx) * w.s.mx) : null) ?? fall(env, cx, cy) ?? rnd() * 2 * Math.PI);
  const look = { cover: pick(FARM_COVERS, rnd()), tone: Math.floor(rnd() * COVER_TONES) };
  const form = eco.herds > 0.55 ? 'long' : rnd() < 0.55 ? 'court' : 'ell';
  // (its track: from the yard to the road, or some way out, where a road to its neighbours begins)
  const lane = f.track(0, form === 'court' ? 15 : form === 'ell' ? 13 : 4, road ? Math.max(20, road.d - 16) : 60 + rnd() * 60, 3, false, [], true);
  if (form === 'court') {
    // (a regular courtyard: the house at the back, the barn and the byre on either hand, the yard open to the track)
    f.put('farmhouse', 0, -15, 'u', look);
    f.put('barn', -19, 1, 'v', look);
    f.put('byre', 19, 0, 'v', look);
    f.put('shed', -18, 13, 'u', look);
    f.put('granary', 18, 14, 'u', look);
    f.put('well', 4, -1);
    f.plot('yard', 0, 0, 27, 22, true);
    f.plot('garden', -2, -32, 24, 22);
    f.plot('orchard', -40, -14, 26, 30);
    f.plot('paddock', 48, -2, 44, 30);
    if (eco.herds > 0.35) f.plot('pen', 34, 24, 16, 12);
    // (a large farm has a second barn; a lesser one, by chance, a labourer's cottage)
    if (rnd() < 0.35) f.put('barn', -36, 10, 'v', look);
    else if (rnd() < 0.5) f.put('cottage', -32, 20, 'u', look);
  } else if (form === 'ell') {
    // (house and barn at a right angle, a shed across the yard)
    f.put('farmhouse', 0, -12, 'u', look);
    f.put('barn', -14, 0, 'v', look);
    f.put('shed', 15, 4, 'v', look);
    if (eco.herds > 0.3) f.put('byre', 24, -14, 'u', look);
    f.put('well', 4, 1);
    f.plot('yard', 1.5, 1, 18, 16, true);
    f.plot('garden', -2, -28, 22, 20);
    f.plot('orchard', -34, -8, 24, 26);
    f.plot('pen', 28, 2, 14, 12);
  } else {
    // (herding country: the long house and its byre in one line, pens before them, the paddock behind)
    f.put('longhouse', 0, -8, 'u', look);
    f.put('byre', 19, -8, 'u', look);
    f.put('shed', -14, -8, 'u', look);
    f.put('well', 6, -1);
    f.plot('pen', 19, 4, 16, 12);
    f.plot('garden', -12, 6, 14, 12);
    f.plot('paddock', -4, -33, 46, 30);
    if (rnd() < 0.6) f.plot('paddock', 46, -30, 40, 28);
  }
  if (w.made.length < 3) return null;
  const gate = lane?.pts[lane.pts.length - 1];
  // (a farm lives by its own fields, wherever it stands, and they lie about it in one piece: one in the forest has
  // cleared them. All of its ground is worked, a herding farm's the most of it as meadow)
  const living = { ...eco, arable: Math.max(eco.arable, form === 'long' ? 0.45 : 0.95) };
  return { streets: w.streets, buildings: w.made, plots: w.plots, economy: living, form: 'hamlets', fields: { x: cx, y: cy, rM: 190 + rnd() * 70, turn: f.turn, innerM: 46 }, gates: gate ? [gate] : undefined };
}

/** A fort (see the file's head). */
function planFort(env: VillageEnv): VillagePlan | null {
  const rnd = runOf(env.seed);
  const w = workOf(env, rnd);
  const [cx, cy] = env.centre;
  const eco = env.about ? economyOf(env.about) : MIXED;
  // (its front gate looks to the road, if one passes; else down the slope, the way an enemy comes up)
  const f = w.frame(env.centre, roadBy(w, cx, cy, 500)?.a ?? fall(env, cx, cy) ?? rnd() * 2 * Math.PI);
  const stone = rnd() < 0.6;
  const hu = stone ? 42 : 36;
  const hv = stone ? 55 : 44;
  const tone = Math.floor(rnd() * COVER_TONES);
  // ---- the street through, gate to gate, and on out of the front gate
  const street = f.way([0, -hv - 16], [0, hv + 130 + rnd() * 60], 5, true);
  if (!street) return null;
  // ---- the wall
  if (stone) {
    f.ring(
      [[-hu, hv, 'roundtower'], [0, hv, 'gatehouse'], [hu, hv, 'roundtower'], [hu, 0, 'tower'], [hu, -hv, 'roundtower'], [0, -hv, 'gatehouse'], [-hu, -hv, 'roundtower'], [-hu, 0, 'tower']],
      { cover: 'slate', tone },
    );
  } else {
    // (a palisade of timber, a square tower of timber at each corner)
    f.ring(
      [[-hu, hv, 'tower'], [0, hv, 'gatehouse'], [hu, hv, 'tower'], [hu, -hv, 'tower'], [0, -hv, 'gatehouse'], [-hu, -hv, 'tower']],
      { cover: 'shingle', tone },
      { d: 1.4, storeys: 2 },
      { w: 5.5, d: 5.5, storeys: 4 },
    );
  }
  // ---- within: the garrison's buildings, each in its place
  const look: Partial<Building> = { cover: stone ? 'tile' : 'shingle', tone: Math.floor(rnd() * COVER_TONES) };
  if (stone) {
    for (const v of [40, 27]) for (const u of [-22, 22]) f.put('barracks', u, v, 'u', look);
    f.put('hall', -18, 4, 'u', look);
    f.put('manor', 22, 2, 'u', look);
    f.put('stable', -20, -30, 'u', look);
    f.put('granary', 13, -20, 'u', look);
    f.put('granary', 23, -20, 'u', look);
    f.put('smithy', 14, -38, 'u', look);
    f.put('chapel', 29, -38, 'u', look);
    f.put('bakery', -30, -46, 'u', look);
    f.put('well', -8, -12);
  } else {
    for (const u of [-19, 19]) f.put('barracks', u, 30, 'u', look);
    f.put('hall', -15, 6, 'u', look);
    f.put('stable', 17, 4, 'u', look);
    f.put('granary', -12, -14, 'u', look);
    f.put('smithy', 14, -22, 'u', look);
    f.put('shed', -22, -28, 'u', look);
    f.put('well', -8, -4);
  }
  if (w.made.filter((b) => b.kind === 'barracks').length < 1) return null;
  // ---- without: the houses of those who live off the garrison, along the road out of the front gate
  const gateAt = nearestOnRoad(street, w.s, ...f.at(0, hv))?.along ?? 0;
  hamlet(w, street, gateAt + 34, 4 + Math.floor(rnd() * 6), { cover: 'thatch', tone: Math.floor(rnd() * COVER_TONES) });
  varyHouses(w.made, rnd);
  // (no fields: a garrison is fed from elsewhere; its ground is the fort's and the houses' own)
  const rM = reachOf(w, cx, cy) + 40;
  return { streets: w.streets, buildings: w.made, plots: w.plots, economy: eco, form: 'street', fields: { x: cx, y: cy, rM, turn: f.turn, innerM: rM }, gates: [street.pts[0], street.pts[street.pts.length - 1]] };
}

/** A castle and the hamlet at its foot (see the file's head). */
function planCastle(env: VillageEnv): VillagePlan | null {
  const rnd = runOf(env.seed);
  const w = workOf(env, rnd);
  const s = env.scale;
  const eco = env.about ? economyOf(env.about) : MIXED;
  const open = (x: number, y: number) => env.inPlace(x, y) && !env.wetAt(x, y);
  const off = (x: number, y: number, a: number, m: number): [number, number] => [x + (Math.cos(a) * m) / s.mx, y + (Math.sin(a) * m) / s.my];
  // ---- on the height: the highest ground at hand
  let [cx, cy] = env.centre;
  for (let v = -90; v <= 90; v += 15)
    for (let u = -90; u <= 90; u += 15) {
      const x = env.centre[0] + u / s.mx;
      const y = env.centre[1] + v / s.my;
      if (Math.hypot(u, v) <= 90 && open(x, y) && env.groundAt(x, y) > env.groundAt(cx, cy)) [cx, cy] = [x, y];
    }
  // ---- its gate looks the way a road comes up: where the ground falls least (the neck of the height); of ways as good, the one to the road
  const h0 = env.groundAt(cx, cy);
  const ways = Array.from({ length: 16 }, (_, k) => {
    const a = (k / 16) * 2 * Math.PI;
    const dry = [55, 110, 165].every((m) => open(...off(cx, cy, a, m)));
    return { a, drop: dry ? h0 - Math.min(env.groundAt(...off(cx, cy, a, 55)), env.groundAt(...off(cx, cy, a, 110))) : Infinity };
  });
  const least = Math.min(...ways.map((v) => v.drop));
  if (least === Infinity) return null;
  const road = roadBy(w, cx, cy, 600);
  const want = road?.a ?? rnd() * 2 * Math.PI;
  const turn = ways.filter((v) => v.drop <= least + 5).sort((p, q) => Math.cos(q.a - want) - Math.cos(p.a - want))[0].a;
  const f = w.frame([cx, cy], turn);
  const tone = Math.floor(rnd() * COVER_TONES);
  const stone = { cover: 'slate' as RoofCover, tone };
  // ---- the road: from the castle's door through the gate and down, as the land lets it run
  const way = f.track(0, 58, 240 + rnd() * 100, 4, true, [[0, 2], [0, 26], [0, 48]]);
  // ---- the curtain wall about the ward: eight corners, a gatehouse at the front one, towers at the rest, round and square by turns
  const a = 36;
  const b = 48;
  const corners: Corner[] = Array.from({ length: 8 }, (_, k): Corner => {
    const at = (k / 8) * 2 * Math.PI;
    const out = k === 0 ? 1 : 1 + 0.1 * rnd();
    return [a * Math.sin(at) * out, b * Math.cos(at) * out, k === 0 ? 'gatehouse' : k % 2 ? 'roundtower' : 'tower'];
  });
  f.ring(corners, stone);
  // ---- within: the castle itself at the back of the ward (it takes the height as it lies), the ward's buildings before it
  if (!f.set('castle', 0, -18, 'u', stone)) return null;
  const look: Partial<Building> = { cover: rnd() < 0.5 ? 'slate' : 'tile', tone: Math.floor(rnd() * COVER_TONES) };
  f.put('stable', -18, 14, 'v', look);
  f.put('barracks', 19, 13, 'v', look);
  f.put('smithy', -13, 30, 'u', look);
  f.put('chapel', 11, 32, 'u', look);
  f.put('granary', -27, -6, 'v', look);
  f.put('well', 6, 8);
  // ---- at its foot: the hamlet along the road, well below the gate, and its fields
  const below = way ? nearestOnRoad(way, s, ...f.at(0, 58))?.along ?? 0 : 0;
  const houses = way ? hamlet(w, way, below + 70, 6 + Math.floor(rnd() * 6), { cover: 'thatch', tone: Math.floor(rnd() * COVER_TONES) }) : [];
  varyHouses(w.made, rnd);
  const end = way?.pts[way.pts.length - 1];
  if (houses.length < 3 || !way) {
    const rM = reachOf(w, cx, cy) + 40;
    return { streets: w.streets, buildings: w.made, plots: w.plots, economy: eco, form: 'street', fields: { x: cx, y: cy, rM, turn, innerM: rM }, gates: end ? [end] : undefined };
  }
  // (the fields lie about the hamlet, and their round takes the castle in: its ground is the lord's too)
  const mid = pointAlong(way, s, below + 0.55 * (roadLength(way, s) - below))!;
  const rM = Math.max(340 + rnd() * 60, reachOf(w, mid.x, mid.y) + 30);
  return { streets: w.streets, buildings: w.made, plots: w.plots, economy: eco, form: 'street', fields: { x: mid.x, y: mid.y, rM, turn: Math.atan2(mid.ty, mid.tx) }, gates: end ? [end] : undefined };
}

/** A monastery (see the file's head). */
function planMonastery(env: VillageEnv): VillagePlan | null {
  const rnd = runOf(env.seed);
  const w = workOf(env, rnd);
  const [cx, cy] = env.centre;
  const eco = env.about ? economyOf(env.about) : MIXED;
  // (the church lies east and west, near enough: so the gate is in the west, and `u` is north)
  const turn = Math.PI + (rnd() - 0.5) * 0.5;
  const f = w.frame(env.centre, turn);
  const tone = Math.floor(rnd() * COVER_TONES);
  const stone = { cover: 'slate' as RoofCover, tone };
  const look: Partial<Building> = { cover: rnd() < 0.6 ? 'tile' : 'slate', tone: Math.floor(rnd() * COVER_TONES) };
  const hu = 62;
  const hv = 75;
  // ---- the way in: from the church's west front through the gate, and the road on out
  const way = f.track(0, hv + 8, 170 + rnd() * 80, 4, true, [[0, 12], [0, 34], [0, 56], [0, hv]]);
  // ---- the church with its cloister on the south; nothing else is a monastery without it
  if (!f.put('monastery', 14, -14, 'u', { ...stone, rot: turn + Math.PI })) return null;
  // ---- the precinct wall: lower than a town's, no towers, the one gatehouse
  f.ring([[-hu, hv, 'none'], [0, hv, 'gatehouse'], [hu, hv, 'none'], [hu, -hv, 'none'], [-hu, -hv, 'none']], stone, { d: 1.8, storeys: 2 });
  // ---- east of the cloister the infirmary; the abbot's hall; by the gate the guest house and the stable
  f.put('hospital', 10, -52, 'u', look);
  f.put('hall', 44, -44, 'v', look);
  f.put('inn', 22, 50, 'v', look);
  f.put('stable', 44, 24, 'v', look);
  // ---- the outer court, south of the way in: what feeds the house
  f.put('brewery', -22, 30, 'v', look);
  f.put('bakery', -18, 52, 'v', look);
  f.put('granary', -40, 54, 'v', look);
  f.put('barn', -46, 30, 'v', look);
  f.put('byre', -46, 6, 'v', look);
  f.put('smithy', -26, 2, 'v', look);
  f.put('well', -8, 40);
  // ---- its gardens: the kitchen garden by the cloister, the physic garden by the infirmary, the orchard, the hives, the garth north of the church
  f.plot('garden', -28, -24, 24, 30);
  f.plot('garden', 10, -66, 20, 12);
  f.plot('orchard', -40, -56, 30, 28);
  f.plot('apiary', 44, -66, 12, 10);
  f.plot('green', 44, -12, 22, 18);
  // ---- without the wall: a mill on the water, a few houses of its people by the road
  millBy(w, cx, cy, 340, look);
  if (way) hamlet(w, way, (nearestOnRoad(way, w.s, ...f.at(0, hv))?.along ?? 0) + 40, Math.floor(rnd() * 5), { cover: 'thatch', tone: Math.floor(rnd() * COVER_TONES) }, false);
  varyHouses(w.made, rnd);
  const end = way?.pts[way.pts.length - 1];
  // (the home farm's fields, about the wall)
  return { streets: w.streets, buildings: w.made, plots: w.plots, economy: eco, form: 'cluster', fields: { x: cx, y: cy, rM: 380 + rnd() * 70, turn, innerM: 108 }, gates: end ? [end] : undefined };
}

/** The camps of two armies (see the file's head). */
function planCamp(env: VillageEnv): VillagePlan | null {
  const rnd = runOf(env.seed);
  const w = workOf(env, rnd);
  const s = env.scale;
  const [cx, cy] = env.centre;
  const eco = env.about ? economyOf(env.about) : MIXED;
  const sep = 520 + rnd() * 160;
  const middle = (a: number, side: number): [number, number] => [cx + (side * Math.cos(a) * sep) / 2 / s.mx, cy + (side * Math.sin(a) * sep) / 2 / s.my];
  // (the field lies the way that has dry ground for both camps)
  const first = rnd() * Math.PI;
  const axis = Array.from({ length: 6 }, (_, k) => first + (k * Math.PI) / 6).find((a) => [-1, 1].every((side) => env.inPlace(...middle(a, side)) && !env.wetAt(...middle(a, side))));
  if (axis === undefined) return null;
  const gates: [number, number][] = [];
  [-1, 1].forEach((side, army) => {
    // (each camp looks to the field between them)
    const f = w.frame(middle(axis, side), side > 0 ? axis + Math.PI : axis);
    const cols = 5 + Math.floor(rnd() * 4);
    const rows = 4 + Math.floor(rnd() * 3);
    // (an army's tents are of one make and one cloth, near enough)
    const kind = rnd() < 0.5 ? 'tent' : 'tent-ridge';
    const tone = Math.floor(rnd() * 4);
    f.way([0, -34], [0, 30], 3, false);
    // ---- the commander's pavilion in his colours, his officers' tents either side of it
    f.put('pavilion', 0, -44, 'u', { tone: 4 + army });
    for (const u of [-11, 11]) f.put('tent-ridge', u, -44, 'v', { tone });
    // ---- the men's tents: in rows, either side of the lane
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++)
        for (const hand of [-1, 1]) {
          const one = rnd() < 0.9 ? kind : kind === 'tent' ? 'tent-ridge' : 'tent';
          const cloth = rnd() < 0.85 ? tone : Math.floor(rnd() * 4);
          const u = hand * (7 + c * 7) + (rnd() - 0.5);
          const v = -30 + r * 8.5 + (rnd() - 0.5);
          // (a gap here and there: a tent struck, a fire)
          if (rnd() < 0.06) continue;
          f.put(one, u, v, 'u', { tone: cloth, rot: f.turn + Math.PI / 2 + (rnd() - 0.5) * 0.3 });
        }
    // ---- at the back: the horse lines and the wagons
    f.plot('paddock', -30, -64, 38, 20);
    f.plot('paddock', 30, -64, 38, 20);
    f.plot('yard', 0, -64, 16, 14);
    // ---- before the camp: a line of stakes, a gap where the lane comes out
    for (const u of [-27, 27]) f.set('wall', u, 38, 'u', { w: 42, d: 1, storeys: 1, cover: 'shingle', tone: 1 });
    const back = f.at(0, -82);
    if (env.inPlace(...back) && !env.wetAt(...back)) gates.push(back);
  });
  if (w.made.filter((b) => b.kind === 'tent' || b.kind === 'tent-ridge').length < 20) return null;
  // (the field itself, from one line of stakes to the other, is open ground: see openGroundOf)
  const rM = sep / 2 + 130;
  return { streets: w.streets, buildings: w.made, plots: w.plots, economy: eco, form: 'cluster', fields: { x: cx, y: cy, rM, turn: axis, innerM: rM }, gates: gates.length ? gates : undefined };
}
