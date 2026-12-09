import { describe, expect, it } from 'vitest';
import { routeRiver, routeRiverThrough } from './riverRoute';
import type { RouteLand } from './borderRoute';

// A valley bending south between two points, falling from west to east; between the points, the
// straight way runs over a hill 200 m above the valley's floor.
const floor = (x: number) => 120 - x;
const valleyY = (x: number) => 10 + 30 * Math.sin((Math.PI * Math.min(Math.max(x - 10, 0), 80)) / 80);
const land: RouteLand = { w: 100, h: 60, seaLevel: 0, heightAt: (x, y) => floor(x) + Math.min(200, 12 * Math.abs(y - valleyY(x))) };

const most = (way: [number, number][]) => {
  let top = -Infinity;
  for (let i = 1; i < way.length; i++)
    for (let s = 0; s <= 10; s++) {
      const x = way[i - 1][0] + ((way[i][0] - way[i - 1][0]) * s) / 10;
      const y = way[i - 1][1] + ((way[i][1] - way[i - 1][1]) * s) / 10;
      top = Math.max(top, land.heightAt(x, y) - floor(x));
    }
  return top;
};

describe('a river drawn from point to point', () => {
  it('finds the valley between them, as water would, and does not run over the hill the straight line crosses', () => {
    const way = routeRiver(land, [10, 10], [90, 10]);
    expect(most([[10, 10], [90, 10]])).toBeGreaterThan(150);
    expect(most(way)).toBeLessThan(20);
    expect(way[0]).toEqual([10, 10]);
    expect(way[way.length - 1]).toEqual([90, 10]);
  });

  it('is routed the way it flows when drawn from its mouth upstream, and given back as drawn', () => {
    const down = routeRiverThrough(land, [[10, 10], [90, 10]]);
    const up = routeRiverThrough(land, [[90, 10], [10, 10]]);
    expect(up[0]).toEqual([90, 10]);
    expect(up.slice().reverse()).toEqual(down);
  });

  it('keeps short stretches as drawn', () => {
    expect(routeRiver(land, [10, 10], [12, 11])).toEqual([[10, 10], [12, 11]]);
  });
});
