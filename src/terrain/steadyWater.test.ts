import { describe, expect, it } from 'vitest';
import type { FlowGrid } from './flowGrid';
import { steadyWater } from './steadyWater';

function valley(): FlowGrid {
  const w = 11, h = 11, bed = new Float32Array(w * h).fill(30);
  const drains = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) bed[w * y + 5] = h - y;
  drains[115] = 1;
  return { w, h, cellM: 1, bed, drains, feeds: new Map([[5, 1]]), depth: new Float32Array(w * h) };
}

describe('water after a ground edit', () => {
  it('takes the lower pass and rejoins the bed below a new dam', () => {
    const g = valley();
    g.bed[60] = 22;
    g.bed[61] = 6;
    const { data, inflow, outflow } = steadyWater(g);
    expect(data[4 * 60 + 1]).toBe(0);
    expect(data[4 * 61 + 1]).toBeGreaterThan(0);
    expect(data[4 * 71 + 1]).toBeGreaterThan(0);
    expect(inflow).toBeCloseTo(outflow);
    expect(data.every(Number.isFinite)).toBe(true);
  });

  it('returns to the downstream reach instead of escaping at an unrelated tile edge', () => {
    const g = valley();
    g.bed.fill(5);
    g.bed[60] = 20;
    g.depth[115] = 0.3;
    g.drains[0] = 1;
    const { data } = steadyWater(g);
    expect(data[1]).toBe(0);
    expect(data[4 * 115 + 1]).toBeGreaterThan(0);
  });

  it('does not spread the depth of moving water over an open plain', () => {
    const g = valley();
    g.bed.fill(5);
    const { data } = steadyWater(g);
    expect(data[4 * 5 + 1]).toBeGreaterThan(0);
    expect(data[4 * 48 + 1]).toBe(0);
    expect(data[4 * 60 + 1]).toBeGreaterThan(0);
  });

  it('backs up into a connected pool, leaves an isolated pit dry and drains on undo', () => {
    const g = valley();
    g.bed[60] = 15;
    g.bed[48] = 9;
    g.bed[44] = 0;
    const { data } = steadyWater(g);
    expect(data[4 * 48 + 1]).toBeGreaterThan(6);
    expect(data[4 * 44 + 1]).toBe(0);
    for (let i = 5; i < 115; i += g.w) expect(data[4 * i]).toBeGreaterThanOrEqual(data[4 * (i + g.w)]);
    g.bed[60] = 6;
    expect(steadyWater(g).data[4 * 48 + 1]).toBe(0);
  });
});
