import { describe, expect, it } from 'vitest';
import { lakesOverArea } from './areaLakes';
import { NO_WATER } from './TerrainModel';

describe('lakes over a detail area', () => {
  // an area of 80 × 80 cells, eight to a cell of the world, its corner at the world's (20, 30)
  const frame = { x: 20, y: 30, sx: 8, sy: 8 };
  const W = 80;
  const H = 80;
  // a lake of the world on four cells, (24..25, 34..35), at 10 m: in the area's cells, 32..47 each way
  const worldLake = (cx: number, cy: number) => (cx >= 24 && cx <= 25 && cy >= 34 && cy <= 35 ? 10 : NO_WATER);
  const water = (ground: (i: number, j: number) => number) => {
    const wet = new Map<number, number>();
    lakesOverArea(frame, W, H, ground, worldLake, (i, j, level) => wet.set(j * W + i, level));
    return wet;
  };

  it('stands where the area’s own ground lies under the lake’s level: a round hollow holds a round lake, not the world’s four cells', () => {
    // a bowl about the lake's middle (40, 40): under 10 m within 9 cells of it
    const bowl = (i: number, j: number) => 10 + (Math.hypot(i + 0.5 - 40, j + 0.5 - 40) - 9);
    const wet = water(bowl);
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++) expect(wet.has(j * W + i)).toBe(bowl(i, j) < 10);
    // (past the world's cells on every side, and not into their corners)
    expect(wet.has(40 * W + 31)).toBe(true);
    expect(wet.has(32 * W + 32)).toBe(false);
    for (const level of wet.values()) expect(level).toBe(10);
  });

  it('leaves dry an island raised in the lake, and a dip beside the lake that its water does not reach', () => {
    const ground = (i: number, j: number) => {
      // flat lake floor under the world's cells, land at 12 m round them
      const floor = i >= 32 && i < 48 && j >= 32 && j < 48 ? 8 : 12;
      // an island in the lake
      if (Math.hypot(i - 40, j - 40) < 3) return 11;
      // a dip of 9 m in the land beside the lake, a ridge of land between them
      if (i >= 51 && i < 54 && j >= 38 && j < 42) return 9;
      return floor;
    };
    const wet = water(ground);
    expect(wet.has(34 * W + 34)).toBe(true);
    expect(wet.has(40 * W + 40)).toBe(false);
    expect(wet.has(40 * W + 52)).toBe(false);
  });

  it('lets the lake into ground lowered beside it, close by, and no farther', () => {
    // a trench 9 m high running east from the lake to the area's edge
    const ground = (i: number, j: number) => (i >= 32 && i < 48 && j >= 32 && j < 48 ? 8 : j >= 39 && j < 41 && i >= 48 ? 9 : 12);
    const wet = water(ground);
    // (the lake's cells end at the area's 48; blended, they count for a quarter up to 50)
    expect(wet.has(40 * W + 49)).toBe(true);
    expect(wet.has(40 * W + 51)).toBe(false);
  });

  it('holds nothing where the world has no lake', () => {
    let n = 0;
    expect(lakesOverArea(frame, W, H, () => 0, () => NO_WATER, () => n++)).toBe(0);
    expect(n).toBe(0);
  });
});
