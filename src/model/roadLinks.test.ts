import { describe, expect, it } from 'vitest';
import { partsOf, ranked, RoadIndex } from './roadLinks';
import { routeRoad, wornWay, type RouteLand } from './roadRoute';

/** Level dry ground, a map cell 20 m a side. */
const s = { mx: 20, my: 20 };
const flat: RouteLand = { heightAt: () => 100, waterAt: () => 'dry', mx: s.mx, my: s.my };
/** A straight road from one point to another, a point every map cell or so. */
const line = (a: [number, number], b: [number, number]): [number, number][] => {
  const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 2);
  return Array.from({ length: n + 1 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]);
};
const length = (way: [number, number][]) => way.slice(1).reduce((sum, p, i) => sum + Math.hypot((p[0] - way[i][0]) * s.mx, (p[1] - way[i][1]) * s.my), 0);

describe('the roads led between settlements', () => {
  it('take a road that is there for as far as their ways agree, and fork from it where they part', () => {
    // (a road runs east from the town at (10, 50); a village lies north of its middle, a way off)
    const known = new RoadIndex(3, s);
    known.add({ id: 'old', rank: 2, link: true }, line([10, 50], [110, 50]), 10);
    const land: RouteLand = { ...flat, roadAt: (x, y) => known.near(x, y, 14) !== null };
    const way = routeRoad(land, [70, 20], [10, 50], 1)!;
    const parts = partsOf(way, known, 14, 34);
    // (one new road, from the village down to the old road, and not all the way to the town beside it)
    expect(parts.fresh.length).toBe(1);
    const fresh = parts.fresh[0];
    expect(length(fresh)).toBeLessThan(0.75 * length(line([70, 20], [10, 50])));
    // (it begins at the village and ends on the old road, at a point of the old road itself)
    expect(fresh[0]).toEqual([70, 20]);
    expect(fresh[fresh.length - 1][1]).toBeCloseTo(50, 5);
    // (the rest of the way is the old road's)
    expect(parts.along.length).toBe(1);
    expect(parts.along[0].road.id).toBe('old');
    expect(Math.abs(parts.along[0].from[0] - parts.along[0].to[0])).toBeGreaterThan(20);
  });

  it('make no road where roads that are there lead all the way, and a whole one where none is near', () => {
    const known = new RoadIndex(3, s);
    known.add({ id: 'old', rank: 2, link: true }, line([10, 50], [110, 50]), 10);
    const land: RouteLand = { ...flat, roadAt: (x, y) => known.near(x, y, 14) !== null };
    expect(partsOf(routeRoad(land, [100, 50], [10, 50], 1)!, known, 14, 34).fresh.length).toBe(0);
    // (far from the old road: one new road, end to end)
    const apart = partsOf(routeRoad(land, [10, 150], [90, 190], 1)!, known, 14, 34);
    expect(apart.fresh.length).toBe(1);
    expect(apart.along.length).toBe(0);
    expect(apart.fresh[0][0]).toEqual([10, 150]);
    expect(apart.fresh[0][apart.fresh[0].length - 1]).toEqual([90, 190]);
  });

  it('do not go round by an old road when the straight way is much the shorter', () => {
    // (the old road leads away at a right angle: by it the way would be thrice as long)
    const known = new RoadIndex(3, s);
    known.add({ id: 'old', rank: 2, link: true }, [...line([10, 50], [10, 150]), ...line([10, 150], [30, 150])], 10);
    const land: RouteLand = { ...flat, roadAt: (x, y) => known.near(x, y, 14) !== null };
    const parts = partsOf(routeRoad(land, [10, 50], [60, 50], 1)!, known, 14, 34);
    expect(parts.fresh.length).toBe(1);
    expect(length(parts.fresh[0])).toBeLessThan(1.2 * 50 * s.mx);
  });

  it('go round a house', () => {
    const land: RouteLand = { ...flat, builtAt: (x, y) => Math.abs(x - 30) < 3 && Math.abs(y - 50) < 6 };
    const way = routeRoad(land, [10, 50], [50, 50], 1)!;
    expect(way.some((p) => land.builtAt!(p[0], p[1]))).toBe(false);
    expect(way.length).toBeGreaterThan(40);
  });

  it('are drawn as a road is worn: straight for where it is bound, swaying a little, its ends where they were', () => {
    // (the lattice's way from one corner to a point off its eight directions: a ruled line and a diagonal)
    const way = routeRoad(flat, [10, 10], [110, 50], 1)!;
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const worn = wornWay(flat, way, 1, rnd);
    expect(worn[0]).toEqual([10, 10]);
    expect(worn[worn.length - 1]).toEqual([110, 50]);
    // (no longer than the straight line by more than a little, where the lattice's way was by a tenth)
    const straight = Math.hypot(100, 40) * s.mx;
    expect(length(way)).toBeGreaterThan(1.07 * straight);
    expect(length(worn)).toBeLessThan(1.02 * straight);
    // (and not ruled: some point of it lies metres off the straight line, none far off)
    const off = worn.map((p) => (Math.abs((p[0] - 10) * 40 - (p[1] - 10) * 100) / Math.hypot(100, 40)) * s.mx);
    expect(Math.max(...off)).toBeGreaterThan(5);
    expect(Math.max(...off)).toBeLessThan(45);
    // (round a lake it still goes round)
    const lake: RouteLand = { ...flat, waterAt: (x, y) => (Math.hypot(x - 60, y - 30) < 15 ? 'open' : 'dry') };
    const round = wornWay(lake, routeRoad(lake, [10, 10], [110, 50], 1)!, 1, rnd);
    expect(round.every((p) => lake.waterAt(p[0], p[1]) === 'dry')).toBe(true);
  });

  it('are raised by stretches: a road raised for a part of its length is cut there', () => {
    expect(ranked(10, 1, [])).toEqual([{ from: 0, to: 9, rank: 1 }]);
    expect(ranked(10, 1, [{ from: 3, to: 6, rank: 2 }])).toEqual([
      { from: 0, to: 3, rank: 1 },
      { from: 3, to: 6, rank: 2 },
      { from: 6, to: 9, rank: 1 },
    ]);
    // (given end first, raised twice over the same stretch, and never lowered)
    expect(ranked(6, 2, [{ from: 5, to: 2, rank: 3 }, { from: 0, to: 4, rank: 1 }, { from: 3, to: 5, rank: 3 }])).toEqual([
      { from: 0, to: 2, rank: 2 },
      { from: 2, to: 5, rank: 3 },
    ]);
  });
});
