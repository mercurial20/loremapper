import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../model/types';
import { meander, oxbowsFrom, sinuosity } from './meander';

/** A straight course 300 cells long. */
const straight = (): Vec2[] => Array.from({ length: 301 }, (_, i) => [i, 0] as Vec2);
const free = (s: number) => Math.min(1, s / 10, (300 - s) / 10);

describe('meanders', () => {
  it('does not leave alternating one-node teeth on a fine course', () => {
    for (const sinuosity of [1.06, 1.25, 1.6, 1.95]) for (const seed of [11, 123, 1234, 13, 35]) {
      const { points } = meander({ points: [[0, 0], [5, 0], [10, 0], [15, 0], [20, 0]], width: () => 0.3, mobility: (s) => Math.min(1, s / 0.9, (20 - s) / 0.9), allowed: () => true, seed, minStep: 0.1, wavelength: 8.3, sinuosity });
      const turns = points.slice(1, -1).map((p, i) => {
        const a = points[i], b = points[i + 2];
        const ax = p[0] - a[0], ay = p[1] - a[1], bx = b[0] - p[0], by = b[1] - p[1];
        return Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
      });
      let jitter = 0;
      for (let i = 1; i < turns.length; i++) if (turns[i] * turns[i - 1] < 0) jitter = Math.max(jitter, Math.min(Math.abs(turns[i]), Math.abs(turns[i - 1])));
      expect(jitter, `sinuosity=${sinuosity}, seed=${seed}`).toBeLessThan(0.05);
      expect(points[0]).toEqual([0, 0]);
      expect(points.at(-1)).toEqual([20, 0]);
    }
  });

  it('keeps the banks, neighbouring channel and anchored ends on a fine course', () => {
    const points: Vec2[] = [[0, 0], [5, 0], [10, 0], [15, 0], [20, 0]];
    const input = {
      points, width: () => 0.3, mobility: (s: number) => Math.min(1, s / 0.9, (20 - s) / 0.9),
      allowed: (_x: number, y: number) => y >= -1.5,
      allowedSegment: (a: Vec2, b: Vec2) => a[1] <= 0.6 && b[1] <= 0.6,
      seed: 13, minStep: 0.1, wavelength: 8.3, sinuosity: 1.95,
    };
    const r = meander(input);
    expect(r.points[0]).toEqual(points[0]);
    expect(r.points.at(-1)).toEqual(points.at(-1));
    expect(r.along[0]).toBe(0);
    expect(r.along.at(-1)).toBeCloseTo(20, 8);
    expect(r.along.every((s, i) => i === 0 || s >= r.along[i - 1])).toBe(true);
    expect(r.points.every((p, i) => input.allowed(...p) && (!i || input.allowedSegment(r.points[i - 1], p)))).toBe(true);
    expect(sinuosity(r.points)).toBeGreaterThan(1.05);
    expect(meander(input)).toEqual(r);
    expect(meander({ ...input, mobility: () => 0 }).points).toEqual(points);
  });

  it('wind a river on a flat floodplain about as much as lowland rivers wind', () => {
    for (const seed of [1, 2, 3]) {
      const r = meander({ points: straight(), width: () => 1, mobility: free, allowed: () => true, seed });
      expect(sinuosity(r.points)).toBeGreaterThan(1.5);
      expect(sinuosity(r.points)).toBeLessThan(2.6);
    }
  });

  it('leave a river that is held where it is', () => {
    const r = meander({ points: straight(), width: () => 1, mobility: () => 0, allowed: () => true, seed: 1 });
    expect(sinuosity(r.points)).toBeCloseTo(1, 5);
  });

  it('wind a river less where it is less free (a steeper reach)', () => {
    const r = meander({ points: straight(), width: () => 1, mobility: (s) => 0.4 * free(s), allowed: () => true, seed: 1 });
    expect(sinuosity(r.points)).toBeGreaterThan(1.05);
    expect(sinuosity(r.points)).toBeLessThan(1.5);
  });

  it('keep a river on its floodplain and its ends in place', () => {
    const r = meander({ points: straight(), width: () => 1, mobility: free, allowed: (_x, y) => Math.abs(y) < 4, seed: 2 });
    for (const [, y] of r.points) expect(Math.abs(y)).toBeLessThan(4);
    expect(r.points[0]).toEqual([0, 0]);
    expect(r.points[r.points.length - 1]).toEqual([300, 0]);
    // and how far along its first course each point was runs from end to end
    expect(r.along[0]).toBe(0);
    expect(r.along[r.along.length - 1]).toBeCloseTo(300, 5);
  });

  it('make wide rivers wind in wide loops', () => {
    const turns = (pts: Vec2[]) => {
      let n = 0;
      for (let i = 2; i < pts.length; i++) {
        const a = Math.sign(pts[i][1] - pts[i - 1][1]);
        const b = Math.sign(pts[i - 1][1] - pts[i - 2][1]);
        if (a && b && a !== b) n++;
      }
      return n;
    };
    const narrow = meander({ points: straight(), width: () => 1, mobility: free, allowed: () => true, seed: 4 });
    const wide = meander({ points: straight(), width: () => 3, mobility: free, allowed: () => true, seed: 4 });
    expect(turns(wide.points)).toBeLessThan(turns(narrow.points));
  });

  it('leave oxbow lakes beside the river, clear of it', () => {
    let found = 0;
    for (const seed of [1, 2, 3, 4]) {
      const now = meander({ points: straight(), width: () => 1, mobility: free, allowed: () => true, seed });
      const former = meander({ points: straight(), width: () => 1, mobility: free, allowed: () => true, seed: seed + 100, sinuosity: 2.8 });
      for (const o of oxbowsFrom(former, now.points, () => 1)) {
        found++;
        for (const p of o.points) for (const q of now.points) expect(Math.hypot(p[0] - q[0], p[1] - q[1])).toBeGreaterThan(1.2);
      }
    }
    expect(found).toBeGreaterThan(0);
  });
});
