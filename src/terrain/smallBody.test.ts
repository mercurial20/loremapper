import { describe, expect, it } from 'vitest';
import { bodyAt } from './smallBody';

/*
 * A shore drawn past the cells: the map's cells are land for x < 10 (label 0) and the sea beyond
 * (label -1); the drawn land runs on to x = 10.6 (a cape past the land's cells), and an islet of
 * 0.1 of a cell stands in the sea at (12.3, 5.2); a pond of 0.08 lies in the land at (6.4, 5.5).
 */
const labelAt = (x: number) => (x < 10 ? 0 : -1);
const over = (x: number, y: number) => {
  if (Math.hypot(x - 12.3, y - 5.2) < 0.1) return 5;
  if (Math.hypot(x - 6.4, y - 5.5) < 0.08) return -3;
  return x < 10.6 ? 20 : -40;
};
const at = (x: number, y: number) => bodyAt(over, labelAt, x, y, 0.002, 0.125);

describe('what lies under a point as the screen shows it', () => {
  it('is the land or the sea of the cell, where the screen shows the same', () => {
    expect(at(4, 5)).toEqual({ labels: [0] });
    expect(at(15, 5)).toEqual({ labels: [-1] });
  });

  it('is the land beside it, on a cape that runs out past the land\'s own cells', () => {
    expect(at(10.4, 3)).toEqual({ labels: [0] });
  });

  it('is an islet of its own, where the drawn land stands off in the sea: measured, and its points marked', () => {
    const found = at(12.33, 5.22);
    if (!('small' in found)) throw new Error('no islet');
    const b = found.small;
    expect(b.land).toBe(true);
    // (a disc of 0.1 of a cell: its area, its shore, its bounds)
    expect(b.area).toBeGreaterThan(Math.PI * 0.01 * 0.9);
    expect(b.area).toBeLessThan(Math.PI * 0.01 * 1.1);
    expect(b.shore).toBeGreaterThan(2 * Math.PI * 0.1 * 0.85);
    expect(b.shore).toBeLessThan(2 * Math.PI * 0.1 * 1.15);
    expect([b.x0, b.x1, b.y0, b.y1].map((v) => Math.round(v * 100) / 100)).toEqual([12.2, 12.4, 5.1, 5.3]);
    expect(b.extreme).toBe(5);
    // (its own point is marked, the open sea far from it is not; the grid lies about the point asked for)
    const mid = ((b.n - 1) / 2) * b.n + (b.n - 1) / 2;
    expect(b.own[mid]).toBe(255);
    expect(b.own[0]).toBe(0);
    expect((b.rect.x0 + b.rect.x1) / 2).toBeCloseTo(12.33, 6);
  });

  it('is a pond of its own among islets in a cell of the sea, not the sea', () => {
    // (a ring of drawn land in the sea at (13.3, 5.3): the water inside it reaches no cell's middle)
    const ring = (x: number, y: number) => {
      const d = Math.hypot(x - 13.3, y - 5.3);
      return d > 0.06 && d < 0.14 ? 4 : -40;
    };
    const found = bodyAt(ring, labelAt, 13.31, 5.3, 0.002, 0.125);
    if (!('small' in found)) throw new Error('no pond');
    expect(found.small.land).toBe(false);
    expect(found.small.area).toBeGreaterThan(Math.PI * 0.0036 * 0.85);
    expect(found.small.area).toBeLessThan(Math.PI * 0.0036 * 1.15);
    // (and the sea outside the ring is the sea)
    expect(bodyAt(ring, labelAt, 13.6, 5.3, 0.002, 0.125)).toEqual({ labels: [-1] });
  });

  it('is both lands where the map draws a neck between them that passes no cell\'s middle', () => {
    // (two lands of cells, 8..10 and 12..14 across, 3..7 down; the drawn land joins them along y = 5)
    const two = (x: number) => (x >= 8 && x < 10 ? 0 : x >= 12 && x < 14 ? 1 : -1);
    const cellOf = (x: number, y: number) => (y >= 3 && y < 7 ? two(x) : -1);
    const drawn = (x: number, y: number) => (y >= 3 && y < 7 && ((x >= 8 && x < 10.6) || (x >= 11.4 && x < 14) || (x >= 10 && x < 12 && Math.abs(y - 5) < 0.1)) ? 2 : -9);
    expect(bodyAt(drawn, cellOf, 9, 5, 0.01, 0.125)).toEqual({ labels: [0, 1] });
    expect(bodyAt(drawn, cellOf, 13, 4, 0.01, 0.125)).toEqual({ labels: [1, 0] });
    // (and on the neck itself, which lies in cells of the sea: the two, all the same)
    const onNeck = bodyAt(drawn, cellOf, 11, 5, 0.01, 0.125);
    expect('labels' in onNeck && [...onNeck.labels].sort()).toEqual([0, 1]);
  });

  it('is a pond of its own, where the drawn water lies in the land', () => {
    const found = at(6.41, 5.5);
    if (!('small' in found)) throw new Error('no pond');
    expect(found.small.land).toBe(false);
    expect(found.small.extreme).toBe(-3);
    expect(found.small.area).toBeGreaterThan(Math.PI * 0.0064 * 0.85);
  });
});
