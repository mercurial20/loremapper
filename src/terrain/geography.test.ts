import { describe, expect, it } from 'vitest';
import { cellAreaKm2, makeGrid } from './gen/grid';
import { analyzeGeography, NO_LAKE } from './geography';

describe('geography', () => {
  const W = 256;
  const H = 128;
  const R = 7410;
  const h = new Float32Array(W * H).fill(-3000);
  const fill = (x0: number, x1: number, y0: number, y1: number, v: number) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) h[y * W + (((x % W) + W) % W)] = v;
  };
  fill(40, 120, 30, 90, 200); // big landmass
  fill(74, 76, 54, 56, -20); // a small lake inside it
  fill(250, 262, 60, 70, 900); // island across the antimeridian
  const g = analyzeGeography(h, W, H, { kind: 'planet', radiusKm: R }, 0);
  const grid = makeGrid(W, H, R, 1);
  const area = (x0: number, x1: number, y0: number, y1: number) => {
    let a = 0;
    for (let y = y0; y < y1; y++) a += cellAreaKm2(grid, y) * (x1 - x0);
    return a;
  };

  it('finds each landmass, joined across the antimeridian', () => {
    expect(g.land.length).toBe(2);
    expect(g.land[0].areaKm2).toBeCloseTo(area(40, 120, 30, 90) - area(74, 76, 54, 56), 3);
    expect(g.land[1].areaKm2).toBeCloseTo(area(250, 262, 60, 70), 3);
    expect(g.land[1].extreme).toBe(900);
    expect(g.land[1].x1 - g.land[1].x0).toBe(12);
  });

  it('tells the world ocean from a lake', () => {
    expect(g.water.length).toBe(2);
    expect(g.water[0].kind).toBe('ocean');
    expect(g.water[1].kind).toBe('lake');
    expect(g.water[1].areaKm2).toBeCloseTo(area(74, 76, 54, 56), 3);
  });

  it('labels every cell and measures the coast', () => {
    expect(g.labels[60 * W + 100]).toBe(0);
    expect(g.labels[65 * W + 2]).toBe(1);
    expect(g.labels[55 * W + 75]).toBe(-2);
    expect(g.labels[5 * W + 5]).toBe(-1);
    // the island's 12×10-cell outline, scaled from a staircase to a smooth coast
    const cell = (2 * Math.PI * R) / W;
    expect(g.land[1].coastKm).toBeGreaterThan(cell * 30 * 0.6);
    expect(g.land[1].coastKm).toBeLessThan(cell * 44);
  });

  it('outlines each region with closed shorelines', () => {
    const lake = g.water[1];
    expect(lake.outlines.length).toBeGreaterThan(0);
    for (const n of lake.outlines) {
      const o = g.outlines[n];
      expect(o.land).toBe(0);
      expect(o.water).toBe(1);
      for (let i = 0; i < o.pts.length; i += 2) {
        expect(o.pts[i]).toBeGreaterThanOrEqual(73);
        expect(o.pts[i]).toBeLessThanOrEqual(77);
      }
    }
    // the island crosses the seam, so its shoreline comes in pieces on both sides
    const xs = g.land[1].outlines.flatMap((n) => [...g.outlines[n].pts.filter((_, i) => i % 2 === 0)]);
    expect(Math.min(...xs)).toBeLessThan(10);
    expect(Math.max(...xs)).toBeGreaterThan(240);
  });

  it('measures flat maps with uniform cells and no wrapping', () => {
    const f = analyzeGeography(h, W, H, { kind: 'flat', cellKm: 2 }, 0);
    // without wrap, the island at the edges is two islands
    expect(f.land.length).toBe(3);
    expect(f.land[0].areaKm2).toBeCloseTo((80 * 60 - 4) * 4, 6);
    expect(f.mapKm2).toBe(W * H * 4);
    expect(f.water[0].kind).toBe('sea');
  });
  it('counts a lake as water: an island in it is an island of its own, and the lake its own water body', () => {
    const W2 = 64;
    const H2 = 64;
    const ground = new Float32Array(W2 * H2).fill(-100);
    const lake = new Int16Array(W2 * H2).fill(NO_LAKE);
    // land 300 m high, with a lake at 250 m over a hollow, and a hill rising out of the lake
    for (let y = 8; y < 56; y++) for (let x = 8; x < 56; x++) ground[y * W2 + x] = 300;
    for (let y = 20; y < 44; y++)
      for (let x = 20; x < 44; x++) {
        const hill = x >= 29 && x < 35 && y >= 29 && y < 35;
        ground[y * W2 + x] = hill ? 280 : 200;
        if (!hill) lake[y * W2 + x] = 250;
      }
    const f = analyzeGeography(ground, W2, H2, { kind: 'flat', cellKm: 1 }, 0, lake);
    expect(f.land.length).toBe(2);
    expect(f.land[0].areaKm2).toBe(48 * 48 - 24 * 24);
    expect(f.land[1].areaKm2).toBe(36);
    const lakes = f.water.filter((r) => r.kind === 'lake');
    expect(lakes.length).toBe(1);
    expect(lakes[0].level).toBe(250);
    expect(lakes[0].areaKm2).toBe(24 * 24 - 36);
    // its depth is below its own level, not the sea's
    expect(lakes[0].extreme).toBe(-50);
    // the sea around the land stays one water body, apart from the lake
    expect(f.water.length).toBe(2);
  });

  it('draws a shore where the ground comes down to the water, not round the cells', () => {
    // a round island, a cone 300 m high and 19.4 cells in radius, its middle off the cells' lines
    const W2 = 64;
    const H2 = 56;
    const R2 = 19.4;
    const cone = (x: number, y: number) => (300 * (R2 - Math.hypot(x - 31.3, y - 27.8))) / R2;
    const ground = new Float32Array(W2 * H2);
    for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) ground[y * W2 + x] = cone(x + 0.5, y + 0.5);
    const f = analyzeGeography(ground, W2, H2, { kind: 'flat', cellKm: 1 }, 0);
    expect(f.land.length).toBe(1);
    const lines = f.land[0].outlines.map((n) => f.outlines[n].pts);
    expect(lines.length).toBe(1);
    const pts = lines[0];
    // every point on the shore itself, to a few hundredths of a cell (half-way between a land
    // cell and a sea cell lies up to half a cell off it)
    for (let i = 0; i < pts.length; i += 2) expect(Math.abs(Math.hypot(pts[i] - 31.3, pts[i + 1] - 27.8) - R2)).toBeLessThan(0.05);
    // (and enough of them for a round shore)
    expect(pts.length / 2).toBeGreaterThan(24);
  });

  it('gives an islet of one cell a shore of its own size, and keeps a map’s edge where it is', () => {
    const W2 = 24;
    const H2 = 16;
    const ground = new Float32Array(W2 * H2).fill(-10);
    // an islet 30 m high in a sea 10 m deep: its shore lies three quarters of the way to its neighbours' middles
    ground[6 * W2 + 9] = 30;
    // and land along the map's left edge, 40 m high
    for (let y = 0; y < H2; y++) for (let x = 0; x < 3; x++) ground[y * W2 + x] = 40;
    const f = analyzeGeography(ground, W2, H2, { kind: 'flat', cellKm: 1 }, 0);
    const islet = f.land.find((r) => r.areaKm2 === 1)!;
    const p = f.outlines[islet.outlines[0]].pts;
    for (let i = 0; i < p.length; i += 2) expect(Math.hypot(p[i] - 9.5, p[i + 1] - 6.5)).toBeCloseTo(0.75, 5);
    const edge = f.land.find((r) => r.areaKm2 === 3 * H2)!;
    const xs = edge.outlines.flatMap((n) => [...f.outlines[n].pts.filter((_, i) => i % 2 === 0)]);
    expect(Math.min(...xs)).toBe(0);
    // (its shore: four fifths of the way from the land's last middle, x = 2.5, to the sea's first)
    expect(Math.max(...xs)).toBeCloseTo(3.3, 5);
  });

  it('joins two islets that touch at a corner of the cells only where the ground there stands over the sea, as the map draws it', () => {
    // two islets of 2 × 2 cells, one's lower right corner on the other's upper left, in a sea 10 m deep
    const W2 = 12;
    const H2 = 12;
    const islets = (high: number) => {
      const ground = new Float32Array(W2 * H2).fill(-10);
      for (const [x, y] of [[3, 3], [4, 3], [3, 4], [4, 4], [5, 5], [6, 5], [5, 6], [6, 6]]) ground[y * W2 + x] = high;
      return analyzeGeography(ground, W2, H2, { kind: 'flat', cellKm: 1 }, 0);
    };
    // (5 m high: the corner between them, a mean of two islets' and two seas' cells, lies under the sea: two)
    const low = islets(5);
    expect(low.land.map((r) => r.areaKm2)).toEqual([4, 4]);
    expect(low.labels[3 * W2 + 3]).not.toBe(low.labels[6 * W2 + 6]);
    expect(low.water.length).toBe(1);
    // (each with a shore of its own, closed round it)
    for (const r of low.land) expect(r.outlines.length).toBe(1);
    // (30 m high: the ground at the corner stands over the sea, a neck between them: one)
    const high = islets(30);
    expect(high.land.map((r) => r.areaKm2)).toEqual([8]);
    expect(high.land[0].outlines.length).toBe(1);
  });
});
