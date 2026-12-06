import { runOf } from './buildingRules';
import { isStead, planStead, type SettlementKind } from './steads';
import { dress } from './styles';
import { planTown } from './town';
import { planVillage, type VillagePlan } from './village';
import type { VillageEnv } from './villageStreets';

/**
 * A settlement's plan, whatever it is: a village (see village.ts), a town (town.ts) or what
 * stands alone (steads.ts), laid out by its planner and then dressed as the people whose it is
 * builds and prays (see styles.ts). Null: there was no room for it.
 */
export function planSettlement(what: SettlementKind, env: VillageEnv): VillagePlan | null {
  const plan = isStead(what) ? planStead(what, env) : what === 'town' ? planTown(env) : planVillage(env);
  if (plan) dress(plan.buildings, env.style, runOf(env.seed + '-dress'));
  return plan;
}
