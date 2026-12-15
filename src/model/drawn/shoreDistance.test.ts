import { describe, expect, it } from 'vitest';
import { shoreDistance } from './shoreDistance';

const N = 121;
const at = (f: (x: number, y: number) => number) => Float32Array.from({ length: N * N }, (_, k) => f(k % N, Math.floor(k / N)));
const g = { nx: N, ny: N, step: 2 };

describe('the distance to the shore', () => {
  it('is true where several strokes lie over one another', () => {
    // (a lake of two round dabs whose edges cross in its middle: each knows its own edge only)
    const dab = (cx: number) => (x: number, y: number) => (Math.hypot(x - cx, y - 60) - 30) * 2;
    const [a, b] = [dab(40), dab(80)];
    const f = at((x, y) => Math.min(a(x, y), b(x, y)));
    const d = shoreDistance(f, g, 100);
    // the nearest shore to the middle is where the two edges cross: sqrt(30² - 20²) steps of 2 m
    expect(f[60 * N + 60]).toBeCloseTo(-20, 3);
    expect(d[60 * N + 60]).toBeCloseTo(-2 * Math.sqrt(500), 0);
  });
  it('is as it was about one round stroke, and keeps every sign', () => {
    const f = at((x, y) => (Math.hypot(x - 60, y - 60) - 33.3) * 2);
    const d = shoreDistance(f, g, 60);
    let worst = 0;
    for (let k = 0; k < f.length; k++) {
      expect(d[k] < 0).toBe(f[k] < 0);
      if (Math.abs(f[k]) < 55) worst = Math.max(worst, Math.abs(d[k] - f[k]));
    }
    // (about a quarter of a step, which is two metres here)
    expect(worst).toBeLessThan(0.6);
  });
  it('is the whole reach where there is no shore', () => {
    expect([...new Set(shoreDistance(at(() => -3), g, 40))]).toEqual([-40]);
  });
});
