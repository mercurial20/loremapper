import { describe, expect, it } from 'vitest';
import { routeBorder, routeThrough, type RouteLand } from './borderRoute';
import type { Vec2 } from './types';

/** A plain 200 across with a ridge that bows: its crest runs along y = 100 + 30·sin(x / 200·π). */
const crestY = (x: number) => 100 + 30 * Math.sin((x / 200) * Math.PI);
const ridge: RouteLand = { w: 200, h: 200, seaLevel: 0, heightAt: (x, y) => 100 + 2000 * Math.exp(-(((y - crestY(x)) / 8) ** 2)) };
const flat: RouteLand = { w: 200, h: 200, seaLevel: 0, heightAt: () => 100 };

describe('a border along a ridge or a river', () => {
  it('keeps to the crest between the two points', () => {
    const way = routeBorder(ridge, [10, crestY(10)], [190, crestY(190)], 'ridge');
    expect(way[0]).toEqual([10, crestY(10)]);
    expect(way[way.length - 1]).toEqual([190, crestY(190)]);
    expect(way.length).toBeGreaterThan(4);
    for (const [x, y] of way) expect(Math.abs(y - crestY(x))).toBeLessThan(5);
  });

  it('runs down a river that lies between the points', () => {
    const river: Vec2[] = [];
    for (let x = 0; x <= 200; x += 2) river.push([x, 60 + 25 * Math.sin(x / 30)]);
    const way = routeBorder(flat, [20, 60 + 25 * Math.sin(20 / 30)], [180, 60 + 25 * Math.sin(6)], 'river', [river]);
    for (const [x, y] of way) expect(Math.abs(y - (60 + 25 * Math.sin(x / 30)))).toBeLessThan(4);
  });

  it('a free border is left as drawn; each stretch of a routed one is routed', () => {
    const pts: Vec2[] = [[10, 100], [100, 130], [190, 100]];
    expect(routeThrough(ridge, pts, 'free')).toBe(pts);
    const way = routeThrough(ridge, pts, 'ridge');
    expect(way).toContainEqual([100, 130]);
    expect(way.length).toBeGreaterThan(5);
  });
});
