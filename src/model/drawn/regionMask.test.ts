import { describe, expect, it } from 'vitest';
import { RegionNear, type RegionMask } from './regionMask';
import { regionAt } from './regions';
import { emptyDrawn, type DrawnDoc, type GroundStroke, type Pt } from './types';

const stroke = (id: string, kind: 'land' | 'water', r: number, pts: Pt[], ring = false): GroundStroke => ({ id, kind, r, rough: 0, pts, ring });
/** A great land in the sea, its east shore at 2000 km, with a bay 2 km broad in it, an islet in the bay and a pond beside it. */
const map = (by: number, planet: boolean): DrawnDoc => ({
  ...emptyDrawn('test', 3e6, 2e6),
  ...(planet ? { kind: 'planet' as const } : {}),
  ground: [
    stroke('land', 'land', 1e3, [[1e6 + by, 4e5], [2e6 + by, 4e5], [2e6 + by, 16e5], [1e6 + by, 16e5]], true),
    stroke('bay', 'water', 1e3, [[2.01e6 + by, 1e6], [1.99e6 + by, 1e6]]),
    stroke('islet', 'land', 200, [[1.992e6 + by, 1e6], [1.9921e6 + by, 1e6]]),
    stroke('pond', 'water', 500, [[1.99e6 + by, 1.003e6], [1.9901e6 + by, 1.003e6]]),
  ],
});

const has = (m: RegionMask, x: number, y: number) => m.own[Math.round((y - m.g.y0) / m.g.step) * m.g.nx + Math.round((x - m.g.x0) / m.g.step)] === 1;

describe('a picked region, told for a view', () => {
  const view = (x: number) => ({ x0: x - 6e3, y0: 996e3, x1: x + 6e3, y1: 1004e3 });
  for (const [what, by, planet] of [['a flat map', 0, false], ['a planet, over its seam', 1.01e6, true]] as const)
    it(`goes into a bay that it was found too coarsely to have: ${what}`, () => {
      const d = map(by, planet);
      const sea = regionAt(d, 1e5 + (by ? 1e6 : 0), 1e5, 5e3)!;
      expect(sea.kind).toBe('sea');
      expect(sea.step).toBeGreaterThan(4e3);
      const m = new RegionNear(d, sea).tell(view(1.992e6 + by), 12)!;
      expect(m.g.step).toBeLessThan(120);
      expect(has(m, 1.9915e6 + by, 1e6)).toBe(true);
      expect(has(m, 1.992e6 + by, 1e6)).toBe(false);
      // (the pond is another water)
      expect(has(m, 1.99e6 + by, 1.003e6)).toBe(false);
    });

  it('is told anew only for a view that the last does not serve', () => {
    const d = map(0, false);
    const land = regionAt(d, 1.5e6, 1e6, 5e3)!;
    expect(land.kind).toBe('island');
    const near = new RegionNear(d, land);
    const m = near.tell(view(1.992e6), 12)!;
    expect(has(m, 1.992e6, 1e6)).toBe(false);
    expect(has(m, 1.992e6, 1.0025e6)).toBe(true);
    expect(near.serves(view(1.993e6), 12)).toBe(true);
    expect(near.serves(view(1.999e6), 12)).toBe(false);
    expect(near.serves({ x0: 0, y0: 0, x1: 3e6, y1: 2e6 }, 3e3)).toBe(false);
    expect(near.tell({ x0: 0, y0: 0, x1: 3e6, y1: 2e6 }, 3e3)).toBeNull();
  });
});
