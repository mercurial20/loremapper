import { describe, expect, it } from 'vitest';
import { roadNet, type RoadLand } from './roadNet';

/** Level land 400 cells across at 100 m, with what `shape` adds to it. */
const land = (shape: (x: number, y: number) => number): RoadLand => ({ W: 400, H: 400, cellKm: 2, seaLevel: 0, heightAt: (x, y) => 100 + shape(x, y) });

const length = (pts: [number, number][]) => pts.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]), 0);

/** Points every half cell along a line. */
const along = (pts: [number, number][]) =>
  pts.slice(1).flatMap((p, i) => {
    const n = Math.ceil(Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]) * 2);
    return Array.from({ length: n }, (_, k) => [pts[i][0] + ((p[0] - pts[i][0]) * k) / n, pts[i][1] + ((p[1] - pts[i][1]) * k) / n] as [number, number]);
  });

describe('roads between settlements', () => {
  it('cross a range at its pass, not over its crest', () => {
    // a range down the middle, 3 km high and 120 km across, with a pass at y = 180
    const l = land((x, y) => (Math.abs(y - 180) > 10 ? 3000 * Math.max(0, 1 - Math.abs(x - 200) / 30) : 0));
    const roads = roadNet(l, [
      { x: 100, y: 100, rank: 0 },
      { x: 300, y: 100, rank: 0 },
    ]);
    expect(roads.length).toBe(1);
    const mid = along(roads[0].points).filter(([x]) => Math.abs(x - 200) < 20);
    expect(mid.length).toBeGreaterThan(0);
    for (const [, y] of mid) expect(Math.abs(y - 180)).toBeLessThan(14);
    expect(roads[0].major).toBe(true);
  });

  it('do not cross the sea', () => {
    // a strait down the middle, from edge to edge
    const l = land((x) => (Math.abs(x - 200) < 10 ? -500 : 0));
    expect(roadNet(l, [{ x: 100, y: 200, rank: 1 }, { x: 300, y: 200, rank: 1 }])).toEqual([]);
    // each shore's towns are still joined among themselves
    const roads = roadNet(l, [{ x: 100, y: 100, rank: 1 }, { x: 100, y: 300, rank: 2 }, { x: 300, y: 200, rank: 1 }]);
    expect(roads.length).toBe(1);
    for (const [x] of roads[0].points) expect(x).toBeLessThan(190);
  });

  it('run into one another: towns off a great road reach it by a short way of their own', () => {
    const l = land(() => 0);
    const roads = roadNet(l, [
      { x: 40, y: 200, rank: 0 },
      { x: 360, y: 200, rank: 0 },
      { x: 200, y: 230, rank: 2 },
    ]);
    const major = roads.filter((r) => r.major);
    expect(major.length).toBe(1);
    expect(length(major[0].points)).toBeGreaterThan(300);
    // the town's roads to both capitals together are far shorter than two ways of their own
    const lesser = roads.filter((r) => !r.major).reduce((s, r) => s + length(r.points), 0);
    expect(lesser).toBeGreaterThan(0);
    expect(lesser).toBeLessThan(160);
  });
});
