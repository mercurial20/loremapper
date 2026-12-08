import { describe, expect, it } from 'vitest';
import type { Building } from './buildings';
import { nearestOnRoad, onRoad, overlaps, type RoadLine } from './buildingRules';
import { planOf } from './plots';
import { lineOf, planFields, planVillage, type VillageEnv } from './village';

/*
 * A village is planned from the lie of the land: a street that keeps to level ground and stops
 * at water, lanes off it, houses in rows that stand nowhere they may not.
 */

const s = { mx: 244, my: 244 };
/** Metres east and south of the village's middle, of a point of the world. */
const m = (x: number, y: number): [number, number] => [(x - 500) * s.mx, (y - 500) * s.my];

function env(over: Partial<VillageEnv> = {}): VillageEnv {
  let n = 0;
  return {
    centre: [500, 500],
    scale: s,
    seed: 'village-1',
    groundAt: () => 100,
    wetAt: () => false,
    inPlace: (x, y) => Math.abs(m(x, y)[0]) < 900 && Math.abs(m(x, y)[1]) < 900,
    roads: [],
    buildings: [],
    newId: () => `id-${n++}`,
    // (a street village, unless a test asks for another form or for the form the ground asks for)
    form: 'street',
    ...over,
  };
}

const clean = (bs: Building[], roads: RoadLine[]) => {
  let bad = 0;
  for (let i = 0; i < bs.length; i++) {
    for (let j = i + 1; j < bs.length; j++) if (overlaps(bs[i], bs[j], s)) bad++;
    if (onRoad(bs[i], roads, s)) bad++;
  }
  return bad;
};

describe('a village planned', () => {
  it('on level ground: a main street of a few hundred metres, lanes off it, some forty houses and a larger one, none into another or on a street', () => {
    const plan = planVillage(env())!;
    expect(plan).not.toBeNull();
    const main = plan.streets.filter((st) => st.main);
    expect(main.length).toBe(1);
    expect(plan.streets.length).toBeGreaterThanOrEqual(2);
    const first = main[0].points[0];
    const last = main[0].points[main[0].points.length - 1];
    const span = Math.hypot(m(...last)[0] - m(...first)[0], m(...last)[1] - m(...first)[1]);
    expect(span).toBeGreaterThan(150);
    expect(span).toBeLessThan(340);
    expect(plan.buildings.length).toBeGreaterThan(25);
    expect(plan.buildings.length).toBeLessThan(90);
    expect(plan.buildings.filter((b) => b.kind === 'church').length).toBe(1);
    // (one roofing to the village, in three tones of it at most)
    const houses = plan.buildings.filter((b) => b.kind !== 'church' && b.kind !== 'mill');
    expect(new Set(houses.map((b) => b.cover)).size).toBe(1);
    expect(new Set(houses.map((b) => b.tone)).size).toBeLessThanOrEqual(3);
    const lines: RoadLine[] = plan.streets.map((st) => lineOf(st, s));
    expect(clean(plan.buildings, lines)).toBe(0);
    // (half the houses and more have a plot of their own behind them (not those with a lane or another row at their backs), none into another plot)
    const own = plan.plots.filter((p) => p.house);
    expect(own.length).toBeGreaterThan(houses.length * 0.4);
    for (const p of own) expect(plan.buildings.some((b) => b.id === p.house)).toBe(true);
    // (and the village has its common fields in strips, a green, a smithy and an inn)
    const strips = planFields(env(), plan, lines).strips;
    const all = [...plan.plots, ...strips];
    let into = 0;
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) if (overlaps(planOf(all[i]), planOf(all[j]), s, 0)) into++;
    expect(into).toBe(0);
    expect(new Set(own.map((p) => p.use)).size).toBeGreaterThan(1);
    expect(strips.length).toBeGreaterThan(40);
    expect(strips.every((p) => p.use === 'strip' && p.w >= 40 && p.w <= 320 && p.d > 10 && p.d < 30)).toBe(true);
    // (the furlongs are not of one size: strips broad in one and narrow in the next, long in one and short in the next)
    expect(new Set(strips.map((p) => Math.round(p.d))).size).toBeGreaterThan(4);
    const whole = strips.map((p) => p.w).filter((w) => w > 60);
    expect(Math.max(...whole) - Math.min(...whole)).toBeGreaterThan(100);
    expect(new Set(strips.map((p) => p.crop)).size).toBeGreaterThan(1);
    // (no strip lies on a street)
    expect(strips.some((p) => onRoad(planOf(p), lines, s))).toBe(false);
    expect(plan.plots.filter((p) => p.use === 'green').length).toBeLessThanOrEqual(1);
    expect(plan.buildings.some((b) => b.kind === 'smithy')).toBe(true);
    expect(plan.buildings.some((b) => b.kind === 'inn')).toBe(true);
    // (no strip lies on a house)
    expect(strips.some((p) => plan.buildings.some((b) => overlaps(planOf(p), b, s, 0)))).toBe(false);
    // (the fields reach past the farthest house)
    const far = Math.max(...plan.buildings.map((b) => Math.hypot(...m(b.x, b.y))));
    expect(plan.fields.rM).toBeGreaterThan(Math.min(far, 500));
  });

  it('is the same village for the same seed, another for another', () => {
    const a = planVillage(env())!;
    const b = planVillage(env())!;
    expect(a.buildings.map((x) => [x.x, x.y, x.w])).toEqual(b.buildings.map((x) => [x.x, x.y, x.w]));
    const c = planVillage(env({ seed: 'village-2' }))!;
    expect(c.buildings.map((x) => x.x)).not.toEqual(a.buildings.map((x) => x.x));
  });

  it('on a slope lays its street along the slope, not up it', () => {
    // (ground rising a metre in ten eastwards: the level way runs north to south)
    const plan = planVillage(env({ groundAt: (x) => 100 + m(x, 500)[0] * 0.1 }))!;
    const main = plan.streets.find((st) => st.main)!;
    const a = m(...main.points[0]);
    const b = m(...main.points[main.points.length - 1]);
    expect(Math.abs(b[1] - a[1])).toBeGreaterThan(3 * Math.abs(b[0] - a[0]));
    // (so it climbs little from end to end)
    expect(Math.abs(b[0] - a[0]) * 0.1).toBeLessThan(12);
  });

  it('stops its street at water and stands no house in it', () => {
    // (a river running north to south 60 m east of the middle, 40 m broad; level ground, the street begun eastwards by the seed or not)
    const wetAt = (x: number, y: number) => {
      const [mx] = m(x, y);
      return mx > 60 && mx < 100;
    };
    for (const seed of ['a', 'b', 'c', 'd']) {
      const plan = planVillage(env({ seed, wetAt }));
      if (!plan) continue;
      for (const st of plan.streets) for (const p of st.points) expect(wetAt(...p)).toBe(false);
      for (const b of plan.buildings) expect(wetAt(b.x, b.y)).toBe(false);
    }
  });

  it('takes a road that is there for its main street, and builds along it', () => {
    // (a road running east to west 40 m north of the middle)
    const road: RoadLine = { id: 'old', pts: [[500 - 600 / s.mx, 500 - 40 / s.my], [500 + 600 / s.mx, 500 - 40 / s.my]], halfM: 3 };
    const plan = planVillage(env({ roads: [road] }))!;
    expect(plan.streets.every((st) => !st.main)).toBe(true);
    // (most houses stand by the old road, within its breadth, the step back and a house's depth)
    const by = plan.buildings.filter((b) => nearestOnRoad(road, s, b.x, b.y)!.d < 3 + 1.5 + 2 + 12);
    expect(by.length).toBeGreaterThan(plan.buildings.length * 0.5);
    expect(clean(plan.buildings, [road, ...plan.streets.map((st) => lineOf(st, s))])).toBe(0);
  });

  it('lays its fields only on its own side of water, and cuts a strip where a road crosses it', () => {
    // (a river running east to west 250 m south of the middle, 40 m broad: fields lie north of it alone)
    const wetAt = (x: number, y: number) => {
      const [, my] = m(x, y);
      return my > 250 && my < 290;
    };
    const e = env({ wetAt });
    const plan = planVillage(e)!;
    const lines = plan.streets.map((st) => lineOf(st, s));
    const fields = planFields(e, plan, lines);
    expect(fields.strips.length).toBeGreaterThan(20);
    for (const p of fields.strips) expect(m(p.x, p.y)[1]).toBeLessThan(250);
    expect(fields.reach(500, 500 + 400 / s.my)).toBe(false);
    expect(fields.reach(500, 500 - 300 / s.my)).toBe(plan.fields.rM > 300);
    // (a road over the river joins its banks: with it there are fields beyond)
    const bridge: RoadLine = { id: 'bridge', pts: [[500 + 300 / s.mx, 500 + 100 / s.my], [500 + 300 / s.mx, 500 + 600 / s.my]], halfM: 2.5 };
    const over = planFields(e, plan, [...lines, bridge]);
    expect(over.strips.some((p) => m(p.x, p.y)[1] > 290)).toBe(true);
    // (a road led across the fields after the village was planned: no strip lies on it, and the fields are not fewer for it but cut)
    const road: RoadLine = { id: 'new', pts: [[500 - 700 / s.mx, 500 - 330 / s.my], [500 + 700 / s.mx, 500 - 180 / s.my]], halfM: 2.5 };
    const cut = planFields(e, plan, [...lines, road]);
    expect(cut.strips.some((p) => onRoad(planOf(p), [road], s))).toBe(false);
    expect(cut.strips.length).toBeGreaterThanOrEqual(fields.strips.length - 6);
    expect(cut.strips.some((p) => p.w < 200)).toBe(true);
  });

  it('lives by what lies about it: the forest, the steppe, fertile land, a lake', () => {
    const land = (over: Record<string, number>) => ({ grass: 0, forest: 0, farm: 0, desert: 0, swamp: 0, snow: 0, rock: 0, steppe: 0, ...over });
    const about = (over: Record<string, number>, stillM = Infinity) => ({ land: land(over), wet: 0, riverM: Infinity, stillM, slope: 0.01, reliefM: 5 });
    const uses = (e: VillageEnv) => {
      const plan = planVillage(e)!;
      const count: Record<string, number> = {};
      for (const p of plan.plots) count[p.use] = (count[p.use] ?? 0) + 1;
      return { plan, count, kinds: new Set(plan.buildings.map((b) => b.kind)), strips: planFields(e, plan, plan.streets.map((st) => lineOf(st, s))).strips };
    };
    // (in the forest: woodyards, bees, hunters' lodges, charcoal; few fields)
    const wood = uses(env({ about: about({ forest: 1 }) }));
    expect((wood.count.woodyard ?? 0) + (wood.count.apiary ?? 0) + (wood.count.racks ?? 0)).toBeGreaterThan((wood.count.garden ?? 0) * 0.8);
    expect(wood.kinds.has('lodge')).toBe(true);
    expect(wood.kinds.has('kiln')).toBe(true);
    expect(wood.plan.economy.forest).toBe(1);
    // (on the steppe: pens before gardens, paddocks with their byres, grain and hay)
    const steppe = uses(env({ about: about({ steppe: 1 }) }));
    expect(steppe.count.pen).toBeGreaterThan(steppe.count.garden ?? 0);
    expect(steppe.count.paddock).toBeGreaterThan(0);
    expect(steppe.kinds.has('byre')).toBe(true);
    expect(steppe.kinds.has('lodge')).toBe(false);
    expect(steppe.strips.some((p) => p.crop === 5)).toBe(true);
    // (on fertile land: gardens and orchards before pens, a granary, all its round under the plough)
    const rich = uses(env({ about: about({ farm: 1 }) }));
    expect((rich.count.garden ?? 0) + (rich.count.orchard ?? 0)).toBeGreaterThan(3 * (rich.count.pen ?? 0));
    expect(rich.kinds.has('granary')).toBe(true);
    expect(rich.kinds.has('windmill')).toBe(true);
    expect(rich.strips.length).toBeGreaterThan(1.6 * wood.strips.length);
    expect(rich.plan.fields.rM).toBeGreaterThan(wood.plan.fields.rM);
    // (by a lake: boathouses on the shore with their jetties out over the water)
    const wetAt = (x: number, y: number) => m(x, y)[1] > 140;
    const lake = uses(env({ about: about({ grass: 1 }, 140), wetAt }));
    expect(lake.kinds.has('boathouse')).toBe(true);
    expect(lake.count.jetty).toBeGreaterThan(0);
    for (const b of lake.plan.buildings) expect(wetAt(b.x, b.y)).toBe(false);
  });

  it('takes the form its ground asks for: along the water, over a river, a row in the forest, a green on ploughland', () => {
    const land = (over: Record<string, number>) => ({ grass: 0, forest: 0, farm: 0, desert: 0, swamp: 0, snow: 0, rock: 0, steppe: 0, ...over });
    const about = (over: Record<string, number>) => ({ land: land(over), wet: 0, riverM: Infinity, stillM: Infinity, slope: 0.01, reliefM: 5 });
    const off = (p: [number, number]) => m(...p);
    // ---- by a lake (all the south is water from 150 m): the main street runs along the shore, keeping its distance
    const lake = (x: number, y: number) => m(x, y)[1] > 150;
    const shore = planVillage(env({ form: undefined, wetAt: lake, about: about({ grass: 1 }) }))!;
    expect(shore.form).toBe('waterside');
    const main = shore.streets.find((st) => st.main)!;
    const ys = main.points.map((p) => off(p)[1]);
    const xs = main.points.map((p) => off(p)[0]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(150);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(60);
    for (const y of ys) expect(150 - y).toBeGreaterThan(35);
    expect(Math.min(...ys.map((y) => 150 - y))).toBeLessThan(110);
    // ---- by a river 40 m broad with a cliff behind (no room on this bank): on both banks, a street over the water between
    const river = (x: number, y: number) => m(x, y)[1] > 90 && m(x, y)[1] < 130;
    const cliff = (x: number, y: number) => 100 + Math.max(0, -60 - m(x, y)[1]) * 0.5;
    const both = planVillage(env({ form: undefined, wetAt: river, groundAt: cliff, about: about({ grass: 1 }) }))!;
    expect(both.form).toBe('banks');
    const north = both.buildings.filter((b) => m(b.x, b.y)[1] < 90).length;
    const south = both.buildings.filter((b) => m(b.x, b.y)[1] > 130).length;
    expect(north).toBeGreaterThan(5);
    expect(south).toBeGreaterThan(5);
    for (const b of both.buildings) expect(river(b.x, b.y)).toBe(false);
    // (a street crosses the river: the bridge)
    expect(both.streets.some((st) => st.points.some((p) => off(p)[1] < 90) && st.points.some((p) => off(p)[1] > 130))).toBe(true);
    // ---- in the forest: one long street, farms far apart, each with its own long strip behind it
    const row = planVillage(env({ form: 'row', about: about({ forest: 1 }) }))!;
    expect(row.streets.length).toBe(1);
    const hufen = row.plots.filter((p) => p.use === 'strip' && p.house);
    expect(hufen.length).toBeGreaterThan(8);
    expect(Math.max(...hufen.map((p) => p.d))).toBeGreaterThan(140);
    const street = planVillage(env({ about: about({ forest: 1 }) }))!;
    expect(row.buildings.length).toBeLessThan(street.buildings.length);
    // ---- on ploughland: two rows across a green, the church on it
    const green = planVillage(env({ form: 'green', about: about({ farm: 1 }) }))!;
    const lot = green.plots.find((p) => p.use === 'green')!;
    expect(lot.w).toBeGreaterThan(100);
    const church = green.buildings.find((b) => b.kind === 'church')!;
    expect(Math.hypot(...m(church.x, church.y).map((v, i) => v - m(lot.x, lot.y)[i]))).toBeLessThan(5);
    expect(green.buildings.filter((b) => b.kind !== 'church' && overlaps(b, planOf(lot), s, 0)).length).toBe(0);
    expect(green.buildings.length).toBeGreaterThan(20);
    // ---- herding country: farmsteads far apart
    const farms = planVillage(env({ form: 'hamlets', about: about({ steppe: 1 }) }))!;
    expect(farms.buildings.length).toBeLessThan(45);
    expect(farms.buildings.length).toBeGreaterThan(6);
  });

  it('at the door of a lake or the sea is a fishing village: its street close along the shore, a boat to every few houses, a pier with its smokehouse, no garden down to the water, fewer fields, no water mill', () => {
    const land = { grass: 1, forest: 0, farm: 0, desert: 0, swamp: 0, snow: 0, rock: 0, steppe: 0 };
    const sea = (x: number, y: number) => m(x, y)[1] > 150;
    const e = env({ form: undefined, wetAt: sea, about: { land, wet: 0, riverM: Infinity, stillM: 150, slope: 0.01, reliefM: 5 } });
    const plan = planVillage(e)!;
    expect(plan.form).toBe('waterside');
    expect(plan.economy.fishing).toBe(1);
    const back = (p: { x: number; y: number }) => 150 - m(p.x, p.y)[1];
    // (the street: 30 to 60 m from the water all its length)
    const main = plan.streets.find((st) => st.main)!;
    for (const p of main.points) {
      expect(150 - m(...p)[1]).toBeGreaterThan(30);
      expect(150 - m(...p)[1]).toBeLessThan(60);
    }
    // (boats: a boathouse to every five houses or so, four at the least, each end on to the water with a jetty over it)
    const boats = plan.buildings.filter((b) => b.kind === 'boathouse');
    const houses = plan.buildings.filter((b) => !b.kind || b.kind.startsWith('house'));
    expect(boats.length).toBeGreaterThanOrEqual(Math.min(4, Math.round(houses.length / 5)));
    expect(boats.length).toBeGreaterThanOrEqual(4);
    for (const b of boats) {
      expect(back(b)).toBeLessThan(14);
      expect(Math.abs(Math.sin(b.rot))).toBeGreaterThan(0.95);
    }
    // (the pier: the longest jetty, out over the water; a smokehouse by its foot)
    const jetties = plan.plots.filter((p) => p.use === 'jetty');
    expect(jetties.length).toBeGreaterThanOrEqual(boats.length + 1);
    const pier = jetties.slice().sort((a, b) => b.w - a.w)[0];
    expect(pier.w).toBeGreaterThanOrEqual(36);
    expect(back(pier)).toBeLessThan(0);
    const smoke = plan.buildings.find((b) => b.kind === 'smokehouse')!;
    expect(smoke).toBeTruthy();
    expect(Math.hypot((smoke.x - pier.x) * s.mx, (smoke.y - pier.y) * s.my)).toBeLessThan(40);
    // (the shore is the boats\u2019: no garden, orchard or pen within 10 m of the water)
    for (const p of plan.plots) if (p.use === 'garden' || p.use === 'orchard' || p.use === 'pen') expect(back(p) - p.d / 2).toBeGreaterThan(10);
    // (a wheel is not turned by a lake)
    expect(plan.buildings.some((b) => b.kind === 'mill')).toBe(false);
    for (const b of plan.buildings) expect(sea(b.x, b.y)).toBe(false);
    // (it ploughs less than the same village inland would)
    const inland = planVillage(env({ form: undefined, about: { land, wet: 0, riverM: Infinity, stillM: Infinity, slope: 0.01, reliefM: 5 } }))!;
    expect(plan.economy.arable).toBeLessThan(inland.economy.arable);
    expect(plan.fields.rM).toBeLessThan(inland.fields.rM);
  });

  it('is not planned in water, or where there is no room', () => {
    expect(planVillage(env({ wetAt: () => true }))).toBeNull();
    expect(planVillage(env({ inPlace: (x, y) => Math.hypot(...m(x, y)) < 30 }))).toBeNull();
  });
});

describe('how broad water is', () => {
  it('is told to its far shore, past the rocks and islets off the near one', async () => {
    const { breadth } = await import('./villageStreets');
    const e = { scale: s } as VillageEnv;
    // (water east of x = 0 m; an islet 16 m broad 40 m out, the far shore 300 m out)
    const water = (islet: boolean) => ({ ...e, wetAt: (x: number) => { const m = x * s.mx; return m > 0 && !(islet && m > 40 && m < 56) && m < 300; } }) as VillageEnv;
    expect(breadth(water(false), 0, 0, 0, 0, 400)).toBe(304);
    expect(breadth(water(true), 0, 0, 0, 0, 400)).toBe(304);
    // (broader than it is asked about: broad)
    expect(breadth(water(true), 0, 0, 0, 0, 240)).toBe(Infinity);
    // (a bar of dry ground 40 m broad is a far shore)
    const bar = { ...e, wetAt: (x: number) => { const m = x * s.mx; return m > 0 && !(m > 40 && m < 80); } } as VillageEnv;
    expect(breadth(bar, 0, 0, 0, 0, 400)).toBe(48);
  });
});
