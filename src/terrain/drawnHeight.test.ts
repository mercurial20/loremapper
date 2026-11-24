import { describe, expect, it } from 'vitest';
import { drawnAt, drawnRows } from './drawnHeight';
import { analyzeGeography } from './geography';

/*
 * The ground as the map draws it: a smooth surface through the cells' heights, the same the
 * shader lays (a cubic B-spline). What lies on the shore of the screen is worked out on it.
 */

const clamp = (v: number, n: number) => (v < 0 ? 0 : v >= n ? n - 1 : v);

describe('the ground as the map draws it', () => {
  it('stands at a cell’s middle two thirds on the cell’s own height each way, a sixth on each neighbour’s', () => {
    // one cell 36 m high on level ground
    const at = (i: number, j: number) => (i === 5 && j === 4 ? 36 : 0);
    expect(drawnAt(at, 5.5, 4.5)).toBeCloseTo(16, 9);
    expect(drawnAt(at, 6.5, 4.5)).toBeCloseTo(4, 9);
    expect(drawnAt(at, 6.5, 5.5)).toBeCloseTo(1, 9);
    expect(drawnAt(at, 7.5, 4.5)).toBeCloseTo(0, 9);
    // (half-way between two middles: 23 parts in 48 of each, one of each cell beyond)
    expect(drawnAt(at, 6, 4.5)).toBeCloseTo(36 * (23 / 48) * (4 / 6), 9);
  });

  it('leaves an even slope as it is', () => {
    const at = (i: number, j: number) => 3 * (i + 0.5) - 2 * (j + 0.5) + 7;
    for (const [x, y] of [[4.5, 3.5], [4.2, 3.9], [10.75, 6.1]]) expect(drawnAt(at, x, y)).toBeCloseTo(3 * x - 2 * y + 7, 9);
  });

  it('is the same row by row as point by point, the map’s edges carried on or joined', () => {
    const W = 23;
    const H = 17;
    const own = Float32Array.from({ length: W * H }, (_, k) => Math.sin(k * 12.9898) * 400);
    for (const wrap of [false, true]) {
      const at = (i: number, j: number) => own[clamp(j, H) * W + (wrap ? ((i % W) + W) % W : clamp(i, W))];
      let rows = 0;
      drawnRows(W, H, wrap, (y, into) => into.set(own.subarray(y * W, y * W + W)), (y, row) => {
        rows++;
        for (let x = 0; x < W; x++) expect(row[x]).toBeCloseTo(drawnAt(at, x + 0.5, y + 0.5), 3);
      });
      expect(rows).toBe(H);
    }
  });

  it('draws an islet of one cell round, as the map does: its outline is no diamond of four points', () => {
    const W = 20;
    const H = 16;
    const own = new Float32Array(W * H).fill(-10);
    // one cell 80 m high in a sea 10 m deep
    own[7 * W + 9] = 80;
    const at = (i: number, j: number) => own[clamp(j, H) * W + clamp(i, W)];
    const land = new Uint8Array(W * H);
    drawnRows(W, H, false, (y, into) => into.set(own.subarray(y * W, y * W + W)), (y, row) => {
      for (let x = 0; x < W; x++) if (row[x] > 0) land[y * W + x] = 1;
    });
    const g = analyzeGeography(own, W, H, { kind: 'flat', cellKm: 1 }, 0, null, { land, height: (x, y) => drawnAt(at, x, y) });
    expect(g.land.length).toBe(1);
    const pts = g.outlines[g.land[0].outlines[0]].pts;
    // many points, all as far from the islet's middle: a round shore (a diamond's corners stand 1.4 times as far out as its sides' middles)
    expect(pts.length / 2).toBeGreaterThan(8);
    const far = Array.from({ length: pts.length / 2 }, (_, i) => Math.hypot(pts[2 * i] - 9.5, pts[2 * i + 1] - 7.5));
    expect(Math.max(...far) / Math.min(...far)).toBeLessThan(1.08);
    for (let i = 0; i < pts.length; i += 2) expect(Math.abs(drawnAt(at, pts[i], pts[i + 1]))).toBeLessThan(1);
  });

  it('gives a map’s lands as the map shows them: an islet too low to show is no land, a shore lies where it is drawn', () => {
    const W = 40;
    const H = 30;
    const own = new Float32Array(W * H).fill(-10);
    // an island 12 cells square and 60 m high; an islet of one cell 5 m high (its drawn top, 5 · 4/9 − 10 · 5/9, is under the sea)
    for (let y = 8; y < 20; y++) for (let x = 6; x < 18; x++) own[y * W + x] = 60;
    own[14 * W + 30] = 5;
    const at = (i: number, j: number) => own[clamp(j, H) * W + clamp(i, W)];
    const land = new Uint8Array(W * H);
    drawnRows(W, H, false, (y, into) => into.set(own.subarray(y * W, y * W + W)), (y, row) => {
      for (let x = 0; x < W; x++) if (row[x] > 0) land[y * W + x] = 1;
    });
    const byCells = analyzeGeography(own, W, H, { kind: 'flat', cellKm: 1 }, 0);
    const asDrawn = analyzeGeography(own, W, H, { kind: 'flat', cellKm: 1 }, 0, null, { land, height: (x, y) => drawnAt(at, x, y) });
    expect(byCells.land.length).toBe(2);
    expect(asDrawn.land.length).toBe(1);
    // the island's outline: on the drawn shore everywhere, to a few hundredths of a cell (how far
    // off: the drawn ground's height there over the sea, by its slope)
    const pts = asDrawn.outlines[asDrawn.land[0].outlines[0]].pts;
    expect(pts.length / 2).toBeGreaterThan(8);
    for (let i = 0; i < pts.length; i += 2) {
      const [x, y] = [pts[i], pts[i + 1]];
      const slope = Math.hypot(drawnAt(at, x + 0.05, y) - drawnAt(at, x - 0.05, y), drawnAt(at, x, y + 0.05) - drawnAt(at, x, y - 0.05)) / 0.1;
      expect(Math.abs(drawnAt(at, x, y)) / slope).toBeLessThan(0.04);
    }
    // (and its corners rounded as the map rounds them: the square's own corner stands outside the outline)
    let nearest = Infinity;
    for (let i = 0; i < pts.length; i += 2) nearest = Math.min(nearest, Math.hypot(pts[i] - 6, pts[i + 1] - 8));
    expect(nearest).toBeGreaterThan(0.15);
  });
});
