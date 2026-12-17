import { describe, expect, it } from 'vitest';
import { FlowState, type FlowGrid } from './flowGrid';

function basin(w: number, h: number, cellM = 2): FlowGrid {
  const n = w * h;
  return { w, h, cellM, bed: new Float32Array(n), depth: new Float32Array(n), feeds: new Map(), drains: new Uint8Array(n) };
}

function run(flow: FlowState, steps: number) {
  const initial = flow.volume - flow.added + flow.left;
  for (let i = 0; i < steps; i++) flow.step();
  expect(Math.min(...flow.depth)).toBeGreaterThanOrEqual(0);
  expect(flow.volume).toBeCloseTo(initial + flow.added - flow.left, 6);
}

describe('flow in a place', () => {
  it('keeps a lake still over an uneven bed, beside a lower dry hollow across its rim', () => {
    const g = basin(32, 20);
    for (let i = 0; i < g.bed.length; i++) {
      g.bed[i] = i % g.w === 16 ? 3 : i % 3;
      if (i % g.w < 16) g.depth[i] = 2.5 - g.bed[i];
    }
    const flow = new FlowState(g);
    run(flow, 120);
    expect(flow.depth).toEqual(new Float64Array(g.depth));
    expect(flow.rate).toBe(0);
  });

  it('stores water behind a dam, spills into a side channel and drains when the spring stops', () => {
    const g = basin(64, 24), at = (x: number, y: number) => y * g.w + x;
    g.bed.fill(9);
    for (let x = 0; x < g.w; x++) for (let y = 10; y <= 14; y++) {
      g.bed[at(x, y)] = x === 30 ? 5 : (64 - x) * 0.02;
      if (x === 63) g.drains[at(x, y)] = 1;
    }
    g.feeds.set(at(2, 12), 4);
    const flow = new FlowState(g);
    run(flow, 400);
    expect(flow.depth[at(29, 12)]).toBeGreaterThan(0.5);
    expect(flow.left).toBe(0);
    expect(flow.depth[at(31, 12)]).toBe(0);
    const before = flow.depth[at(29, 12)];
    const cut = structuredClone(g);
    for (let x = 24; x <= 37; x++) for (let y = 5; y <= (x === 30 ? 8 : 10); y++) cut.bed[at(x, y)] = (64 - x) * 0.02;
    flow.reshape(cut);
    run(flow, 750);
    expect(flow.left).toBeGreaterThan(100);
    expect(flow.depth[at(30, 6)]).toBeGreaterThan(0.1);
    expect(flow.depth[at(30, 12)]).toBe(0);
    expect(flow.depth[at(29, 12)]).toBeLessThan(before);
    const full = flow.volume;
    flow.grid.feeds.clear();
    run(flow, 1800);
    expect(flow.volume).toBeLessThan(full * 0.25);
  });

  it('overtops the lowest sill first and carries both springs downstream', () => {
    const g = basin(32, 15, 1);
    g.feeds.set(2, 1);
    g.feeds.set(13 * g.w + 2, 2);
    for (let y = 0; y < g.h; y++) {
      g.bed[y * g.w + 12] = y === 5 ? 0.3 : 4;
      g.drains[y * g.w + 31] = 1;
    }
    const flow = new FlowState(g);
    run(flow, 850);
    expect(flow.left).toBeGreaterThan(10);
    expect(flow.added).toBeCloseTo(3 * flow.seconds);
    expect(flow.depth[5 * g.w + 12]).toBeGreaterThan(0);
    expect(flow.depth[6 * g.w + 12]).toBe(0);
    const picture = flow.picture();
    expect(picture.every(Number.isFinite)).toBe(true);
    expect(picture[4 * (5 * g.w + 12) + 2]).toBeGreaterThan(0);
  });
});
