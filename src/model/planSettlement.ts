import { Near, nearestOnRoad, onRoad, overlaps, pointAlong, refusal, roadLength, runOf, settleBeside } from './buildingRules';
import { groundUnder, kindOf, toWorld, type Building } from './buildings';
import { campOutside, planNomads } from './nomads';
import { isEncampment, isStead, planStead, type SettlementKind } from './steads';
import { dress, localBuildings } from './styles';
import { planTown } from './town';
import { fieldsReachM, planVillage, type VillagePlan } from './village';
import { roundOf } from './territory';
import { lineOf, type VillageEnv } from './villageStreets';

/**
 * A settlement's plan, whatever it is: a village (see village.ts), a town (town.ts) or what
 * stands alone (steads.ts), an aul or a mobile court (nomads.ts). The people and faith
 * of a settled place determine its buildings (styles.ts). Null: there was no room for it.
 */
export function planSettlement(what: SettlementKind, env: VillageEnv, progress?: (streets: VillagePlan['streets'], buildings: Building[]) => void): VillagePlan | null {
  if (isEncampment(what)) return planNomads(env, what === 'orda');
  const plan = isStead(what) ? planStead(what, env) : what === 'town' ? planTown(env, progress) : planVillage(env);
  if (!plan) return null;
  progress?.(plan.streets, plan.buildings);
  // (a coast's people marks its harbour: a light on the point)
  if (env.style?.culture === 'coast' && !isStead(what)) {
    const light = lighthouse(env, plan);
    if (light) plan.buildings.push(light);
  }
  if (env.drawn) plan.fields = drawnRound(env, plan);
  if (what === 'town' && env.country === false) {
    // (the town alone: its fields' round no farther than its own edge, so none are laid)
    plan.fields = { ...plan.fields, rM: plan.fields.innerM ?? 0 };
  } else if (what === 'town') {
    // (what the town's own buildings reach, before its country is added: its granges stand just past it)
    const own = plan.buildings.slice();
    hamlets(env, plan);
    farmsteads(env, plan, own);
    granges(env, plan, own);
  }
  dress(plan.buildings, env.style, runOf(env.seed + '-dress'));
  if (!isStead(what)) unfinished(env, plan, what === 'town');
  if (env.style && !isStead(what)) localBuildings(plan.buildings, env.style.culture, runOf(env.seed + '-local'));
  if (what === 'town' && env.outskirts && env.style?.culture === 'nomad') campOutside(env, plan);
  return plan;
}

/**
 * How many of a settlement's plain houses are not whole, as shares of them: one being built, more of them at its edge
 * than in its midst (a place grows at its edge); a ruin, burnt or fallen and not yet built again; and, in a town, a lot
 * left empty in a row, where a house stood and none stands. A village has a ruin or a house in building at times, and
 * no empty lots to tell: its houses stand apart.
 */
const SITES_SHARE = { middle: 0.008, edge: 0.04 };
const RUINS_SHARE = 0.007;
const EMPTY_SHARE = 0.015;

/**
 * No settlement is finished: of a street's houses one is being built, one has burnt and stands a ruin, and in a town a
 * lot here and there lies empty between two houses. A plain house only is so: what a settlement has one of, its church,
 * its inn, its smithy, stands whole. An empty lot's house is not built, and the ground behind it is left as it lies.
 */
function unfinished(env: VillageEnv, plan: VillagePlan, town: boolean): void {
  const rnd = runOf(env.seed + '-unfinished');
  const s = env.scale;
  const f = plan.fields;
  const farM = (b: { x: number; y: number }) => Math.hypot((b.x - f.x) * s.mx, (b.y - f.y) * s.my);
  const plain = (b: { kind?: string }) => !b.kind || b.kind.startsWith('house') || b.kind.startsWith('townhouse') || b.kind === 'cottage';
  // (how far out its edge is: where nine in ten of its houses stand nearer; a farm out in the fields is not its edge)
  const fars = plan.buildings.filter(plain).map(farM).sort((a, b) => a - b);
  const reach = Math.max(1, fars[Math.floor(fars.length * 0.9)] ?? 1);
  const empty = new Set<string>();
  for (const b of plan.buildings) {
    if (!plain(b)) continue;
    const out = Math.min(1, farM(b) / reach);
    const chance = rnd();
    const sites = SITES_SHARE.middle + (SITES_SHARE.edge - SITES_SHARE.middle) * out * out;
    if (chance < sites) b.state = 'site';
    else if (chance < sites + RUINS_SHARE) b.state = 'ruin';
    else if (town && chance < sites + RUINS_SHARE + EMPTY_SHARE) empty.add(b.id);
  }
  if (!empty.size) return;
  plan.buildings = plan.buildings.filter((b) => !empty.has(b.id));
  plan.plots = plan.plots.filter((p) => !p.house || !empty.has(p.house));
}

/** How many farmsteads stand among a town's fields, by its size. */
const FARMSTEADS = { town: 5, city: 9, metropolis: 14 };
/** A farmstead stands no nearer the town's last house than the first, metres, no nearer the fields' edge than the second, no nearer another than the third; and a track is made from it to a street of the town no farther than the last. */
const FARM_FROM_TOWN_M = 170;
const FARM_FROM_EDGE_M = 90;
const FARM_APART_M = 240;
const FARM_TRACK_MOST_M = 700;
/** Where no street out of the town is so near, the track goes to the nearest road, street or track within this, metres. */
const FARM_TRACK_FAR_M = 2000;

/**
 * The farmsteads among a town's fields. A town's own people plough the fields under its wall,
 * walking out to them; the fields farther off are worked from farms that stand among them, a
 * house with its barn, byre and yard, each by a track to the town (the dispersed farms and
 * granges of a town's country, a few to a town). Each is a farm as one planned alone is (see
 * steads.ts), set in its own part of the round of fields, clear of the others; where the town's
 * fields were drawn by hand, on the ground drawn for them. They are added to the town's plan:
 * the fields are then laid about them.
 */
function farmsteads(env: VillageEnv, plan: VillagePlan, own: Building[]): void {
  const f = plan.fields;
  const s = env.scale;
  const farM = (x: number, y: number) => Math.hypot((x - f.x) * s.mx, (y - f.y) * s.my);
  // (how far the town reaches: its own buildings, not its hamlets')
  let reach = 0;
  for (const b of own) reach = Math.max(reach, farM(b.x, b.y));
  // (where the fields are: outside the town and within their round; drawn ones, wherever their outlines lie within it)
  const drawnFields = env.drawn?.fields ?? [];
  if ((f.innerM ?? 0) >= f.rM && !drawnFields.length) return;
  const from = Math.max(f.innerM ?? 0, reach) + FARM_FROM_TOWN_M;
  const to = f.rM - FARM_FROM_EDGE_M;
  if (to <= from && !drawnFields.length) return;
  const rnd = runOf(env.seed + '-farmsteads');
  const mayBe = env.drawn ? env.drawn.fieldsAt : env.inPlace;
  const built = env.drawn?.parts.length ? env.inPlace : null;
  const lines = plan.streets.map((st) => lineOf(st, s));
  const mains = plan.streets.filter((st) => st.main).map((st) => lineOf(st, s));
  const count = FARMSTEADS[env.size ?? 'town'];
  const turn = rnd() * 2 * Math.PI;
  /** Where the farmstead of a turn may be tried: in its own part of the round of fields; where fields were drawn, in one of their outlines, the largest first (its middle before any other point of it). */
  const boxes = drawnFields
    .map((o) => {
      const box = [Math.min(...o.map((p) => p[0])), Math.min(...o.map((p) => p[1])), Math.max(...o.map((p) => p[0])), Math.max(...o.map((p) => p[1]))];
      return { box, area: (box[2] - box[0]) * (box[3] - box[1]) };
    })
    .sort((a, b) => b.area - a.area)
    .map((o) => o.box);
  const tryAt = (k: number, tries: number): [number, number] => {
    if (boxes.length) {
      const [x0, y0, x1, y1] = boxes[k % boxes.length];
      return tries ? [x0 + rnd() * (x1 - x0), y0 + rnd() * (y1 - y0)] : [(x0 + x1) / 2, (y0 + y1) / 2];
    }
    // (within the round's edge that way: the round is not a circle, see fieldsReachM)
    const a = turn + ((k + 0.15 + 0.7 * rnd()) / count) * 2 * Math.PI;
    const r = from + rnd() * Math.max(0, Math.min(to, fieldsReachM(f, a) - FARM_FROM_EDGE_M) - from);
    return [f.x + (Math.cos(a) * r) / s.mx, f.y + (Math.sin(a) * r) / s.my];
  };
  /** The nearest point of some roads to a point, within `most` metres. */
  const nearestOf = (of: typeof lines, x: number, y: number, most: number): { d: number; x: number; y: number } | null => {
    let best: { d: number; x: number; y: number } | null = null;
    for (const line of of) {
      const n = nearestOnRoad(line, s, x, y, best?.d ?? most);
      if (n && n.d < (best?.d ?? most)) best = n;
    }
    return best;
  };
  const sites: [number, number][] = [];
  // (clear of the hamlets as of each other)
  const hamletsAt = plan.hamlets ?? [];
  for (let k = 0; k < (boxes.length ? Math.min(count, boxes.length) : count); k++)
    for (let tries = 0; tries < 10; tries++) {
      const [x, y] = tryAt(k, tries);
      if (!mayBe(x, y) || env.wetAt(x, y) || built?.(x, y)) continue;
      if (sites.some((p) => Math.hypot((p[0] - x) * s.mx, (p[1] - y) * s.my) < FARM_APART_M) || hamletsAt.some((p) => Math.hypot((p[0] - x) * s.mx, (p[1] - y) * s.my) < HAMLET_APART_M * 0.8)) continue;
      if (plan.buildings.some((b) => Math.hypot((b.x - x) * s.mx, (b.y - y) * s.my) < FARM_FROM_TOWN_M - 40)) continue;
      // (its way out looks to where its track will go: the nearest street out of the town, or the nearest of any)
      const aim = nearestOf(mains, x, y, FARM_TRACK_MOST_M) ?? nearestOf([...lines, ...env.roads], x, y, FARM_TRACK_FAR_M);
      const farm = planStead('farm', { ...env, toward: aim ? [aim.x, aim.y] : [f.x, f.y], centre: [x, y], seed: `${env.seed}-farmstead-${k}`, inPlace: (px, py) => mayBe(px, py) && !built?.(px, py), roads: [...env.roads, ...lines], buildings: [...env.buildings, ...plan.buildings], drawn: undefined, form: undefined, size: undefined });
      if (!farm || farm.buildings.some((b) => onRoad(b, lines, s))) continue;
      // (its track to the town: from its yard's gate to the nearest street out of the town, over dry ground; its own
      // track has reached a road if one passes at hand)
      const gate = farm.gates?.[0] ?? [x, y];
      // (none: to the nearest of any, the town's lanes, the tracks of the farms before it, the roads there already)
      const best = nearestOf(mains, gate[0], gate[1], FARM_TRACK_MOST_M) ?? nearestOf([...lines, ...env.roads], gate[0], gate[1], FARM_TRACK_FAR_M);
      const tracks = farm.streets.slice();
      if (best && best.d > 24) {
        const steps = Math.ceil(best.d / 12);
        let dry = true;
        for (let i = 1; i < steps && dry; i++) dry = !env.wetAt(gate[0] + ((best.x - gate[0]) * i) / steps, gate[1] + ((best.y - gate[1]) * i) / steps);
        if (dry) tracks.push({ id: env.newId(), points: [gate, [(gate[0] + best.x) / 2, (gate[1] + best.y) / 2], [best.x, best.y]], widthM: 3, main: false });
      }
      plan.buildings.push(...farm.buildings);
      plan.plots.push(...farm.plots);
      plan.streets.push(...tracks);
      lines.push(...tracks.map((st) => lineOf(st, s)));
      sites.push([x, y]);
      break;
    }
  if (sites.length) plan.steads = sites;
}

/** How many hamlets of its own stand at the edge of a town's fields, by its size; how far out in the round, as shares of its reach that way; and the least distance from a farmstead or another hamlet, metres. */
const HAMLETS = { town: 1, city: 3, metropolis: 5 };
const HAMLET_AT: [number, number] = [0.72, 0.92];
const HAMLET_APART_M = 420;
/** A hamlet's track goes to the nearest street out of the town within this, metres. */
const HAMLET_TRACK_MOST_M = 1800;

/**
 * The hamlets of a town's country: a town of thousands ate far more than its own people could
 * plough, and the fields about it were worked from villages of their own in it as well as from
 * its farms (the villages of a city's contado, which owed it their grain; the townships about an
 * English borough), each with its track or road to the town's market. Each is a village planned as
 * one alone is (village.ts), set out at the edge of the town's fields, apart from its farmsteads
 * and from each other; the fields are then laid about them, as about the farms.
 */
function hamlets(env: VillageEnv, plan: VillagePlan): void {
  if (env.drawn) return;
  const f = plan.fields;
  const s = env.scale;
  const rnd = runOf(env.seed + '-hamlets');
  const count = HAMLETS[env.size ?? 'town'] - (env.size === undefined && rnd() < 0.5 ? 1 : 0);
  if (count <= 0) return;
  const farM = (x: number, y: number) => Math.hypot((x - f.x) * s.mx, (y - f.y) * s.my);
  const within = (x: number, y: number) => env.inPlace(x, y) && farM(x, y) < f.rM - 40;
  const mains = plan.streets.filter((st) => st.main).map((st) => lineOf(st, s));
  const turn = rnd() * 2 * Math.PI;
  const near = new Near(s);
  let lines = plan.streets.map((st) => lineOf(st, s));
  // Bound the search by both half diagonals including the two metre gap.
  const radius = (b: Building) => Math.hypot(b.w / 2 + 1, b.d / 2 + 1);
  let largest = 0;
  for (const b of plan.buildings) largest = Math.max(largest, radius(b));
  const taken: [number, number][] = [...(plan.steads ?? [])];
  const ours: [number, number][] = [];
  for (let k = 0; k < count; k++)
    for (let tries = 0; tries < 12; tries++) {
      const a = turn + ((k + 0.2 + 0.6 * rnd()) / count) * 2 * Math.PI;
      const r = fieldsReachM(f, a) * (HAMLET_AT[0] + rnd() * (HAMLET_AT[1] - HAMLET_AT[0]));
      const x = f.x + (Math.cos(a) * r) / s.mx;
      const y = f.y + (Math.sin(a) * r) / s.my;
      if (!within(x, y) || env.wetAt(x, y)) continue;
      if ([...taken, ...ours].some((p) => Math.hypot((p[0] - x) * s.mx, (p[1] - y) * s.my) < HAMLET_APART_M)) continue;
      if (plan.buildings.some((b) => Math.hypot((b.x - x) * s.mx, (b.y - y) * s.my) < 160)) continue;
      const village = planVillage({ ...env, centre: [x, y], toward: [f.x, f.y], seed: `${env.seed}-hamlet-${k}`, inPlace: within, roads: [...env.roads, ...lines], buildings: [...env.buildings, ...plan.buildings], drawn: undefined, form: undefined, size: undefined, walls: false, newTown: false });
      if (!village || village.buildings.length < 6 || village.buildings.some((b) => onRoad(b, lines, s) || near.about(b, plan.buildings, largest + radius(b) + 1e-6).some((o) => overlaps(b, o, s, 2)))) continue;
      // (its road to the town: from the end of its streets nearest the town to the nearest street out of it)
      const ends = village.streets.flatMap((st) => [st.points[0], st.points[st.points.length - 1]]);
      const end = ends.reduce((a2, b2) => (farM(...b2) < farM(...a2) ? b2 : a2), ends[0]);
      let best: { d: number; x: number; y: number } | null = null;
      for (const line of mains) {
        const n = nearestOnRoad(line, s, end[0], end[1], best?.d ?? HAMLET_TRACK_MOST_M);
        if (n && n.d < (best?.d ?? HAMLET_TRACK_MOST_M)) best = n;
      }
      const tracks = village.streets.slice();
      if (best && best.d > 24) {
        const steps = Math.ceil(best.d / 12);
        let dry = true;
        for (let i = 1; i < steps && dry; i++) dry = !env.wetAt(end[0] + ((best.x - end[0]) * i) / steps, end[1] + ((best.y - end[1]) * i) / steps);
        if (!dry) continue;
        tracks.push({ id: env.newId(), points: [end, [(end[0] + best.x) / 2, (end[1] + best.y) / 2], [best.x, best.y]], widthM: 4, main: false });
      }
      for (const b of village.buildings) largest = Math.max(largest, radius(b));
      plan.buildings.push(...village.buildings);
      plan.plots.push(...village.plots);
      plan.streets.push(...tracks);
      lines = [...lines, ...tracks.map((st) => lineOf(st, s))];
      ours.push([x, y]);
      break;
    }
  if (ours.length) plan.hamlets = ours;
}

/** How many granges a town has by its size: a yard of its barns and granaries by a street out of it, just past its last house. */
const GRANGES = { town: 1, city: 1, metropolis: 2 };
const GRANGE_BEYOND_M: [number, number] = [25, 120];

/**
 * A town's granges: the barns and granaries its grain was gathered into from its country, the
 * tithe barns of its church and the store barns of its lords and merchants (the great barns of
 * Coggeshall and Great Coxwell, the granges of the abbeys, the city granaries against a hard
 * winter). A yard by a street out of the town just past its last house, where the carts come in
 * from the fields without crossing the town: a great barn along the street, granaries behind it
 * on their staddles, and a smaller barn across the yard.
 */
function granges(env: VillageEnv, plan: VillagePlan, own: Building[]): void {
  if (env.drawn) return;
  const s = env.scale;
  const f = plan.fields;
  const rnd = runOf(env.seed + '-granges');
  const farM = (x: number, y: number) => Math.hypot((x - f.x) * s.mx, (y - f.y) * s.my);
  // (the town's own buildings by 50 m squares: how far a point is from the nearest of them, and whether that one lies nearer the middle)
  const grid = new Map<number, Building[]>();
  const key = (u: number, v: number) => Math.floor(u / 50) * 65536 + Math.floor(v / 50);
  for (const b of own) {
    const k = key(b.x * s.mx, b.y * s.my);
    const list = grid.get(k);
    if (list) list.push(b);
    else grid.set(k, [b]);
  }
  const edgeOf = (x: number, y: number): { d: number; b: Building } | null => {
    let best: { d: number; b: Building } | null = null;
    const u = x * s.mx;
    const v = y * s.my;
    for (let du = -3; du <= 3; du++)
      for (let dv = -3; dv <= 3; dv++)
        for (const b of grid.get(key(u + du * 50, v + dv * 50)) ?? []) {
          const d = Math.hypot(b.x * s.mx - u, b.y * s.my - v);
          if (!best || d < best.d) best = { d, b };
        }
    return best;
  };
  const country = [...(plan.steads ?? []), ...(plan.hamlets ?? [])];
  const lines = plan.streets.map((st) => lineOf(st, s));
  const mains = plan.streets.filter((st) => st.main).map((st) => lineOf(st, s));
  const want = GRANGES[env.size ?? 'town'];
  const made: Building[] = [];
  const free = (b: Building) => env.inPlace(b.x, b.y) && !refusal(b, s, [...plan.buildings, ...made], lines, env.groundAt, env.wetAt, 3);
  // (by the roads out of the town that lead somewhere: its streets, and the tracks to its hamlets and farms)
  const order = [...mains, ...plan.streets.filter((st) => !st.main && st.widthM >= 3).map((st) => lineOf(st, s))].map((line) => ({ line, r: rnd() })).sort((a, b) => a.r - b.r);
  let yards = 0;
  for (const { line: street } of order) {
    if (yards >= want) break;
    const line = street;
    const len = roadLength(line, s);
    // (a point along it just past the town's edge: its nearest house of the town so far off, and nearer the middle than it; clear of the farms and hamlets out in the fields)
    const want0 = GRANGE_BEYOND_M[0] + rnd() * (GRANGE_BEYOND_M[1] - GRANGE_BEYOND_M[0]);
    let at = -1;
    let off = Infinity;
    for (let d = 15; d < len - 15; d += 6) {
      const p = pointAlong(line, s, d);
      if (!p) continue;
      const e = edgeOf(p.x, p.y);
      if (!e || e.d < GRANGE_BEYOND_M[0] || farM(e.b.x, e.b.y) >= farM(p.x, p.y)) continue;
      if (country.some((c) => Math.hypot((c[0] - p.x) * s.mx, (c[1] - p.y) * s.my) < 160)) continue;
      if (Math.abs(e.d - want0) < off) {
        off = Math.abs(e.d - want0);
        at = d;
      }
    }
    if (at < 0) continue;
    const side: 1 | -1 = rnd() < 0.5 ? 1 : -1;
    const barn = settleBeside({ id: env.newId(), x: 0, y: 0, ...kindOf('barn')!.shape, w: 24 + rnd() * 10, d: 10, kind: 'barn', tone: 0 }, line, side, at, s, free, 40);
    if (!barn) continue;
    made.push(barn);
    // (behind the barn, granaries in a row, and across the yard a smaller barn: the yard opens on the street)
    const p = pointAlong(line, s, at)!;
    // (which way is away from the street: the barn's v axis, or against it)
    const [bx, by] = toWorld(barn, s, 0, 1);
    const away = (bx - barn.x) * (barn.x - p.x) * s.mx * s.mx + (by - barn.y) * (barn.y - p.y) * s.my * s.my >= 0 ? 1 : -1;
    const back = (off: number, across: number, kind: string, w?: number) => {
      const [x, y] = toWorld(barn, s, off, across);
      const o: Building = { id: env.newId(), x, y, ...kindOf(kind)!.shape, ...(w ? { w } : {}), rot: barn.rot, kind, tone: 0 };
      if (free(o)) made.push(o);
    };
    const granaries = 2 + Math.floor(rnd() * 3);
    for (let k = 0; k < granaries; k++) back(-barn.w / 2 + 4 + k * 11, away * 18, 'granary');
    if (rnd() < 0.7) back(barn.w / 2 + 12, away * 12, 'barn', 14);
    yards++;
  }
  plan.buildings.push(...made);
}

/** A settlement drawn larger than its planner's round of ground has that round so much beyond its last house, metres; one that keeps its fields outside it, a town: so much, for they begin at its edge. */
const ROUND_BEYOND_M = 200;
const ROUND_BEYOND_TOWN_M = 500;

/**
 * The round of ground of a settlement whose ground was drawn (see model/territory.ts): what its
 * fields are laid out in and its ground painted in (see VillagePlan.fields). Its planner gave a
 * round about its middle, of a size for the settlement it lays out by itself; a drawn one may be
 * far larger, and its fields lie where they were drawn. Fields drawn: the round that holds
 * their outlines and all that is built. Built ground alone drawn: the planner's round, no less
 * than what is built and some way beyond (a settlement that has no fields has none here).
 */
function drawnRound(env: VillageEnv, plan: VillagePlan): VillagePlan['fields'] {
  const s = env.scale;
  const f = plan.fields;
  const built: [number, number][] = [...plan.buildings.map((b): [number, number] => [b.x, b.y]), ...plan.streets.flatMap((st) => st.points)];
  if (env.drawn!.fields.length) {
    const round = roundOf([...env.drawn!.fields.flat(), ...built], s);
    return { x: round.x, y: round.y, rM: round.rM + 40, turn: f.turn };
  }
  let reach = 0;
  for (const p of built) reach = Math.max(reach, Math.hypot((p[0] - f.x) * s.mx, (p[1] - f.y) * s.my));
  const none = f.innerM !== undefined && f.innerM >= f.rM;
  const rM = Math.max(f.rM, reach + (f.innerM !== undefined && !none ? ROUND_BEYOND_TOWN_M : ROUND_BEYOND_M));
  return { ...f, rM, ...(none ? { innerM: rM } : {}) };
}

/** How far about a settlement a point for its light is looked for, metres beyond its last house; and the round about a point that is tried for water, metres. */
const LIGHT_BEYOND_M = 260;
const LIGHT_ROUND_M = 55;

/**
 * A lighthouse for a settlement by still water (a lake, the sea): on the point of land that has
 * the most water about it, a cape or a mole's end, the nearest such to the settlement. Null: it
 * does not lie by still water, or its shore has no point (a straight shore has water on one
 * side only, and a light there marks nothing).
 */
function lighthouse(env: VillageEnv, plan: VillagePlan): Building | null {
  if (!env.about || env.about.stillM > 700) return null;
  const s = env.scale;
  const [cx, cy] = env.centre;
  let reach = 0;
  for (const b of plan.buildings) reach = Math.max(reach, Math.hypot((b.x - cx) * s.mx, (b.y - cy) * s.my));
  const roads = plan.streets.map((st) => lineOf(st, s));
  let best: { b: Building; wet: number; r: number } | null = null;
  for (let r = 40; r <= reach + LIGHT_BEYOND_M; r += 18)
    for (let k = 0; k < 56; k++) {
      const a = (k / 56) * 2 * Math.PI;
      const x = cx + (Math.cos(a) * r) / s.mx;
      const y = cy + (Math.sin(a) * r) / s.my;
      if (!env.inPlace(x, y) || env.wetAt(x, y)) continue;
      let wet = 0;
      for (let j = 0; j < 12; j++) if (env.wetAt(x + (Math.cos((j * Math.PI) / 6) * LIGHT_ROUND_M) / s.mx, y + (Math.sin((j * Math.PI) / 6) * LIGHT_ROUND_M) / s.my)) wet++;
      // (water on more than half its round: a point of land)
      if (wet < 7 || (best && (wet < best.wet || (wet === best.wet && r >= best.r)))) continue;
      const b: Building = { id: env.newId(), x, y, ...kindOf('lighthouse')!.shape, kind: 'lighthouse', tone: 1 };
      if (groundUnder(b, s, env.groundAt).steep || onRoad(b, roads, s) || plan.buildings.some((o) => overlaps(b, o, s, 2))) continue;
      best = { b, wet, r };
    }
  return best?.b ?? null;
}
