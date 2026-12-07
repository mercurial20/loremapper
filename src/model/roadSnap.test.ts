import { describe, expect, it } from 'vitest';
import { sampleSpline } from './curves';
import { roadKindOf, roadSnapAt } from './roadSnap';
import type { PathFeature, Vec2 } from './types';

const road = (id: string, points: Vec2[], more: Partial<PathFeature> = {}): PathFeature => ({ id, kind: 'road', points, width: 1, color: '#7a5532', style: 'dashed', taper: false, name: '', hidden: false, locked: false, ...more });
/** A highway west to east along y = 100, and a lane that leaves it northward. */
const main = road('main', [[0, 100], [100, 100], [200, 100], [300, 100]]);
const lane = road('lane', [[150, 100], [150, 60], [160, 20]]);

describe('snapping a road’s point to other roads', () => {
  it('puts a point near a road on its line', () => {
    const s = roadSnapAt([main], [120, 103], 5, 4)!;
    expect(s.id).toBe('main');
    expect(s.end).toBeNull();
    expect(s.at[0]).toBeCloseTo(120, 3);
    expect(s.at[1]).toBeCloseTo(100, 3);
    expect(s.d).toBeCloseTo(3, 3);
  });

  it('leaves a point far from every road where it is', () => {
    expect(roadSnapAt([main, lane], [120, 110], 5, 4)).toBeNull();
    expect(roadSnapAt([], [120, 100], 5, 4)).toBeNull();
  });

  it('takes a road’s end before a line: a road carried on from an end is one way', () => {
    // (3 from the lane's far end, and nearer still to nothing else)
    const s = roadSnapAt([main, lane], [162, 18], 5, 4)!;
    expect(s).toMatchObject({ id: 'lane', end: 'end', at: [160, 20] });
    // (the lane's first end lies on the highway: near it the end is taken, though the highway's line is as near)
    const j = roadSnapAt([main, lane], [151, 101], 5, 4)!;
    expect(j).toMatchObject({ id: 'lane', end: 'start', at: [150, 100] });
    const w = roadSnapAt([main], [2, 99], 5, 4)!;
    expect(w).toMatchObject({ id: 'main', end: 'start', at: [0, 100] });
  });

  it('takes the nearest of the roads within reach', () => {
    const other = road('other', [[0, 108], [300, 108]]);
    expect(roadSnapAt([main, other], [120, 105], 6, 4)!.id).toBe('other');
    expect(roadSnapAt([main, other], [120, 103], 6, 4)!.id).toBe('main');
  });

  it('passes over the road the point is of, a hidden road and what is no road', () => {
    expect(roadSnapAt([main], [120, 103], 5, 4, 'main')).toBeNull();
    expect(roadSnapAt([road('h', main.points, { hidden: true })], [120, 103], 5, 4)).toBeNull();
    expect(roadSnapAt([road('r', main.points, { kind: 'river' })], [120, 103], 5, 4)).toBeNull();
  });

  it('stands on the curve the map draws, where it bows away from the straight line between two points', () => {
    const bend = road('bend', [[0, 0], [100, 0], [100, 100], [200, 100]]);
    const curve = sampleSpline(bend.points, 4);
    const mid = curve[Math.floor(curve.length / 2)];
    const s = roadSnapAt([bend], [mid[0] + 1.5, mid[1]], 4, 4)!;
    const off = Math.min(...curve.slice(1).map((b, i) => {
      const a = curve[i];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const f = Math.max(0, Math.min(1, ((s.at[0] - a[0]) * dx + (s.at[1] - a[1]) * dy) / (dx * dx + dy * dy)));
      return Math.hypot(s.at[0] - a[0] - f * dx, s.at[1] - a[1] - f * dy);
    }));
    expect(off).toBeLessThan(1e-9);
  });

  it('on a map that goes around, finds a road across the seam and answers in the pointer’s own turn of the map', () => {
    const W = 1000;
    const nearX = (ref: number, x: number) => ref + ((((x - ref) % W) + W + W / 2) % W) - W / 2;
    // (the pointer one turn of the map to the east of the road)
    const s = roadSnapAt([main], [1120, 103], 5, 4, undefined, nearX)!;
    expect(s.id).toBe('main');
    expect(s.at[0]).toBeCloseTo(1120, 3);
    expect(s.at[1]).toBeCloseTo(100, 3);
  });

  it('tells what a road started on another takes from it', () => {
    const q = road('q', main.points, { roadClass: 'highway', widthM: 14, surface: 'stone', width: 2.5, color: '#333333', style: 'double' });
    expect(roadKindOf(q)).toEqual({ roadClass: 'highway', widthM: 14, surface: 'stone', width: 2.5, color: '#333333', style: 'double' });
    // (a road of the old maps, with no class kept: none is given, and it stays a road by default)
    expect(roadKindOf(main)).toEqual({ width: 1, color: '#7a5532', style: 'dashed' });
  });
});
