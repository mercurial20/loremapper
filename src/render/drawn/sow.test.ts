import { describe, expect, it } from 'vitest';
import { places, SORTS } from './sow';

const seen = (x0: number, y0: number, mpp: number, side = 256) => {
  const out = new Map<string, [number, number]>();
  places({ x0, y0, mpp, w: side, h: side, u: 1 }, SORTS.TREES, 20, (x, y, _k, _t, i, j) => {
    if (x >= x0 && y >= y0 && x < x0 + side * mpp && y < y0 + side * mpp) out.set(`${i},${j}`, [x, y]);
  });
  return out;
};

describe('where things grow', () => {
  it('keeps every tree seen from afar where it stood when one comes nearer', () => {
    const far = seen(1_200_000, 700_000, 64);
    // (a quarter of the far picture, at twice the scale, and so on down to life size)
    let side = 64 * 128;
    let was = far;
    for (const mpp of [32, 16, 8, 4, 2, 1]) {
      const now = seen(1_200_000, 700_000, mpp);
      const kept = [...was].filter(([, [x, y]]) => x < 1_200_000 + side && y < 700_000 + side);
      expect(kept.length).toBeGreaterThan(10);
      for (const [id, at] of kept) expect(now.get(id), `${id} at ${mpp} m to a pixel`).toEqual(at);
      expect(now.size).toBeGreaterThan(kept.length);
      was = now;
      side /= 2;
    }
  });

  it('is the same for two neighbouring pieces', () => {
    const a = seen(0, 0, 0.5, 512);
    const b = seen(128, 0, 0.5, 256);
    for (const [id, at] of b) expect(a.get(id)).toEqual(at);
  });
});
