import { describe, expect, it } from 'vitest';
import { resample, traceRegions, type TraceGrid } from './regionTrace';
import type { Vec2 } from './types';

/** An island: land everywhere but a rim of sea `rim` cells wide. */
function island(w: number, h: number, rim = 4, step = 1): TraceGrid {
  const land = new Uint8Array(w * h);
  for (let y = rim; y < h - rim; y++) for (let x = rim; x < w - rim; x++) land[y * w + x] = 1;
  return { w, h, step, land };
}

const key = (p: Vec2) => `${p[0]},${p[1]}`;

/** The corners two outlines have in common, in the order of the first. */
function common(a: Vec2[], b: Vec2[]): Vec2[] {
  const set = new Set(b.map(key));
  return a.filter((p) => set.has(key(p)));
}

describe('realms filled between borders', () => {
  it('lays a line’s points at even steps, ends kept', () => {
    const r = resample([[0, 0], [10, 0]], 4);
    expect(r[0]).toEqual([0, 0]);
    expect(r[r.length - 1]).toEqual([10, 0]);
    expect(r.length).toBe(4);
  });

  it('an island with no border is one region, its shore the outline', () => {
    const [r] = traceRegions(island(60, 40), [], [[30, 20]]);
    expect(r).toBeTruthy();
    expect(r!.area).toBeCloseTo(52 * 32, -1);
    expect(r!.points.length).toBeLessThan(12);
  });

  it('a border from shore to shore makes two neighbours that meet on the border’s own points', () => {
    // a slanting, bending line across the island
    const border: Vec2[] = [[20, 2], [26, 14], [34, 24], [38, 38]];
    const [a, b] = traceRegions(island(60, 40), [border], [[10, 20], [50, 20]], 0.3);
    expect(a && b).toBeTruthy();
    expect(a!.first).toBe(0);
    expect(b!.first).toBe(1);
    // together they cover the island: nothing lost in a gap, nothing counted twice
    expect(a!.area + b!.area).toBeCloseTo(52 * 32, -1.5);
    const shared = common(a!.points, b!.points);
    expect(shared.length).toBeGreaterThan(10);
    // the same points, walked the other way round by the neighbour
    const back = common(b!.points, a!.points).map(key).reverse();
    const fwd = shared.map(key);
    const at = back.indexOf(fwd[0]);
    expect([...back.slice(at), ...back.slice(0, at)]).toEqual(fwd);
    // and every one of them lies on the border line
    for (const p of shared) {
      let d = Infinity;
      for (let i = 1; i < border.length; i++) {
        const [ax, ay] = border[i - 1];
        const [bx, by] = border[i];
        const t = Math.max(0, Math.min(1, ((p[0] - ax) * (bx - ax) + (p[1] - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
        d = Math.min(d, Math.hypot(ax + t * (bx - ax) - p[0], ay + t * (by - ay) - p[1]));
      }
      expect(d).toBeLessThan(1e-6);
    }
  });

  it('a border stopping just short of the shore is carried on to it', () => {
    const [a, b] = traceRegions(island(60, 40), [[[30, 8], [30, 32]]], [[10, 20], [50, 20]], 0.3);
    expect(b!.first).toBe(1);
    expect(a!.area + b!.area).toBeCloseTo(52 * 32, -1.5);
  });

  it('a border that ends far inland divides nothing: both points lie in one region', () => {
    const [a, b] = traceRegions(island(60, 40), [[[30, 0], [30, 18]]], [[10, 20], [50, 20]], 0.3);
    expect(b!.first).toBe(0);
    expect(a!.area).toBeCloseTo(52 * 32, -1.5);
  });

  it('three realms meet at a fork without gaps', () => {
    const borders: Vec2[][] = [[[30, 0], [30, 20]], [[30, 20], [0, 39]], [[30, 20], [59, 39]]];
    const rs = traceRegions(island(60, 40), borders, [[10, 10], [50, 10], [30, 32]], 0.3);
    expect(rs.map((r) => r!.first)).toEqual([0, 1, 2]);
    expect(rs.reduce((s, r) => s + r!.area, 0)).toBeCloseTo(52 * 32, -1.5);
  });

  it('a point in the sea has no region; a coarser grid gives the same land', () => {
    expect(traceRegions(island(60, 40), [], [[1, 1]])).toEqual([null]);
    const [r] = traceRegions(island(30, 20, 2, 2), [[[30, 0], [30, 40]]], [[10, 20]]);
    expect(r!.area).toBeCloseTo(26 * 32, -1.5);
  });
  /** A land known by its height over the sea: the grid's cells are land where their middles stand above it. */
  function heights(w: number, h: number, step: number, level: (x: number, y: number) => number): TraceGrid {
    const land = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (level((x + 0.5) * step, (y + 0.5) * step) >= 0) land[y * w + x] = 1;
    return { w, h, step, land, level };
  }

  it('an outline’s shore runs where the land comes down to the sea, not round the grid’s cells', () => {
    // a round island: a cone 17.3 cells in radius, its middle off the grid's lines
    const R = 17.3;
    const cone = (x: number, y: number) => R - Math.hypot(x - 30.2, y - 24.6);
    for (const step of [1, 2]) {
      const [r] = traceRegions(heights(60 / step, 50 / step, step, cone), [], [[30, 25]]);
      expect(r).toBeTruthy();
      // every corner of the outline on the shore itself (the cells' own corners lie up to 0.7 of a cell off it)
      for (const p of r!.points) expect(Math.abs(cone(p[0], p[1]))).toBeLessThan(0.05);
      // and the island its true size (thinned, an outline cuts a round shore's corners a little)
      expect(r!.area).toBeGreaterThan(0.96 * Math.PI * R * R);
      expect(r!.area).toBeLessThan(Math.PI * R * R);
      // (an outline of many corners: a round shore is no diamond)
      expect(r!.points.length).toBeGreaterThan(step === 1 ? 24 : 14);
    }
  });

  it('an island of one cell has a shore of its own', () => {
    // one cell 30 m above the sea, the sea about it 10 m deep: between that cell's middle and its
    // neighbours' the height comes down to the sea three quarters of the way
    const at = (x: number, y: number) => (x === 7 && y === 5 ? 30 : -10);
    const level = (x: number, y: number) => {
      const u = x - 0.5;
      const v = y - 0.5;
      const i = Math.floor(u);
      const j = Math.floor(v);
      const fx = u - i;
      const fy = v - j;
      return (at(i, j) + (at(i + 1, j) - at(i, j)) * fx) * (1 - fy) + (at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * fx) * fy;
    };
    const [r] = traceRegions(heights(16, 12, 1, level), [], [[7.5, 5.5]]);
    // round as the map draws it: every point on the shore, and the islet within it (1.61 cells;
    // thinned to eight corners, 1.5), not the diamond of the four points between it and its
    // neighbours (1.125)
    expect(r!.points.length).toBeGreaterThan(7);
    for (const p of r!.points) expect(Math.abs(level(p[0], p[1]))).toBeLessThan(0.5);
    for (const p of r!.points) expect(Math.hypot(p[0] - 7.5, p[1] - 5.5)).toBeGreaterThan(0.69);
    expect(r!.area).toBeGreaterThan(1.45);
    expect(r!.area).toBeLessThan(1.62);
  });

  it('land that runs to the map’s edge has the edge for its outline there', () => {
    // land over the whole left half of the map, the shore down its middle at x = 20.3
    const [r] = traceRegions(heights(40, 30, 1, (x) => 20.3 - x), [], [[5, 15]]);
    const xs = r!.points.map((p) => p[0]);
    const ys = r!.points.map((p) => p[1]);
    expect(Math.min(...xs)).toBe(0);
    expect(Math.min(...ys)).toBe(0);
    expect(Math.max(...ys)).toBe(30);
    expect(Math.max(...xs)).toBeCloseTo(20.3, 5);
    expect(r!.area).toBeCloseTo(20.3 * 30, 0);
  });
});
