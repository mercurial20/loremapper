import { nearestOnRoad, onRoad, overlaps, runOf } from './buildingRules';
import { groundUnder, kindOf, type Building } from './buildings';
import { planNomads } from './nomads';
import { isStead, planStead, type SettlementKind } from './steads';
import { dress } from './styles';
import { planTown } from './town';
import { fieldsReachM, planVillage, type VillagePlan } from './village';
import { roundOf } from './territory';
import { lineOf, type VillageEnv } from './villageStreets';

/**
 * A settlement's plan, whatever it is: a village (see village.ts), a town (town.ts) or what
 * stands alone (steads.ts), or a herding people's camp in the place of either (nomads.ts), laid out by its planner and then dressed as the people whose it is
 * builds and prays (see styles.ts). Null: there was no room for it.
 */
export function planSettlement(what: SettlementKind, env: VillageEnv): VillagePlan | null {
  // (a herding people pitches a camp where another builds a village or a town: see nomads.ts)
  const camp = env.style?.culture === 'nomad' && !isStead(what);
  const plan = camp ? planNomads(env, what === 'town') : isStead(what) ? planStead(what, env) : what === 'town' ? planTown(env) : planVillage(env);
  if (!plan) return null;
  // (a coast's people marks its harbour: a light on the point)
  if (env.style?.culture === 'coast' && !isStead(what)) {
    const light = lighthouse(env, plan);
    if (light) plan.buildings.push(light);
  }
  if (env.drawn) plan.fields = drawnRound(env, plan);
  if (what === 'town' && !camp) farmsteads(env, plan);
  dress(plan.buildings, env.style, runOf(env.seed + '-dress'));
  if (!camp && !isStead(what)) unfinished(env, plan, what === 'town');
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
const FARMSTEADS = { town: 4, city: 7, metropolis: 10 };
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
function farmsteads(env: VillageEnv, plan: VillagePlan): void {
  const f = plan.fields;
  const s = env.scale;
  const farM = (x: number, y: number) => Math.hypot((x - f.x) * s.mx, (y - f.y) * s.my);
  let reach = 0;
  for (const b of plan.buildings) reach = Math.max(reach, farM(b.x, b.y));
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
  for (let k = 0; k < (boxes.length ? Math.min(count, boxes.length) : count); k++)
    for (let tries = 0; tries < 10; tries++) {
      const [x, y] = tryAt(k, tries);
      if (!mayBe(x, y) || env.wetAt(x, y) || built?.(x, y)) continue;
      if (sites.some((p) => Math.hypot((p[0] - x) * s.mx, (p[1] - y) * s.my) < FARM_APART_M)) continue;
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
