import { evenSpacing } from '../core/math';
import type { Geo } from '../core/geo';
import { curveLengths, riverCurve } from '../model/rivers';
import type { Vec2 } from '../model/types';
import type { MeanderResult } from './meander';
import { RiverSegments, selfCrossing } from './riverSegments';

/**
 * Retain complete abandoned bends. Only their two plugs beside the active channel are cut
 * back; a loop reclaimed through its middle is discarded, never chopped into scraps.
 * Width here includes the map's resolution floor, as in the meander calculation.
 */
export function sourceOxbows(cutoffs: MeanderResult['oxbows'], channel: Vec2[], width: (s: number) => number, geo: Geo, neighbours?: RiverSegments<string>): MeanderResult['oxbows'] {
  const active = new RiverSegments<null>(geo), kept = new RiverSegments<null>(geo);
  const mark = (index: RiverSegments<null>, curve: Vec2[]) => {
    for (let i = 1; i < curve.length; i++) index.add(curve[i - 1], curve[i], null);
  };
  mark(active, riverCurve(channel));
  const out: MeanderResult['oxbows'] = [];
  let widest = 0;
  // Later cutoffs take precedence where several generations occupy the same ground.
  for (const o of cutoffs.slice().reverse()) {
    const w = width(o.along), clearance = 1.3 * w;
    let first = 0, last = o.points.length - 1;
    while (first < last && active.near(o.points[first], clearance)) first++;
    while (last > first && active.near(o.points[last], clearance)) last--;
    let points = evenSpacing(o.points.slice(first, last + 1), w / 2) as Vec2[];
    if (points.length < 3) continue;
    // Round the temporary corners left by a neck cutoff, keeping the two ends fixed.
    for (let pass = 0; pass < 2; pass++) points = points.map((p, i) => i === 0 || i === points.length - 1 ? p : [
      (points[i - 1][0] + 2 * p[0] + points[i + 1][0]) / 4,
      (points[i - 1][1] + 2 * p[1] + points[i + 1][1]) / 4,
    ]);
    const c = riverCurve(points), length = curveLengths(c).at(-1)!;
    const chord = Math.hypot(c.at(-1)![0] - c[0][0], c.at(-1)![1] - c[0][1]);
    // A lake must retain a substantial horseshoe, not a short bracket or an S-shaped scrap.
    if (length < 8 * w || chord > length / 2) continue;
    let turn = 0;
    for (let i = 2; i < c.length; i++) {
      const ax = c[i - 1][0] - c[i - 2][0], ay = c[i - 1][1] - c[i - 2][1];
      const bx = c[i][0] - c[i - 1][0], by = c[i][1] - c[i - 1][1];
      turn += Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
    }
    if (Math.abs(turn) < Math.PI || selfCrossing(c, geo)) continue;
    if (c.some((p, i) => active.near(p, w) || kept.near(p, Math.max(w, widest)) || neighbours?.near(p, w) ||
      (i > 0 && (active.first(c[i - 1], p) || kept.first(c[i - 1], p) || neighbours?.first(c[i - 1], p))))) continue;
    out.push({ points, along: o.along });
    mark(kept, c);
    widest = Math.max(widest, w);
  }
  return out;
}
