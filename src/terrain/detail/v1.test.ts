import { describe, expect, it } from 'vitest';
import { bedDepthM, cutBeds, enlarge } from './v1';

/** A smooth world of hills, as heights at cell centres. */
const hills = (ix: number, iy: number) => 300 + 200 * Math.sin(ix / 9) * Math.cos(iy / 7) + 3 * ix;

describe('detail kernel v1', () => {
  it('keeps a slope a slope', () => {
    const ramp = (ix: number, iy: number) => 10 * ix + 4 * iy;
    const h = enlarge(ramp, { x: 20, y: 30, sx: 8, sy: 8 }, 64, 64);
    for (let j = 0; j < 64; j += 7)
      for (let i = 0; i < 64; i += 5) {
        const wx = 20 + (i + 0.5) / 8 - 0.5;
        const wy = 30 + (j + 0.5) / 8 - 0.5;
        expect(h[j * 64 + i]).toBeCloseTo(10 * wx + 4 * wy, 3);
      }
  });

  it('gives a point of the map the same height whatever area covers it', () => {
    const a = enlarge(hills, { x: 10, y: 10, sx: 4, sy: 4 }, 64, 64);
    // a frame starting two of its cells further east and three further south
    const b = enlarge(hills, { x: 10.5, y: 10.75, sx: 4, sy: 4 }, 64, 64);
    for (let j = 0; j < 40; j++) for (let i = 0; i < 40; i++) expect(b[j * 64 + i]).toBe(a[(j + 3) * 64 + i + 2]);
  });

  it('keeps the hill: averaged back to the world’s cells it is the world', () => {
    const s = 16;
    const h = enlarge(hills, { x: 40, y: 40, sx: s, sy: s }, 256, 256);
    let worst = 0;
    for (let cy = 2; cy < 14; cy++)
      for (let cx = 2; cx < 14; cx++) {
        let sum = 0;
        for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) sum += h[(cy * s + j) * 256 + cx * s + i];
        worst = Math.max(worst, Math.abs(sum / (s * s) - hills(40 + cx, 40 + cy)));
      }
    // the hills rise and fall by 400 m; their cells' means stay within a metre
    expect(worst).toBeLessThan(1);
  });

  it('cuts a river’s bed, deepest in its middle, never raising the ground', () => {
    const W = 100;
    const h = new Float32Array(W * W).fill(100);
    cutBeds(h, W, W, [
      {
        points: [
          [0, 50],
          [50, 50],
          [100, 50],
        ],
        widths: [20, 20, 20],
        cellM: 5,
      },
    ]);
    const mid = h[50 * W + 50];
    expect(100 - mid).toBeCloseTo(bedDepthM(100) * (1 - 0.0025), 2);
    expect(h[45 * W + 50]).toBeGreaterThan(mid);
    expect(h[20 * W + 50]).toBe(100);
    // the bend where two stretches meet is cut once, not twice
    expect(100 - h[50 * W + 50]).toBeLessThan(bedDepthM(100) + 1e-3);
    expect(Math.max(...h)).toBe(100);
  });

  it('makes beds as deep as rivers that wide are', () => {
    expect(bedDepthM(10)).toBeCloseTo(1.27, 1);
    expect(bedDepthM(100)).toBeCloseTo(5.33, 1);
    expect(bedDepthM(1000)).toBeCloseTo(22.5, 0);
  });
});
