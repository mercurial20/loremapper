import { BUILDING_MAX_M, isFence, isWall } from '../model/buildings';
import { roadsNear } from '../model/buildingRules';
import { plotsOf } from '../model/plots';
import { snapPlot, type Beside, type Plan } from '../model/plotSnap';
import { useDoc } from '../store/docStore';
import { allBuildings, roadLines, scaleAt } from './buildings';
import { editor } from './Editor';

/*
 * A yard, a garden or a field laid by hand on a world's map is drawn to what it comes near: to a
 * house's wall, to the plot beside it, to the road's edge (see model/plotSnap.ts). A drawn map
 * does the same by the same rules (see editor/drawn/build.ts).
 */

/** How near a plot's side must be to what it is drawn to: so many pixels on the screen, no less and no more than so many metres. */
const REACH_PX = 12;
const REACH_M = [1.5, 8];

/** A plot as it would lie at its place: against what it comes near. `but`: the plot being moved, not in its own way. */
export function fittedPlot<T extends Plan>(plot: T, but?: string): T {
  const s = scaleAt(plot.y);
  const reach = Math.min(REACH_M[1], Math.max(REACH_M[0], (REACH_PX * s.my) / editor.zoom));
  const far = Math.hypot(plot.w, plot.d) / 2 + reach;
  const near = (o: Plan, r: number) => Math.hypot((o.x - plot.x) * s.mx, (o.y - plot.y) * s.my) < far + r;
  const beside: Beside[] = allBuildings()
    .filter((b) => near(b, BUILDING_MAX_M / 2) && !isWall(b) && !isFence(b))
    .map((b) => ({ x: b.x, y: b.y, w: b.w, d: b.d, rot: b.rot, stands: true }));
  for (const a of Object.values(useDoc.getState().doc.areas)) for (const q of Object.values(plotsOf(a))) if (q.id !== but && near(q, Math.hypot(q.w, q.d) / 2)) beside.push(q);
  const roads = roadLines();
  return snapPlot(plot, beside, roadsNear(roads, s, plot.x, plot.y, far + 20).map((i) => roads[i]), s, reach);
}
