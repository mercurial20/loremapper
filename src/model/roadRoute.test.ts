import { describe, expect, it } from 'vitest';
import { routeRoad, wornWay, type RouteLand } from './roadRoute';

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
  it('goes round a field where the way round is not much longer, and along a road through it where there is one; over a field as broad as the land, straight', () => {
    // (a field 600 m by 600 m on the straight way: the way round its end is a few hundred metres longer)
    const field = (x: number, y: number) => x >= 17 && x <= 23 && Math.abs(y) <= 3;
    const round = routeRoad(land({ fieldAt: field }), [0, 0], [40, 0], 1)!;
    expect(round.some(([x, y]) => field(x, y))).toBe(false);
    expect(length(round)).toBeLessThan(4400);
    // (a road through it already: the new one takes it)
    const along = routeRoad(land({ fieldAt: field, roadAt: (_x, y) => Math.abs(y) < 0.5 }), [0, 0], [40, 0], 1)!;
    expect(along.every(([, y]) => y === 0)).toBe(true);
    // (fields right across the land: there is no way round, and it is crossed the short way)
    const band = (x: number) => x >= 17 && x <= 23;
    const over = routeRoad(land({ fieldAt: (x) => band(x) }), [0, 0], [40, 0], 1)!;
    expect(over.filter(([x]) => band(x)).length).toBe(7);
    // (pulled taut, the road still goes round the field: it does not cut the corner it went round)
    const worn = wornWay(land({ fieldAt: field }), round, 1, () => 0.5);
    for (let i = 1; i < worn.length; i++) for (let f = 0; f <= 1; f += 0.05) expect(field(worn[i - 1][0] + (worn[i][0] - worn[i - 1][0]) * f, worn[i - 1][1] + (worn[i][1] - worn[i - 1][1]) * f)).toBe(false);
  });

  it('sees a river narrower than a step: goes round its end where that is near, and pays for the bridge where it is not', () => {
    // (a river a third of a step broad, lying between the lattice's points, from the north edge down to y = 3: the way round its end is short)
    const brook = (x: number, y: number) => (x > 20.3 && x < 20.7 && y < 3 ? 'river' : 'dry');
    const round = routeRoad(land({ waterAt: brook }), [0, 0], [40, 0], 1)!;
    // (no step of the way goes through it)
    for (let i = 1; i < round.length; i++) for (const f of [0.25, 0.5, 0.75]) expect(brook(round[i - 1][0] + (round[i][0] - round[i - 1][0]) * f, round[i - 1][1] + (round[i][1] - round[i - 1][1]) * f)).toBe('dry');
    // (the same river right across the land: it must be crossed, and is crossed once)
    const across = (x: number) => (x > 20.3 && x < 20.7 ? 'river' : 'dry');
    const over = routeRoad(land({ waterAt: (x) => across(x) }), [0, 0], [40, 0], 1)!;
    let crossings = 0;
    for (let i = 1; i < over.length; i++) if ((over[i - 1][0] - 20.5) * (over[i][0] - 20.5) < 0) crossings++;
    expect(crossings).toBe(1);
    // (a broad water between the lattice's points, open: never crossed, however far the way round)
    const lake = (x: number, y: number) => (x > 20.3 && x < 20.7 && y < 12 ? 'open' : 'dry');
    const far = routeRoad(land({ waterAt: lake }), [0, 0], [40, 0], 1)!;
    expect(Math.max(...far.map(([, y]) => y))).toBeGreaterThanOrEqual(12);
  });
  it('over hills, round a lake, by a river, along a road and round houses: the ways it has always found, asking of no place twice', () => {
    const hills = (x: number, y: number) => 100 + 180 * Math.sin(x / 7) * Math.cos(y / 5) + 90 * Math.sin((x + y) / 3.1);
    const asked = new Map<string, number>();
    const water = (x: number, y: number): 'dry' | 'river' | 'open' => {
      asked.set(`${x}/${y}`, (asked.get(`${x}/${y}`) ?? 0) + 1);
      if ((x - 30) ** 2 + (y - 12) ** 2 < 30) return 'open';
      const bank = Math.abs(y - 4 - 6 * Math.sin(x / 9) - x * 0.25);
      return bank < 0.22 ? 'river' : 'dry';
    };
    const country: RouteLand = { heightAt: hills, waterAt: water, roadAt: (x, y) => Math.abs(y - 20) < 0.6 && x > 5 && x < 50, builtAt: (x, y) => Math.hypot(x - 44, y - 9) < 2.2, mx: 100, my: 100 };
    // (a way told as one number: how many points, and where each is, weighed by its place in the way)
    const sum = (way: [number, number][] | null) => (way ? `${way.length} ${way.reduce((t, [x, y], k) => t + x * (k + 1) + y * (k + 3) * 1.7, 0)}` : 'null');
    const ways: [[number, number], [number, number], number, number?][] = [
      [[2, 1], [58, 27], 1],
      [[55.3, 2.2], [3.7, 30.1], 0.7],
      [[10, 28], [50, 0], 1.3, 12],
    ];
    const found = ways.map(([from, to, step, margin]) => {
      asked.clear();
      const way = routeRoad(country, from, to, step, margin);
      // (a place is asked about once: a step's middle is the same from either end, and two diagonals cross at one)
      expect(Math.max(...asked.values())).toBe(1);
      return sum(way);
    });
    expect(found).toEqual(['77 223171.30000000002', '89 246313.45999999993', '41 50457.76000000001']);
  });
});
