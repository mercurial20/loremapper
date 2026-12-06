import { describe, expect, it } from 'vitest';
import { enlarge } from './v1';
import { enlargeDrawn } from './v2';
import { drawnAt } from '../drawnHeight';

/** Land a few metres over the sea with a channel one cell wide, under the sea's level, running east along row 20. */
const channel = (_ix: number, iy: number) => (iy === 20 ? -1.7 : 5);
const hills = (ix: number, iy: number) => 300 + 200 * Math.sin(ix / 9) * Math.cos(iy / 7) + 3 * ix;

describe('detail kernel v2', () => {
  it('lays an area’s ground on the surface the map draws', () => {
    const frame = { x: 12.25, y: 7.5, sx: 8, sy: 8 };
    const h = enlargeDrawn(hills, frame, 64, 48);
    let worst = 0;
    for (let j = 0; j < 48; j++)
      for (let i = 0; i < 64; i++) worst = Math.max(worst, Math.abs(h[j * 64 + i] - drawnAt(hills, frame.x + (i + 0.5) / frame.sx, frame.y + (j + 0.5) / frame.sy)));
    expect(worst).toBeLessThan(1e-3);
  });

  it('shows no water where the map shows none: a channel one cell wide stays dry land', () => {
    const frame = { x: 10, y: 16, sx: 16, sy: 16 };
    const W = 128;
    const H = 128;
    const wet = (h: Float32Array) => h.reduce((n, v) => n + (v < 0 ? 1 : 0), 0);
    // (the map draws the channel's middle at two thirds of its depth and a third of its banks: above the sea)
    expect(drawnAt(channel, 14.5, 20.5)).toBeGreaterThan(0);
    expect(wet(enlargeDrawn(channel, frame, W, H))).toBe(0);
    // (version 1 laid the ground through the cells' own heights, and the channel stood full across the area)
    expect(wet(enlarge(channel, frame, W, H))).toBeGreaterThan(W * 8);
  });

  it('gives a window of the grid as that part of the whole, to the bit', () => {
    const frame = { x: 12.37, y: 7.81, sx: 2048 / 31.7, sy: 2048 / 31.7 };
    const W = 320;
    const H = 300;
    const whole = enlargeDrawn(hills, frame, W, H);
    for (const [i0, j0, w, h] of [[0, 0, 64, 64], [200, 170, 120, 130], [37, 11, 5, 280]]) {
      const part = enlargeDrawn(hills, frame, w, h, i0, j0);
      let differ = 0;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (part[j * w + i] !== whole[(j0 + j) * W + i0 + i]) differ++;
      expect(differ).toBe(0);
    }
  });
});
