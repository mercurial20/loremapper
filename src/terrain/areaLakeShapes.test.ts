import { describe, expect, it } from 'vitest';
import { lakeShapes } from './areaLakeShapes';

describe('the shapes of lakes in a detail area', () => {
  const W = 60;
  // a round lake of radius 12 about (30, 30) at level 100, its bed a bowl 20 m deep, with a round island of radius 3 in it; and a pond of four cells at level 50
  const levels = new Map<number, number>();
  const ground = (k: number) => {
    const d = Math.hypot((k % W) + 0.5 - 30, Math.floor(k / W) + 0.5 - 30);
    return 80 + (20 * d) / 12;
  };
  for (let y = 0; y < W; y++)
    for (let x = 0; x < W; x++) {
      const d = Math.hypot(x + 0.5 - 30, y + 0.5 - 30);
      if (d < 12 && Math.hypot(x + 0.5 - 36, y + 0.5 - 30) >= 3) levels.set(y * W + x, 100);
    }
  for (const k of [5 * W + 5, 5 * W + 6, 6 * W + 5, 6 * W + 6]) levels.set(k, 50);
  const shapes = lakeShapes(levels, W, ground);

  it('finds each lake: its cells, its level, its depth and a place on its deepest water', () => {
    expect(shapes.length).toBe(2);
    const [lake, pond] = shapes;
    expect(lake.level).toBe(100);
    expect(lake.cells).toBeGreaterThan(Math.PI * 12 * 12 - Math.PI * 9 - 30);
    expect(lake.maxDepth).toBeGreaterThan(18);
    expect(Math.hypot(lake.at[0] - 30, lake.at[1] - 30)).toBeLessThan(1.5);
    expect(pond.level).toBe(50);
    expect(pond.cells).toBe(4);
    expect(lake.has(30 * W + 30)).toBe(true);
    expect(lake.has(5 * W + 5)).toBe(false);
  });

  it('gives a lake its shore as a ring of a few points along the cells’ edge, and its island another', () => {
    const [lake, pond] = shapes;
    expect(lake.shore.length).toBe(2);
    const [outer, island] = lake.shore;
    // (a few dozen points for a ring of some seventy-five cells' sides round, each near the circle)
    expect(outer.length / 2).toBeLessThan(40);
    expect(outer.length / 2).toBeGreaterThan(8);
    for (let i = 0; i < outer.length; i += 2) expect(Math.abs(Math.hypot(outer[i] - 30, outer[i + 1] - 30) - 12)).toBeLessThan(1.3);
    for (let i = 0; i < island.length; i += 2) expect(Math.abs(Math.hypot(island[i] - 36, island[i + 1] - 30) - 3)).toBeLessThan(1.3);
    // (the pond: its four cells' square with the corners cut)
    expect(pond.shore.length).toBe(1);
    for (let i = 0; i < pond.shore[0].length; i += 2) {
      expect(pond.shore[0][i]).toBeGreaterThanOrEqual(5);
      expect(pond.shore[0][i]).toBeLessThanOrEqual(7);
    }
  });
});
