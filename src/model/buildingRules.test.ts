import { describe, expect, it } from 'vitest';
import type { Building } from './buildings';
import { GAP_M, SETBACK_M, besideRoad, nearestOnRoad, onRoad, overlaps, pointAlong, refusal, roadLength, settleBeside, snapToRoad, type RoadLine } from './buildingRules';

/*
 * A building is drawn to a road near it and stands beside it; it does not stand on a road, into
 * another building, or on ground too steep for it.
 */

// (a map whose cell is 244 m, as the user's)
const s = { mx: 244, my: 244 };
/** A point told in metres east and south of the world's cell (100, 200). */
const at = (mx: number, my: number): [number, number] => [100 + mx / s.mx, 200 + my / s.my];
const house = (mx: number, my: number, over: Partial<Building> = {}): Building => ({ id: 'h', x: at(mx, my)[0], y: at(mx, my)[1], w: 10, d: 7, rot: 0, storeys: 1, roof: 'gable', cover: 'tile', ...over });
/** A street 6 m wide running east for 200 m, then turning south-east. */
const street: RoadLine = { id: 'r', pts: [at(0, 0), at(200, 0), at(300, 100)], halfM: 3 };
const flat = () => 100;
const metres = (b: Building): [number, number] => [(b.x - 100) * s.mx, (b.y - 200) * s.my];

describe('a building by a road', () => {
  it('is drawn to the road near the pointer: beside it on the pointer’s side, its ridge along it, a step back from its edge', () => {
    // (the pointer 12 m south of the street, 50 m along it)
    const got = snapToRoad(house(50, 12), [street], s, ...at(50, 12))!;
    expect(got.side).toBe(1);
    expect(got.along).toBeCloseTo(50, 6);
    const [mx, my] = metres(got.b);
    expect(mx).toBeCloseTo(50, 6);
    // (the road's half breadth, the step back, and half the building's depth)
    expect(my).toBeCloseTo(3 + SETBACK_M + 3.5, 6);
    expect(got.b.rot).toBeCloseTo(0, 9);
    // (north of the street: the other side)
    const north = snapToRoad(house(50, -9), [street], s, ...at(50, -9))!;
    expect(north.side).toBe(-1);
    expect(metres(north.b)[1]).toBeCloseTo(-(3 + SETBACK_M + 3.5), 6);
    // (by the stretch that runs south-east its ridge runs south-east)
    const turned = snapToRoad(house(260, 40), [street], s, ...at(260, 40))!;
    expect(turned.b.rot).toBeCloseTo(Math.PI / 4, 6);
    // (far from any road it is left where it is)
    expect(snapToRoad(house(50, 80), [street], s, ...at(50, 80))).toBeNull();
  });

  it('does not stand on the road, and beside it does not', () => {
    expect(onRoad(house(50, 0), [street], s)).toBe(true);
    expect(onRoad(house(50, 5), [street], s)).toBe(true);
    expect(onRoad(besideRoad(house(0, 0), street, s, pointAlong(street, s, 50)!, 1), [street], s)).toBe(false);
    // (across the street's line between two of its points, far from both)
    expect(onRoad(house(100, 1, { rot: Math.PI / 2 }), [street], s)).toBe(true);
  });

  it('tells the road’s length and its points along it', () => {
    expect(roadLength(street, s)).toBeCloseTo(200 + Math.hypot(100, 100), 6);
    const p = pointAlong(street, s, 200 + Math.SQRT2 * 50)!;
    expect([(p.x - 100) * s.mx, (p.y - 200) * s.my].map((v) => +v.toFixed(6))).toEqual([250, 50]);
    expect(nearestOnRoad(street, s, ...at(250, 50))!.d).toBeCloseTo(0, 6);
  });
});

describe('two buildings', () => {
  it('do not stand into each other, nor nearer than a metre', () => {
    const a = house(0, 0);
    expect(overlaps(a, house(5, 0, { id: 'b' }), s)).toBe(true);
    // (side by side along their ridges: 10 m long each, a gap of half a metre, then of a metre and a half)
    expect(overlaps(a, house(10.5, 0, { id: 'b' }), s)).toBe(true);
    expect(overlaps(a, house(10 + GAP_M + 0.5, 0, { id: 'b' }), s)).toBe(false);
    // (one turned a quarter: its end 3.5 m from its middle)
    expect(overlaps(a, house(9, 0, { id: 'b', rot: Math.PI / 2 }), s)).toBe(true);
    expect(overlaps(a, house(10, 0, { id: 'b', rot: Math.PI / 2 }), s)).toBe(false);
    // (corner to corner, turned an eighth: apart though their boxes cross)
    expect(overlaps(a, house(11, 9, { id: 'b', rot: Math.PI / 4 }), s)).toBe(false);
  });

  it('are refused for what is wrong: another building, a road, steep ground', () => {
    const others = [house(0, 20, { id: 'x' })];
    expect(refusal(house(40, 20), s, others, [street], flat)).toBeNull();
    expect(refusal(house(4, 20), s, others, [street], flat)).toBe('overlap');
    expect(refusal(house(40, 2), s, others, [street], flat)).toBe('road');
    // (ground rising three metres in ten eastwards under a building ten metres long)
    expect(refusal(house(40, 20), s, others, [street], (x) => (x - 100) * s.mx * 0.3)).toBe('steep');
    // (water under a corner of it: a river runs east of the 44th metre)
    expect(refusal(house(40, 20), s, others, [street], flat, (x) => (x - 100) * s.mx > 44)).toBe('water');
    expect(refusal(house(30, 20), s, others, [street], flat, (x) => (x - 100) * s.mx > 44)).toBeNull();
    // (a building is not in its own way)
    expect(refusal(house(0, 20, { id: 'x' }), s, others, [street], flat)).toBeNull();
  });

  it('by a road take their places in a row: one put where another stands is moved along to beside it', () => {
    const first = besideRoad(house(0, 0, { id: 'a' }), street, s, pointAlong(street, s, 50)!, 1);
    const free = (b: Building) => !overlaps(b, first, s);
    // (put 3 m farther along the same side: moved on until it clears the first by the gap)
    const second = settleBeside(house(0, 0, { id: 'b' }), street, 1, 53, s, free)!;
    const gap = metres(second)[0] - metres(first)[0] - 10;
    expect(gap).toBeGreaterThanOrEqual(GAP_M - 1e-6);
    expect(gap).toBeLessThan(GAP_M + 0.6);
    expect(metres(second)[1]).toBeCloseTo(metres(first)[1], 6);
    // (across the street it is free where it was put)
    expect(metres(settleBeside(house(0, 0, { id: 'c' }), street, -1, 53, s, free)!)[0]).toBeCloseTo(53, 6);
    // (no room within reach: none)
    expect(settleBeside(house(0, 0, { id: 'd' }), street, 1, 53, s, () => false, 10)).toBeNull();
  });
});
