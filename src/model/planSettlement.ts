import { onRoad, overlaps, runOf } from './buildingRules';
import { groundUnder, kindOf, type Building } from './buildings';
import { planNomads } from './nomads';
import { isStead, planStead, type SettlementKind } from './steads';
import { dress } from './styles';
import { planTown } from './town';
import { planVillage, type VillagePlan } from './village';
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
  dress(plan.buildings, env.style, runOf(env.seed + '-dress'));
  if (env.drawn) plan.fields = drawnRound(env, plan);
  return plan;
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
