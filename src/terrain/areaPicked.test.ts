import { describe, expect, it } from 'vitest';
import { areaPickedMask } from './areaPicked';

describe('a picked land inside a detail area', () => {
  // a grid of 40 points: the mainland east of x = 24, an islet at 8 … 11, a cape of the mainland
  // out to x = 16 along y = 20, and a second islet at 18 … 19 by y = 30 that the cape does not touch
  const size = 40;
  const land = new Uint8Array(size * size);
  const set = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) land[y * size + x] = 1;
  };
  set(24, 0, 39, 39);
  set(16, 19, 24, 21);
  set(8, 8, 11, 11);
  set(18, 30, 19, 31);
  const at = (m: Uint8Array, x: number, y: number) => m[y * size + x];

  it('is the land that reaches the picked one’s cells, with its capes, and none of the islets by it', () => {
    // (the mainland's cells' middles: two points of it)
    const m = areaPickedMask(size, land, [10 * size + 30, 30 * size + 35])!;
    expect(at(m, 30, 10)).toBe(255);
    expect(at(m, 17, 20)).toBe(255);
    // (a little round it, over the water: its shore lies within)
    expect(at(m, 22, 10)).toBe(255);
    expect(at(m, 15, 20)).toBe(255);
    expect(at(m, 20, 10)).toBe(0);
    // (the islets stay dark, the one two points off the land's halo as well)
    expect(at(m, 9, 9)).toBe(0);
    expect(at(m, 18, 30)).toBe(0);
    expect(at(m, 19, 31)).toBe(0);
  });

  it('an islet picked is the islet alone; a seed on the water is no seed; nothing of it in the area: null', () => {
    const m = areaPickedMask(size, land, [9 * size + 9])!;
    expect(at(m, 10, 10)).toBe(255);
    expect(at(m, 13, 10)).toBe(255);
    expect(at(m, 30, 10)).toBe(0);
    expect(at(m, 17, 20)).toBe(0);
    expect(areaPickedMask(size, land, [5 * size + 2])).toBeNull();
    expect(areaPickedMask(size, land, [])).toBeNull();
  });

  it('a water picked is told the same way, of the points that are water', () => {
    const water = land.map((v) => (v ? 0 : 1));
    const m = areaPickedMask(size, water, [2 * size + 2])!;
    expect(at(m, 2, 2)).toBe(255);
    // (round the islets and the cape the sea is one: all of it; its halo lies over the land's rim, no further)
    expect(at(m, 20, 35)).toBe(255);
    expect(at(m, 25, 10)).toBe(255);
    expect(at(m, 30, 10)).toBe(0);
  });
});
