import { describe, expect, it } from 'vitest';
import type { Building } from './buildings';
import { onRoad, overlaps, type RoadLine } from './buildingRules';
import { planOf } from './plots';
import { planTown } from './town';
import { lineOf, planFields, type VillageEnv } from './village';

/*
 * A town is planned as a real small market town lies: a square in the middle, streets out of it,
 * houses wall to wall about the square and apart at the edge.
 */

const s = { mx: 244, my: 244 };
const m = (x: number, y: number): [number, number] => [(x - 500) * s.mx, (y - 500) * s.my];
const far = (b: { x: number; y: number }) => Math.hypot(...m(b.x, b.y));

function env(over: Partial<VillageEnv> = {}): VillageEnv {
  let n = 0;
  return {
    centre: [500, 500],
    scale: s,
    seed: 'town-1',
    groundAt: () => 100,
    wetAt: () => false,
    inPlace: (x, y) => Math.abs(m(x, y)[0]) < 1500 && Math.abs(m(x, y)[1]) < 1500,
    roads: [],
    buildings: [],
    newId: () => `id-${n++}`,
    ...over,
  };
}

describe('a town planned', () => {
  it('on level ground: a market square with its hall, the church and the town hall by it, some hundreds of houses, close in the middle and apart at the edge', () => {
    const t0 = Date.now();
    const plan = planTown(env())!;
    const ms = Date.now() - t0;
    expect(plan).not.toBeNull();
    const bs = plan.buildings;
    expect(bs.length).toBeGreaterThan(200);
    expect(bs.length).toBeLessThan(480);
    for (const kind of ['church', 'townhall', 'markethall', 'inn', 'well', 'smithy', 'warehouse']) expect(bs.some((b) => b.kind === kind)).toBe(true);
    // (the square: a quarter of a hectare, nothing on it but its hall and its well)
    const square = plan.plots.find((p) => p.use === 'square')!;
    expect(square.w * square.d).toBeGreaterThan(1800);
    expect(square.w * square.d).toBeLessThan(4200);
    const on = bs.filter((b) => overlaps(b, planOf(square), s, 0));
    expect(on.map((b) => b.kind).sort()).toEqual(['markethall', 'well']);
    // (the church and the town hall stand by it)
    for (const kind of ['church', 'townhall']) expect(far(bs.find((b) => b.kind === kind)!)).toBeLessThan(70);
    // (no building into another or on a street; they may stand wall to wall)
    const lines: RoadLine[] = plan.streets.map((st) => lineOf(st, s));
    let bad = 0;
    for (let i = 0; i < bs.length; i++) {
      for (let j = i + 1; j < bs.length; j++) if (far(bs[i]) - far(bs[j]) < 40 && far(bs[j]) - far(bs[i]) < 40 && overlaps(bs[i], bs[j], s, 0)) bad++;
      if (onRoad(bs[i], lines, s)) bad++;
    }
    expect(bad).toBe(0);
    // (close in the middle: thirty houses to the hectare and more within 100 m of the square's middle; apart at the edge)
    const core = bs.filter((b) => far(b) < 100).length / ((Math.PI * 100 * 100) / 1e4);
    const rim = bs.filter((b) => far(b) > 250).length;
    const rimHa = (Math.PI * (Math.max(...bs.map(far)) ** 2 - 250 * 250)) / 1e4;
    expect(core).toBeGreaterThan(22);
    expect(core).toBeLessThan(60);
    expect(rim / rimHa).toBeLessThan(core / 3);
    // (houses in the middle are of two and three storeys; a plot there is narrow and a few metres deep)
    const town = bs.filter((b) => b.kind === 'townhouse');
    expect(town.length).toBeGreaterThan(40);
    expect(town.every((b) => b.storeys >= 2)).toBe(true);
    const yards = plan.plots.filter((p) => p.use === 'yard');
    expect(yards.length).toBeGreaterThan(40);
    const front = yards.reduce((sum, p) => sum + p.w, 0) / yards.length;
    expect(front).toBeGreaterThan(5);
    expect(front).toBeLessThan(11);
    // (no plot into another, none on a house that is not its own)
    let into = 0;
    for (let i = 0; i < plan.plots.length; i++) for (let j = i + 1; j < plan.plots.length; j++) if (plan.plots[i].use !== 'square' && plan.plots[j].use !== 'square' && overlaps(planOf(plan.plots[i]), planOf(plan.plots[j]), s, 0)) into++;
    expect(into).toBe(0);
    // (streets out of the square, and lanes: a score of them)
    expect(plan.streets.filter((st) => st.main).length).toBeGreaterThanOrEqual(3);
    expect(plan.streets.length).toBeGreaterThan(10);
    // (it has fields about it, beyond its houses)
    const strips = planFields(env(), plan, lines).strips;
    expect(strips.length).toBeGreaterThan(30);
    expect(strips.some((p) => bs.some((b: Building) => overlaps(planOf(p), b, s, 0)))).toBe(false);
    // (planned in a moment)
    expect(ms).toBeLessThan(4000);
  });

  it('is the same town for the same seed, lies along a road that is there, and is not planned in water', () => {
    const a = planTown(env())!;
    const b = planTown(env())!;
    expect(a.buildings.map((x) => [x.x, x.y])).toEqual(b.buildings.map((x) => [x.x, x.y]));
    // (a road running east to west 150 m north of the middle: the square's long side lies along it, and a street reaches it)
    const road: RoadLine = { id: 'old', pts: Array.from({ length: 141 }, (_, i): [number, number] => [500 + (i * 10 - 700) / s.mx, 500 - 150 / s.my]), halfM: 3 };
    const by = planTown(env({ roads: [road] }))!;
    const square = by.plots.find((p) => p.use === 'square')!;
    expect(Math.abs(Math.sin(square.rot))).toBeLessThan(0.05);
    expect(by.streets.some((st) => st.points.some((p) => Math.abs(m(...p)[1] + 150) < 16))).toBe(true);
    expect(by.buildings.some((x) => onRoad(x, [road], s))).toBe(false);
    expect(planTown(env({ wetAt: () => true }))).toBeNull();
  });
});
