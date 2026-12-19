import { describe, expect, it } from 'vitest';
import { FLIGHT_CELLS, FlightGround, flightIndices, GROUND_FIELDS, type FlightSheet, type GroundSampler } from './flightGround';
import { SURROUND_STRIDE } from './surroundMesh';

/** A land of hills sloping down to a sea in the east: what the ground is at any point, by rule. */
const SEA = 0;
const heightOf = (x: number, z: number) => 40 * Math.sin(x / 900) * Math.cos(z / 700) + 25 * Math.sin((x + z) / 210) - x / 60;
function land(counter?: { n: number }): GroundSampler {
  return (x, z, out, at) => {
    if (counter) counter.n++;
    const h = heightOf(x, z);
    out[at] = h;
    out[at + 1] = h < SEA ? SEA : NaN;
    out[at + 2] = 0.5 + 0.4 * Math.sin(x / 500);
    out[at + 3] = 0.5;
    out[at + 4] = 0.5 + 0.4 * Math.cos(z / 500);
    out[at + 5] = 0;
    out[at + 6] = 0;
  };
}

const ROW = FLIGHT_CELLS + 1;
/** Where a sheet's vertex at a lattice point of its own begins in its list. */
const vertex = (gi: number, gj: number) => (gj * ROW + gi) * SURROUND_STRIDE;

/** The height of a sheet's drawn ground at a point within it: on the triangles it is drawn with. */
function drawnHeight(s: FlightSheet, x: number, z: number): number {
  const fx = x / s.cell - s.ox;
  const fz = z / s.cell - s.oz;
  const i = Math.min(FLIGHT_CELLS - 1, Math.max(0, Math.floor(fx)));
  const j = Math.min(FLIGHT_CELLS - 1, Math.max(0, Math.floor(fz)));
  const u = fx - i;
  const v = fz - j;
  const a = s.vertices[vertex(i, j) + 1];
  const b = s.vertices[vertex(i + 1, j) + 1];
  const d = s.vertices[vertex(i, j + 1) + 1];
  const e = s.vertices[vertex(i + 1, j + 1) + 1];
  // (the cell's two triangles: a-d-e below its diagonal, a-e-b above: see flightIndices)
  return u <= v ? a + (e - d) * u + (d - a) * v : a + (b - a) * u + (e - b) * v;
}

describe('the ground a flight goes over', () => {
  it('lays its sheets one within another about the camera, each twice as fine as the one about it', () => {
    const ground = new FlightGround(land(), 20, 200_000);
    const sheets = ground.settle(12_345, -6_789, 900);
    expect(sheets.length).toBeGreaterThan(2);
    expect(sheets[0].k).toBe(ground.top);
    // (the coarsest reaches as far as was asked)
    expect((FLIGHT_CELLS / 2) * sheets[0].cell).toBeGreaterThanOrEqual(200_000);
    for (let i = 0; i < sheets.length; i++) {
      const s = sheets[i];
      const [w, n, e, so] = s.rect;
      // (about the camera, on its own lattice, on even lines: the coarser sheet's lines)
      expect(12_345).toBeGreaterThan(w + 80 * s.cell);
      expect(12_345).toBeLessThan(e - 80 * s.cell);
      expect(-6_789).toBeGreaterThan(n + 80 * s.cell);
      expect(-6_789).toBeLessThan(so - 80 * s.cell);
      expect(Math.abs(s.ox % 2)).toBe(0);
      expect(Math.abs(s.oz % 2)).toBe(0);
      if (i > 0) {
        expect(s.cell).toBe(sheets[i - 1].cell / 2);
        expect(sheets[i - 1].holds(s)).toBe(true);
      }
    }
    // (no finer than the camera's height asks for, no coarser than it can do with)
    const finest = sheets[sheets.length - 1];
    expect(finest.cell).toBeLessThanOrEqual(900 / 30);
    expect(finest.cell).toBeGreaterThanOrEqual(20);
  });

  it('draws the ground as it is, with the light by its slopes', () => {
    const sheets = new FlightGround(land(), 20, 60_000).settle(0, 0, 600);
    const s = sheets[sheets.length - 1];
    for (const [gi, gj] of [[40, 40], [96, 96], [150, 30], [20, 170]]) {
      const o = vertex(gi, gj);
      const x = s.vertices[o];
      const z = s.vertices[o + 2];
      expect(x).toBe((s.ox + gi) * s.cell);
      expect(z).toBe((s.oz + gj) * s.cell);
      expect(s.vertices[o + 1]).toBeCloseTo(heightOf(x, z), 3);
      const n = Math.hypot(s.vertices[o + 3], s.vertices[o + 4], s.vertices[o + 5]);
      expect(n).toBeCloseTo(1, 4);
      expect(s.vertices[o + 4]).toBeGreaterThan(0);
      // (the normal leans away from the rise)
      const rise = heightOf(x + s.cell, z) - heightOf(x - s.cell, z);
      if (Math.abs(rise) > 0.5) expect(Math.sign(s.vertices[o + 3])).toBe(-Math.sign(rise));
    }
    let broken = 0;
    for (const v of s.vertices) if (!Number.isFinite(v)) broken++;
    expect(broken).toBe(0);
    expect(flightIndices().length).toBe(FLIGHT_CELLS * FLIGHT_CELLS * 6);
  });

  it('meets the sheet about it with no crack: along its edge it has that sheet\'s shape', () => {
    const sheets = new FlightGround(land(), 20, 60_000).settle(3_000, 2_000, 500);
    for (let i = 1; i < sheets.length; i++) {
      const fine = sheets[i];
      const coarse = sheets[i - 1];
      let worst = 0;
      for (let g = 0; g <= FLIGHT_CELLS; g++) {
        for (const [gi, gj] of [[g, 0], [g, FLIGHT_CELLS], [0, g], [FLIGHT_CELLS, g]]) {
          const o = vertex(gi, gj);
          worst = Math.max(worst, Math.abs(fine.vertices[o + 1] - drawnHeight(coarse, fine.vertices[o], fine.vertices[o + 2])));
        }
      }
      expect(worst).toBeLessThan(1e-3);
      // (and well within its edge it is its own ground, finer than the coarse sheet's)
      const o = vertex(95, 95);
      expect(fine.vertices[o + 1]).toBeCloseTo(heightOf(fine.vertices[o], fine.vertices[o + 2]), 3);
    }
  });

  it('follows the camera by whole cells, asking only for the ground that has come into view', () => {
    const counter = { n: 0 };
    const ground = new FlightGround(land(counter), 20, 60_000);
    let sheets = ground.settle(0, 0, 500);
    const whole = counter.n;
    const finest = sheets[sheets.length - 1];
    const was = [finest.ox, finest.oz];
    // (a step too small to shift any sheet asks for nothing)
    counter.n = 0;
    ground.settle(finest.cell * 3, 0, 500);
    expect(counter.n).toBe(0);
    // (a flight on: the finest sheet shifts by whole even cells, and far less ground is asked for than the whole)
    sheets = ground.settle(finest.cell * 30, finest.cell * 11, 500);
    const now = sheets[sheets.length - 1];
    expect(now.k).toBe(finest.k);
    expect((now.ox - was[0]) % 2).toBe(0);
    expect((now.oz - was[1]) % 2).toBe(0);
    expect(now.ox).not.toBe(was[0]);
    expect(counter.n).toBeGreaterThan(0);
    expect(counter.n).toBeLessThan(whole / 4);
    // (and what it kept and what it asked for make the same ground as one made there afresh)
    for (const s of sheets) {
      for (const [gi, gj] of [[30, 30], [96, 96], [160, 100], [100, 165]]) {
        const o = vertex(gi, gj);
        expect(s.vertices[o + 1]).toBeCloseTo(heightOf(s.vertices[o], s.vertices[o + 2]), 3);
      }
    }
  });

  it('is filled a little at a time, and draws only sheets that are whole and lie in the one about them', () => {
    const ground = new FlightGround(land(), 20, 60_000);
    let frames = 0;
    let sheets: FlightSheet[] = [];
    const want = new FlightGround(land(), 20, 60_000).settle(500, 500, 400).length;
    while (sheets.length < want && frames < 5000) {
      sheets = ground.update(500, 500, 400, 0.2);
      frames++;
      for (let i = 0; i < sheets.length; i++) {
        expect(sheets[i].version).toBeGreaterThan(0);
        expect(sheets[i].k).toBe(ground.top - i);
        if (i > 0) expect(sheets[i - 1].holds(sheets[i])).toBe(true);
      }
    }
    expect(sheets.length).toBe(want);
    expect(frames).toBeGreaterThan(1);
  });

  it('keeps finer sheets as the camera comes down and lets them go as it rises', () => {
    const ground = new FlightGround(land(), 20, 200_000);
    const high = ground.settle(0, 0, 30_000);
    const low = ground.settle(0, 0, 300);
    const again = ground.settle(0, 0, 30_000);
    expect(low.length).toBeGreaterThan(high.length);
    expect(low[low.length - 1].cell).toBeLessThan(high[high.length - 1].cell);
    expect(again.length).toBe(high.length);
  });

  it('lays water over the sea and keeps it off the land', () => {
    const sheets = new FlightGround(land(), 20, 60_000).settle(0, 0, 500);
    const s = sheets[sheets.length - 1];
    expect(s.waterIndices.length).toBeGreaterThan(0);
    expect(s.waterIndices.length % 3).toBe(0);
    let wet = 0;
    for (let o = 0; o < s.waterVertices.length; o += 6) {
      const x = s.waterVertices[o];
      const z = s.waterVertices[o + 2];
      expect(s.waterVertices[o + 1]).toBe(SEA);
      // (the bed under the water is the ground: below the level in the sea, above it on the shore, where the water is not drawn)
      const bed = s.waterVertices[o + 3];
      if (heightOf(x, z) < SEA) {
        wet++;
        expect(bed).toBeLessThan(SEA);
      } else {
        expect(bed).toBeGreaterThanOrEqual(SEA);
      }
    }
    expect(wet).toBeGreaterThan(0);
    let astray = 0;
    for (const i of s.waterIndices) if (i >= s.waterVertices.length / 6) astray++;
    expect(astray).toBe(0);
    expect(GROUND_FIELDS).toBe(7);
  });
});
