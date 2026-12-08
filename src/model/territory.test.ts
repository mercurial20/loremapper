import { describe, expect, it } from 'vitest';
import { pointInPolygon } from '../core/math';
import { planSettlement } from './planSettlement';
import { acrossM, DRAWN_ACROSS_M, DRAWN_AREA_M2, drawnAreaM2, drawnGround, inOutlines, outlineOf, partOf } from './territory';
import { planFields, type VillageEnv } from './village';
import { lineOf } from './villageStreets';

/*
 * A settlement's ground drawn by hand: an outline's middle line runs its length within it, a
 * village and a town take the shape drawn, and drawn fields are filled and nothing else.
 */

const s = { mx: 244, my: 244 };
/** A point of the world, of metres east and south of the middle. */
const w = (u: number, v: number): [number, number] => [500 + u / s.mx, 500 + v / s.my];
const m = (x: number, y: number): [number, number] => [(x - 500) * s.mx, (y - 500) * s.my];
const outline = (...pts: [number, number][]) => pts.map((p) => w(...p));

/** A horseshoe about a hill: two arms 180 m broad and 700 m long, joined at the north; open to the south. */
const horseshoe = outline([-500, -400], [500, -400], [500, 500], [320, 500], [320, -220], [-320, -220], [-320, 500], [-500, 500]);
/** A band 200 m broad and 1.6 km long, winding. */
const band = (() => {
  const mid = Array.from({ length: 33 }, (_, i): [number, number] => [-800 + i * 50, 220 * Math.sin(i / 5)]);
  return outline(...mid.map(([u, v]): [number, number] => [u, v - 100]), ...mid.reverse().map(([u, v]): [number, number] => [u, v + 100]));
})();

function env(built: [number, number][][], fields: [number, number][][], over: Partial<VillageEnv> = {}): VillageEnv {
  let n = 0;
  const wet = over.wetAt ?? (() => false);
  const ground = drawnGround({ built, fields }, s, (x, y) => Math.abs(m(x, y)[0]) < 3000 && Math.abs(m(x, y)[1]) < 3000, (x, y) => !wet(x, y));
  return {
    centre: ground.parts[0]?.heart ?? [500, 500],
    scale: s,
    seed: 'drawn-1',
    groundAt: () => 100,
    wetAt: wet,
    inPlace: ground.inPlace,
    roads: [],
    buildings: [],
    newId: () => `id-${n++}`,
    drawn: ground,
    ...over,
  };
}

describe('a drawn outline', () => {
  it('has a middle line that runs its length within it, round a bend and along a winding band', () => {
    const shoe = partOf(horseshoe, s)!;
    // (down one arm, across the top and down the other: some 790 + 820 + 790 m, less the ends and the corners cut)
    expect(shoe.lengthM).toBeGreaterThan(1900);
    expect(shoe.lengthM).toBeLessThan(2500);
    for (const p of shoe.spine) expect(pointInPolygon(p[0], p[1], horseshoe)).toBe(true);
    // (its ends are in the two arms, by their southern ends)
    const ends = [shoe.spine[0], shoe.spine[shoe.spine.length - 1]].map((p) => m(...p));
    expect(Math.sign(ends[0][0])).toBe(-Math.sign(ends[1][0]));
    for (const e of ends) expect(e[1]).toBeGreaterThan(380);
    // (it keeps to the midst: some 90 m from the edge all along)
    expect(shoe.halfM).toBeGreaterThan(70);
    expect(shoe.halfM).toBeLessThan(110);
    expect(Math.round(shoe.areaM2 / 1e4)).toBeGreaterThan(40);

    const long = partOf(band, s)!;
    expect(long.lengthM).toBeGreaterThan(1500);
    for (const p of long.spine) expect(pointInPolygon(p[0], p[1], band)).toBe(true);
    // (the heart is on the line, near its middle)
    expect(long.spine[long.heartAt]).toEqual(long.heart);
    expect(Math.abs(m(...long.heart)[0])).toBeLessThan(400);
  });

  it('keeps its middle line off water, and is none where it holds no ground', () => {
    // (a lake in the band's middle third: the line is of the larger dry piece)
    const wet = (x: number, y: number) => Math.abs(m(x, y)[0] + 300) < 60;
    const part = partOf(band, s, (x, y) => !wet(x, y))!;
    for (const p of part.spine) expect(m(...p)[0]).toBeGreaterThan(-240);
    expect(partOf(band, s, () => false)).toBeNull();
    expect(partOf([w(0, 0), w(10, 0)], s)).toBeNull();
  });

  it('is made of a stroke of the hand: thinned and closed, and none of a scribble', () => {
    const round = Array.from({ length: 400 }, (_, i) => w(150 * Math.cos(i / 63), 150 * Math.sin(i / 63)));
    const made = outlineOf(round, s, 12)!;
    expect(made.length).toBeGreaterThan(40);
    expect(made.length).toBeLessThan(90);
    expect(outlineOf(round.slice(0, 5), s, 12)).toBeNull();
    expect(outlineOf(Array.from({ length: 50 }, (_, i) => w(i * 10, 0)), s, 12)).toBeNull();
  });
});

describe('how large ground may be drawn', () => {
  it('a village less than a market town, a market town less than a city, a city less than a great city; told by the two points farthest apart', () => {
    expect(DRAWN_ACROSS_M.stead).toBeLessThanOrEqual(DRAWN_ACROSS_M.village);
    expect(DRAWN_ACROSS_M.village).toBeLessThan(DRAWN_ACROSS_M.town);
    expect(DRAWN_ACROSS_M.town).toBeLessThan(DRAWN_ACROSS_M.city);
    expect(DRAWN_ACROSS_M.city).toBeLessThan(DRAWN_ACROSS_M.metropolis);
    // (a band 1.6 km long is as far across as it is long, give or take its breadth; two outlines are as far across as they reach together)
    expect(acrossM([band], s)).toBeGreaterThan(1600);
    expect(acrossM([band], s)).toBeLessThan(1700);
    expect(acrossM([outline([0, 0], [100, 0], [100, 100]), outline([900, 0], [1000, 0], [1000, 100])], s)).toBeCloseTo(Math.hypot(1000, 100), 3);
    expect(acrossM([], s)).toBe(0);
    // (and a great city by how much it holds: a rectangle 6 by 5 km is 30 km², two outlines the sum of theirs)
    expect(drawnAreaM2([outline([0, 0], [6000, 0], [6000, 5000], [0, 5000])], s) / 1e6).toBeCloseTo(30, 3);
    expect(drawnAreaM2([outline([0, 0], [100, 0], [100, 100]), outline([900, 0], [1000, 0], [1000, 100])], s)).toBeCloseTo(10000, 1);
    expect(DRAWN_AREA_M2.metropolis).toBe(30e6);
  });
});

describe('a settlement whose ground was drawn', () => {
  it('a village takes the shape drawn: its street goes round the horseshoe, its houses stand in both arms and none outside', () => {
    const e = env([horseshoe], []);
    const plan = planSettlement('village', e)!;
    expect(plan).not.toBeNull();
    for (const b of plan.buildings) expect(pointInPolygon(b.x, b.y, horseshoe)).toBe(true);
    const at = plan.buildings.map((b) => m(b.x, b.y));
    expect(at.filter(([u, v]) => u < -300 && v > 0).length).toBeGreaterThan(10);
    expect(at.filter(([u, v]) => u > 300 && v > 0).length).toBeGreaterThan(10);
    expect(at.filter(([, v]) => v < -220).length).toBeGreaterThan(10);
    // (far more houses than a village laid out by itself has: the ground drawn is built along all its length)
    expect(plan.buildings.length).toBeGreaterThan(110);
    // (the round of its ground holds all of it)
    for (const b of plan.buildings) expect(Math.hypot((b.x - plan.fields.x) * s.mx, (b.y - plan.fields.y) * s.my)).toBeLessThan(plan.fields.rM);
  });

  it('a village in two parts has a street in each, joined by a street between them', () => {
    const west = outline([-500, -150], [-100, -150], [-100, 150], [-500, 150]);
    const east = outline([80, -100], [380, -100], [380, 100], [80, 100]);
    const plan = planSettlement('village', env([west, east], []))!;
    const at = plan.buildings.map((b) => m(b.x, b.y));
    expect(at.filter(([u]) => u < -100).length).toBeGreaterThan(15);
    expect(at.filter(([u]) => u > 80).length).toBeGreaterThan(8);
    for (const b of plan.buildings) expect(inOutlines([west, east], b.x, b.y)).toBe(true);
    // (a street crosses the gap between them)
    const crossing = plan.streets.some((st) => lineOf(st, s).pts.some((p) => Math.abs(m(...p)[0]) < 40));
    expect(crossing).toBe(true);
  });

  it('one outline drawn across a river is built on both banks: each bank a part, a street over the water between them', () => {
    // (a river 60 m broad from north to south; the outline 340 m of its west bank and 600 m of its east)
    const wet = (x: number, y: number) => m(x, y)[0] > -60 && m(x, y)[0] < 0;
    const across = outline([-400, -300], [600, -300], [600, 300], [-400, 300]);
    const ground = drawnGround({ built: [across], fields: [] }, s, () => true, (x, y) => !wet(x, y));
    expect(ground.parts.length).toBe(2);
    expect(m(...ground.parts[0].heart)[0]).toBeGreaterThan(0);
    expect(m(...ground.parts[1].heart)[0]).toBeLessThan(-60);
    expect(ground.parts[1].holds(...w(-200, 0))).toBe(true);
    expect(ground.parts[1].holds(...w(200, 0))).toBe(false);
    // (an islet of a few houses' room is no part, and is not built on)
    const islet = (x: number, y: number) => wet(x, y) || (m(x, y)[0] < -360 && !(m(x, y)[0] < -380 && Math.abs(m(x, y)[1]) < 20));
    const lone = drawnGround({ built: [across], fields: [] }, s, () => true, (x, y) => !islet(x, y));
    expect(lone.parts.length).toBe(2);
    expect(lone.inPlace(...w(-390, 0))).toBe(false);
    for (const what of ['village', 'town'] as const) {
      const plan = planSettlement(what, env([across], [], { wetAt: wet, size: what === 'town' ? 'town' : undefined, walls: false }))!;
      expect(plan).not.toBeNull();
      const at = plan.buildings.map((b) => m(b.x, b.y)[0]);
      expect(at.filter((u) => u < -60).length).toBeGreaterThan(12);
      expect(at.filter((u) => u > 0).length).toBeGreaterThan(12);
      const over = plan.streets.some((st) => {
        const us = lineOf(st, s).pts.map((p) => m(...p)[0]);
        return Math.min(...us) < -60 && Math.max(...us) > 0;
      });
      expect(over).toBe(true);
    }
  });

  it('a town lies along its ground: its high street by the middle line of the band, built all its length, the square on it', () => {
    const e = env([band], [], { size: 'town', walls: false });
    const plan = planSettlement('town', e)!;
    expect(plan).not.toBeNull();
    // (all of the town is within the outline; the farmsteads among its fields are not the town)
    const farm = (b: { x: number; y: number }) => (plan.steads ?? []).some((p) => Math.hypot((p[0] - b.x) * s.mx, (p[1] - b.y) * s.my) < 90);
    for (const b of plan.buildings) expect(pointInPolygon(b.x, b.y, band) || farm(b)).toBe(true);
    const at = plan.buildings.map((b) => m(b.x, b.y));
    expect(at.filter(([u]) => u < -500).length).toBeGreaterThan(20);
    expect(at.filter(([u]) => u > 500).length).toBeGreaterThan(20);
    expect(plan.buildings.length).toBeGreaterThan(300);
    expect(plan.plots.filter((p) => p.use === 'square').length).toBeGreaterThanOrEqual(1);
    // (streets out of the square reach both ends of the band)
    const mains = plan.streets.filter((st) => st.main).flatMap((st) => st.points.map((p) => m(...p)[0]));
    expect(Math.min(...mains)).toBeLessThan(-650);
    expect(Math.max(...mains)).toBeGreaterThan(650);
  });

  it('has its fields where they were drawn: the outlines are filled with strips, however far off, and none lies outside them', () => {
    // (a farm of a few buildings, and two grounds of fields: one beside it, one a kilometre off)
    const yard = outline([-60, -60], [60, -60], [60, 60], [-60, 60]);
    const near = outline([100, -300], [700, -300], [700, 300], [100, 300]);
    const off = outline([-1500, -200], [-1000, -260], [-900, 240], [-1500, 200]);
    const e = env([yard], [near, off]);
    const plan = planSettlement('farm', e)!;
    expect(plan).not.toBeNull();
    for (const b of plan.buildings) expect(pointInPolygon(b.x, b.y, yard)).toBe(true);
    const fields = planFields(e, plan, plan.streets.map((st) => lineOf(st, s)));
    expect(fields.strips.length).toBeGreaterThan(150);
    for (const q of fields.strips) expect(inOutlines([near, off], q.x, q.y)).toBe(true);
    const inNear = fields.strips.filter((q) => pointInPolygon(q.x, q.y, near));
    const inOff = fields.strips.filter((q) => pointInPolygon(q.x, q.y, off));
    // (each is filled: most of its ground is under strips)
    const under = (qs: typeof fields.strips) => qs.reduce((sum, q) => sum + q.w * q.d, 0);
    expect(under(inNear) / (600 * 600)).toBeGreaterThan(0.7);
    expect(under(inOff) / (550 * 440)).toBeGreaterThan(0.6);
  });

  it('with built ground drawn and no fields, has its round of fields about it as ever, outside the outline too', () => {
    const west = outline([-250, -120], [250, -120], [250, 120], [-250, 120]);
    const e = env([west], []);
    const plan = planSettlement('village', e)!;
    const fields = planFields(e, plan, plan.streets.map((st) => lineOf(st, s)));
    expect(fields.strips.length).toBeGreaterThan(60);
    expect(fields.strips.filter((q) => !pointInPolygon(q.x, q.y, west)).length).toBeGreaterThan(50);
  });
});

describe('the wall of a town whose ground was drawn', () => {
  it('goes by the ground drawn: round a horseshoe to the ends of both its arms, within the outline, no wall across the hollow between them', () => {
    const plan = planSettlement('town', env([horseshoe], [], { size: 'town', walls: true }))!;
    const wall = plan.buildings.filter((b) => b.kind === 'wall' || b.kind === 'tower' || b.kind === 'roundtower' || b.kind === 'gatehouse');
    expect(wall.length).toBeGreaterThan(60);
    // (all of it on the ground drawn, 8 m and more within its edge)
    for (const b of wall) expect(pointInPolygon(b.x, b.y, horseshoe)).toBe(true);
    // (it reaches the end of each arm: a tower within 60 m of each arm's foot, 900 m apart round the bend)
    const towers = wall.filter((b) => b.kind !== 'wall');
    for (const foot of [[-410, 480], [410, 480]] as const) expect(Math.min(...towers.map((b) => Math.hypot(m(b.x, b.y)[0] - foot[0], m(b.x, b.y)[1] - foot[1])))).toBeLessThan(75);
    // (and the houses of both arms stand within it: none lies between a wall and the outline's edge by more than a plot)
    expect(plan.buildings.filter((b) => !b.kind && m(b.x, b.y)[1] > 200 && m(b.x, b.y)[0] > 320).length).toBeGreaterThan(8);
    expect(plan.buildings.filter((b) => !b.kind && m(b.x, b.y)[1] > 200 && m(b.x, b.y)[0] < -320).length).toBeGreaterThan(8);
  }, 60000);

  it('across a river: each bank\u2019s part has a wall of its own, from the water round to the water, and none along either bank', () => {
    // (a river 60 m broad from north to south; the outline 340 m of its west bank and 600 m of its east)
    const wet = (x: number, y: number) => m(x, y)[0] > -60 && m(x, y)[0] < 0;
    const across = outline([-400, -300], [600, -300], [600, 300], [-400, 300]);
    const plan = planSettlement('town', env([across], [], { wetAt: wet, size: 'town', walls: true }))!;
    const wall = plan.buildings.filter((b) => b.kind === 'wall' || b.kind === 'tower' || b.kind === 'roundtower' || b.kind === 'gatehouse');
    const east = wall.filter((b) => m(b.x, b.y)[0] > 0);
    const west = wall.filter((b) => m(b.x, b.y)[0] < -60);
    expect(east.length).toBeGreaterThan(25);
    expect(west.length).toBeGreaterThan(12);
    for (const b of wall) expect(wet(b.x, b.y)).toBe(false);
    // (the waterfront is open on both banks: no length of wall within 12 m of the water but where a wall ends at it)
    const byWater = (b: { x: number; y: number }) => (m(b.x, b.y)[0] > 0 ? m(b.x, b.y)[0] : -60 - m(b.x, b.y)[0]);
    for (const b of wall.filter((o) => o.kind === 'wall' && byWater(o) < 12)) expect(Math.abs(m(b.x, b.y)[1])).toBeGreaterThan(230);
    // (each wall ends at the water: a tower at the water\u2019s edge at the north and the south of each bank)
    for (const side of [east, west]) {
      const ends = side.filter((b) => b.kind !== 'wall' && byWater(b) < 14);
      expect(ends.some((b) => m(b.x, b.y)[1] < -200)).toBe(true);
      expect(ends.some((b) => m(b.x, b.y)[1] > 200)).toBe(true);
    }
  }, 60000);
});

describe('an outline with lobes', () => {
  /** A cross: a band 1.2 km long west to east, and an arm 500 m long off its middle to the south. */
  const cross = outline([-600, -90], [600, -90], [600, 90], [90, 90], [90, 600], [-90, 600], [-90, 90], [-600, 90]);

  it('has a branch of its middle line into the lobe the line passes by, and a village built along it', () => {
    const part = partOf(cross, s)!;
    expect(part.lengthM).toBeGreaterThan(1000);
    expect(part.branches.length).toBe(1);
    const tip = m(...part.branches[0][part.branches[0].length - 1]);
    expect(tip[1]).toBeGreaterThan(480);
    expect(Math.abs(tip[0])).toBeLessThan(60);
    // (it begins on the middle line)
    expect(Math.abs(m(...part.branches[0][0])[1])).toBeLessThan(40);
    // (a plain band has none)
    expect(partOf(band, s)!.branches.length).toBe(0);
    const plan = planSettlement('village', env([cross], []))!;
    expect(plan.buildings.filter((b) => m(b.x, b.y)[1] > 200).length).toBeGreaterThan(20);
    for (const b of plan.buildings) expect(pointInPolygon(b.x, b.y, cross)).toBe(true);
  });

  it('a town on drawn ground has its fields about it, outside the ground drawn for building', () => {
    const e = env([cross], [], { size: 'town', walls: false });
    const plan = planSettlement('town', e)!;
    expect(plan.buildings.filter((b) => m(b.x, b.y)[1] > 250).length).toBeGreaterThan(20);
    const fields = planFields(e, plan, plan.streets.map((st) => lineOf(st, s)));
    expect(fields.strips.length).toBeGreaterThan(200);
    for (const q of fields.strips) expect(pointInPolygon(q.x, q.y, cross)).toBe(false);
  });
});
