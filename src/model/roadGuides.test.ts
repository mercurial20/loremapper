import { describe, expect, it } from 'vitest';
import { guideRoadPoint, type GuideAsk } from './roadGuides';

/** A road along y = 0 from x = -1000 to 1000, the cells a metre each way. */
const ask = (p: Partial<GuideAsk>): GuideAsk => ({ pointer: [0, 0], from: null, prev: null, roads: [{ id: 'r', pts: [[-1000, 0], [1000, 0]] }], blockM: 60, mx: 1, my: 1, nearM: 5, reachM: 400, ...p });
const near = (a: [number, number], b: [number, number]) => expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(1e-6);

describe('a road laid straight, led by guides', () => {
  it('begins a block away from the road near it, or where the pointer is', () => {
    const g = guideRoadPoint(ask({ pointer: [3, 62] }));
    near(g.at, [3, 60]);
    expect(g.blocks).toBe(1);
    expect(guideRoadPoint(ask({ pointer: [3, 90] })).at).toEqual([3, 90]);
    near(guideRoadPoint(ask({ pointer: [3, -118] })).at, [3, -120]);
  });

  it('goes on square to the road from its last corner, and where that meets a block line, stands there', () => {
    const g = guideRoadPoint(ask({ from: [0, 60], pointer: [2, 150] }));
    near(g.at, [0, 150]);
    expect(g.guides[0].kind).toBe('square');
    expect(g.lengthM).toBeCloseTo(90);
    const m = guideRoadPoint(ask({ from: [0, 60], pointer: [3, 117] }));
    near(m.at, [0, 120]);
    expect(m.blocks).toBe(2);
    expect(m.guides).toHaveLength(2);
  });

  it('runs parallel to the road, and straight on from its last piece', () => {
    near(guideRoadPoint(ask({ from: [0, 30], pointer: [200, 33] })).at, [200, 30]);
    // (far from any road: straight on from the last piece, and square to it)
    const far = ask({ roads: [], from: [0, 0], prev: [-50, -50], pointer: [101, 99] });
    near(guideRoadPoint(far).at, [100, 100]);
    near(guideRoadPoint({ ...far, pointer: [-101, 99] }).at, [-100, 100]);
  });

  it('put on a road, stands where the guide from the last corner crosses it', () => {
    const g = guideRoadPoint(ask({ from: [10, 60], pointer: [14, 3], onRoad: [14, 0] }));
    near(g.at, [10, 0]);
    // (not put on it but near it, a guide crossing it there: on the road where the guide crosses it)
    const by = guideRoadPoint(ask({ from: [10, 60], pointer: [14, 7] }));
    near(by.at, [10, 0]);
    expect(by.road).toBe('r');
    // (no guide crosses it near: on the road where it was put)
    expect(guideRoadPoint(ask({ from: [10, 60], pointer: [40, 3], onRoad: [40, 0] })).at).toEqual([40, 0]);
  });
});
