import { describe, expect, it } from 'vitest';
import { routeRoad, type RouteLand } from './roadRoute';

/* A road is led over the land the cheap way: straight over level ground, round a hill, to dry land. */

const land = (over: Partial<RouteLand> = {}): RouteLand => ({ heightAt: () => 100, waterAt: () => 'dry', mx: 100, my: 100, ...over });
const length = (way: [number, number][]) => way.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - way[i][0], p[1] - way[i][1]) * 100, 0);

describe('a road’s way', () => {
  it('runs straight over level ground', () => {
    const way = routeRoad(land(), [0, 0], [40, 0], 1)!;
    expect(way[0]).toEqual([0, 0]);
    expect(way[way.length - 1]).toEqual([40, 0]);
    expect(length(way)).toBeCloseTo(4000, 0);
  });

  it('goes round a steep hill and not over it', () => {
    // (a hill 600 m high about the middle of the straight way)
    const hill = (x: number, y: number) => 100 + 600 * Math.exp(-((x - 20) ** 2 + y ** 2) / 30);
    const way = routeRoad(land({ heightAt: hill }), [0, 0], [40, 0], 1)!;
    expect(Math.max(...way.map(([x, y]) => hill(x, y)))).toBeLessThan(300);
    expect(length(way)).toBeGreaterThan(4000);
  });

  it('keeps off open water, and crosses a river once where it must', () => {
    // (a lake across the straight way, open to the south: the road goes round its end)
    const lake = (x: number, y: number) => (x > 18 && x < 22 && y < 6 ? 'open' : 'dry');
    const round = routeRoad(land({ waterAt: lake }), [0, 0], [40, 0], 1)!;
    for (const [x, y] of round) expect(lake(x, y)).toBe('dry');
    // (a river right across: crossed, on one step)
    const river = (x: number) => (x > 19.5 && x < 20.5 ? 'river' : 'dry');
    const over = routeRoad(land({ waterAt: (x) => river(x) }), [0, 0], [40, 0], 1)!;
    expect(over.filter(([x]) => river(x) === 'river').length).toBe(1);
    // (shut in by open water on every side: no way)
    expect(routeRoad(land({ waterAt: (x) => (Math.abs(x - 20) < 1 ? 'open' : 'dry') }), [0, 0], [40, 0], 1)).toBeNull();
  });
});
