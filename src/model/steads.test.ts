import { describe, expect, it } from 'vitest';
import type { Building } from './buildings';
import { nearestOnRoad, onRoad, overlaps, type RoadLine } from './buildingRules';
import { planOf } from './plots';
import { openGroundOf, planStead, steadOf } from './steads';
import { lineOf, planFields, type VillageEnv, type VillagePlan } from './village';

/*
 * What stands alone is planned as such places were laid out: a farm about its yard, a fort a
 * walled rectangle with a street from gate to gate, a castle on the height with a hamlet at its
 * foot, an abbey within its precinct with the church lying east and west, two armies' camps
 * across a field.
 */

const s = { mx: 244, my: 244 };
/** Metres east and south of the middle, of a point of the world. */
const m = (x: number, y: number): [number, number] => [(x - 500) * s.mx, (y - 500) * s.my];
const far = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot((a.x - b.x) * s.mx, (a.y - b.y) * s.my);

function env(over: Partial<VillageEnv> = {}): VillageEnv {
  let n = 0;
  return {
    centre: [500, 500],
    scale: s,
    seed: 'stead-1',
    groundAt: () => 100,
    wetAt: () => false,
    inPlace: (x, y) => Math.abs(m(x, y)[0]) < 900 && Math.abs(m(x, y)[1]) < 900,
    roads: [],
    buildings: [],
    newId: () => `id-${n++}`,
    ...over,
  };
}

/** What a wall is built of: its lengths meet at a bare corner, and a street goes through its gatehouse. */
const ofWall = (b: Building) => b.kind === 'wall' || b.kind === 'gatehouse';
/** How many buildings stand into one another or on a street, the wall's own pieces let be. */
function wrong(plan: VillagePlan): number {
  const roads: RoadLine[] = plan.streets.map((st) => lineOf(st, s));
  const bs = plan.buildings;
  let bad = 0;
  for (let i = 0; i < bs.length; i++) {
    for (let j = i + 1; j < bs.length; j++) {
      // (lengths of wall meet at a bare corner; and a round tower is asked about as the square about it, which a wall coming to it aslant may touch)
      const walls = [bs[i], bs[j]].filter((b) => b.kind === 'wall').length;
      if (walls === 2 || (walls === 1 && (bs[i].figure === 'round' || bs[j].figure === 'round'))) continue;
      if (overlaps(bs[i], bs[j], s, 0.5)) bad++;
    }
    if (!ofWall(bs[i]) && onRoad(bs[i], roads, s)) bad++;
  }
  return bad;
}
const count = (plan: VillagePlan, ...kinds: string[]) => plan.buildings.filter((b) => kinds.includes(b.kind ?? '')).length;
const strips = (e: VillageEnv, plan: VillagePlan) => planFields(e, plan, plan.streets.map((st) => lineOf(st, s))).strips;

describe('a farm planned', () => {
  it('is a house with its barn and byre about a yard, a track out of it, a garden, and its own fields about it', () => {
    const forms = new Set<string>();
    for (let k = 0; k < 12; k++) {
      const e = env({ seed: `farm-${k}`, about: k % 3 === 2 ? { land: { grass: 0.7, steppe: 0.3 }, slope: 0.02, stillM: 5000, riverM: 5000, wet: 0, reliefM: 4 } : undefined });
      const plan = planStead('farm', e)!;
      expect(plan).not.toBeNull();
      expect(plan.buildings.length).toBeGreaterThanOrEqual(4);
      expect(plan.buildings.length).toBeLessThanOrEqual(9);
      expect(count(plan, 'farmhouse', 'longhouse')).toBe(1);
      forms.add(count(plan, 'longhouse') ? 'long' : count(plan, 'granary') ? 'court' : 'ell');
      expect(wrong(plan)).toBe(0);
      expect(plan.streets.length).toBe(1);
      expect(plan.plots.some((p) => p.use === 'garden')).toBe(true);
      // (all of it within a stone's throw of the house: a farm, not a hamlet)
      for (const b of plan.buildings) expect(far(b, { x: 500, y: 500 })).toBeLessThan(50);
      expect(steadOf(plan.buildings)?.kind).toBe('farm');
      // (the road to its neighbours begins at the end of its track)
      expect(plan.gates!.length).toBe(1);
      expect(far({ x: plan.gates![0][0], y: plan.gates![0][1] }, { x: 500, y: 500 })).toBeGreaterThan(50);
      const fields = strips(e, plan);
      expect(fields.length).toBeGreaterThan(3);
      for (const q of fields) expect(far(q, { x: 500, y: 500 })).toBeLessThan(360);
      // (they lie about the farm in one piece: some of them begin within a hundred metres of the house)
      expect(fields.some((q) => far(q, { x: 500, y: 500 }) < 130)).toBe(true);
    }
    expect([...forms].sort()).toEqual(['court', 'ell', 'long']);
  });

  it('opens its yard to the road that passes', () => {
    // (a road 120 m to the north, running east and west)
    const road: RoadLine = { id: 'r', pts: Array.from({ length: 41 }, (_, i): [number, number] => [500 + (i - 20) * 0.2, 500 - 120 / s.my]), halfM: 2.5 };
    const plan = planStead('farm', env({ roads: [road] }))!;
    const gate = plan.gates![0];
    expect(nearestOnRoad(road, s, gate[0], gate[1])!.d).toBeLessThan(40);
  });
});

describe('a fort planned', () => {
  it('is a walled rectangle with a gate in each short side and a street through, the garrison within and a few houses without', () => {
    const kinds = new Set<string>();
    for (let k = 0; k < 8; k++) {
      const e = env({ seed: `fort-${k}` });
      const plan = planStead('fort', e)!;
      expect(plan).not.toBeNull();
      expect(count(plan, 'gatehouse')).toBe(2);
      const stone = count(plan, 'roundtower') > 0;
      kinds.add(stone ? 'stone' : 'timber');
      expect(count(plan, 'roundtower', 'tower')).toBe(stone ? 6 : 4);
      expect(count(plan, 'barracks')).toBe(stone ? 4 : 2);
      expect(count(plan, 'hall')).toBe(1);
      expect(count(plan, 'stable')).toBe(1);
      expect(wrong(plan)).toBe(0);
      // (the street goes through both gates)
      const street = lineOf(plan.streets[0], s);
      const gates = plan.buildings.filter((b) => b.kind === 'gatehouse');
      for (const g of gates) expect(nearestOnRoad(street, s, g.x, g.y)!.d).toBeLessThan(1);
      const long = far(gates[0], gates[1]);
      expect(long).toBeGreaterThan(80);
      expect(long).toBeLessThan(115);
      // (the garrison's buildings stand within the wall: between the gates, no farther from the street than the wall is)
      for (const b of plan.buildings.filter((b) => ['barracks', 'hall', 'stable', 'granary', 'smithy'].includes(b.kind ?? ''))) {
        expect(far(b, gates[0]) + far(b, gates[1])).toBeLessThan(long + 28);
      }
      // (the wall is whole: its lengths add up to its round, less its towers and gates)
      const wall = plan.buildings.filter((b) => b.kind === 'wall').reduce((sum, b) => sum + b.w, 0);
      expect(wall).toBeGreaterThan(stone ? 270 : 215);
      // (no fields: a garrison is fed from elsewhere)
      expect(strips(e, plan).length).toBe(0);
      expect(plan.gates!.length).toBe(2);
      expect(steadOf(plan.buildings)?.kind).toBe('fort');
    }
    expect([...kinds].sort()).toEqual(['stone', 'timber']);
  });
});

describe('a castle planned', () => {
  /** A hill 45 m high, its top 60 m east of the middle, falling a metre in twelve. */
  const hill = (x: number, y: number) => 100 + Math.max(0, 45 - Math.hypot(m(x, y)[0] - 60, m(x, y)[1]) / 12);

  it('stands on the height, a curtain wall about its ward, and a hamlet with its fields at its foot', () => {
    for (let k = 0; k < 6; k++) {
      const e = env({ seed: `castle-${k}`, groundAt: hill });
      const plan = planStead('castle', e)!;
      expect(plan).not.toBeNull();
      const castle = plan.buildings.find((b) => b.kind === 'castle')!;
      // (on the top of the hill, not where it was asked for)
      expect(Math.hypot(m(castle.x, castle.y)[0] - 60, m(castle.x, castle.y)[1])).toBeLessThan(40);
      expect(count(plan, 'gatehouse')).toBe(1);
      expect(count(plan, 'roundtower', 'tower')).toBe(7);
      expect(count(plan, 'stable', 'barracks', 'smithy', 'chapel')).toBeGreaterThanOrEqual(3);
      expect(wrong(plan)).toBe(0);
      // (the ward's buildings within the wall: nearer the castle than its gate is)
      const gate = plan.buildings.find((b) => b.kind === 'gatehouse')!;
      for (const b of plan.buildings.filter((b) => ['stable', 'barracks', 'smithy', 'chapel', 'granary', 'well'].includes(b.kind ?? ''))) expect(far(b, castle)).toBeLessThan(far(gate, castle));
      // (the hamlet: houses along the road, below the castle)
      const houses = plan.buildings.filter((b) => far(b, castle) > 110);
      expect(houses.length).toBeGreaterThanOrEqual(4);
      for (const b of houses) expect(hill(castle.x, castle.y) - hill(b.x, b.y)).toBeGreaterThan(6);
      expect(strips(e, plan).length).toBeGreaterThan(5);
      expect(steadOf(plan.buildings)?.kind).toBe('castle');
    }
  });
});

describe('a monastery planned', () => {
  it('has its church lying east and west with the cloister south of it, within a precinct wall whose gate is in the west', () => {
    for (let k = 0; k < 6; k++) {
      const e = env({ seed: `abbey-${k}` });
      const plan = planStead('monastery', e)!;
      expect(plan).not.toBeNull();
      const abbey = plan.buildings.find((b) => b.kind === 'monastery')!;
      // (its length east and west, the church's range on the north: the building is not turned, near enough)
      expect(Math.abs(Math.sin(abbey.rot))).toBeLessThan(0.3);
      expect(Math.cos(abbey.rot)).toBeGreaterThan(0.9);
      const gate = plan.buildings.find((b) => b.kind === 'gatehouse')!;
      expect(count(plan, 'gatehouse')).toBe(1);
      expect(gate.x).toBeLessThan(abbey.x);
      expect(Math.abs(m(gate.x, gate.y)[1])).toBeLessThan(30);
      expect(count(plan, 'hospital', 'hall', 'inn', 'stable', 'brewery', 'bakery', 'granary', 'barn', 'byre', 'smithy', 'well')).toBe(11);
      expect(wrong(plan)).toBe(0);
      // (all of the house within the wall: a precinct of some 150 by 124 m)
      for (const b of plan.buildings.filter((b) => b.kind && !ofWall(b) && b.kind !== 'mill' && !b.kind.startsWith('house') && b.kind !== 'inn' && b.kind !== 'cottage')) expect(far(b, { x: 500, y: 500 })).toBeLessThan(96);
      expect(plan.plots.filter((p) => p.use === 'garden' || p.use === 'orchard' || p.use === 'apiary').length).toBeGreaterThanOrEqual(4);
      // (the home farm's fields lie about the wall, none within it)
      const fields = strips(e, plan);
      expect(fields.length).toBeGreaterThan(8);
      for (const q of fields) expect(Math.max(Math.abs(m(q.x, q.y)[0]), Math.abs(m(q.x, q.y)[1]))).toBeGreaterThan(60);
      expect(steadOf(plan.buildings)?.kind).toBe('monastery');
    }
  });

  it('by a river: has a mill on the water', () => {
    // (a river 40 m broad, 200 m south of the middle)
    const wetAt = (x: number, y: number) => Math.abs(m(x, y)[1] - 220) < 20;
    const plan = planStead('monastery', env({ wetAt }))!;
    expect(count(plan, 'mill')).toBe(1);
  });
});

describe('the camps of two armies planned', () => {
  it('face each other across a field: each its tents in rows, a pavilion, horse lines at the back', () => {
    for (let k = 0; k < 6; k++) {
      const e = env({ seed: `camp-${k}` });
      const plan = planStead('camp', e)!;
      expect(plan).not.toBeNull();
      const lords = plan.buildings.filter((b) => b.kind === 'pavilion');
      expect(lords.length).toBe(2);
      const apart = far(lords[0], lords[1]);
      expect(apart).toBeGreaterThan(560);
      expect(apart).toBeLessThan(790);
      // (each in his own colours)
      expect(lords[0].tone).not.toBe(lords[1].tone);
      const tents = plan.buildings.filter((b) => b.kind === 'tent' || b.kind === 'tent-ridge');
      for (const lord of lords) {
        const own = tents.filter((b) => far(b, lord) < 110);
        expect(own.length).toBeGreaterThan(30);
        expect(own.length).toBeLessThan(110);
        // (his men lie between him and the enemy)
        const other = lords.find((o) => o !== lord)!;
        expect(own.filter((b) => far(b, other) < far(lord, other)).length).toBeGreaterThan(own.length * 0.85);
      }
      expect(plan.plots.filter((p) => p.use === 'paddock').length).toBe(4);
      // (the field between them is kept open: from one camp's stakes to the other's, clear of both)
      const [field] = openGroundOf(plan.buildings, s);
      expect(far(field, { x: 500, y: 500 })).toBeLessThan(30);
      expect(field.w).toBeGreaterThan(380);
      expect(plan.buildings.some((b) => overlaps(planOf(field), b, s, 0))).toBe(false);
      expect(wrong(plan)).toBe(0);
      expect(strips(e, plan).length).toBe(0);
      expect(plan.gates!.length).toBe(2);
      expect(steadOf(plan.buildings)?.kind).toBe('camp');
      // (and its middle is the field between the camps)
      expect(far(steadOf(plan.buildings)!, { x: 500, y: 500 })).toBeLessThan(40);
    }
  });

  it('take the way of the field that has dry ground for both', () => {
    // (water to the east of the middle, from 150 m on)
    const plan = planStead('camp', env({ wetAt: (x) => m(x, 500)[0] > 150 }))!;
    expect(plan).not.toBeNull();
    for (const b of plan.buildings) expect(m(b.x, b.y)[0]).toBeLessThan(150);
  });
});
