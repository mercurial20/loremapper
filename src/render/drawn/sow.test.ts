import { describe, expect, it } from 'vitest';
import { emptyDrawn, type DrawnDoc } from '../../model/drawn/types';
import { BED, SORTS, sowPiece, spot, THING } from './sow';

const TREES = SORTS[0];
/** A wood by a river, and a meadow about it. */
const wood = (): DrawnDoc => ({
  ...emptyDrawn('t', 400_000, 400_000, 'land'),
  seed: 1,
  cover: [
    { id: 'a', biome: 'meadow', r: 150_000, pts: [[200_000, 200_000]], density: 1 },
    { id: 'b', biome: 'pine', r: 60_000, pts: [[200_000, 200_000]], density: 1 },
  ],
  lines: { r: { id: 'r', kind: 'river', pts: [[150_000, 190_000], [200_000, 205_000], [260_000, 200_000]], width: 900, wind: 0.5 } },
});
/** All things of some pieces that stand at the piece's scale (`next`: at the next coarser), by their place. */
const standing = (doc: DrawnDoc, level: number, i0: number, i1: number, j0: number, j1: number, next = false) => {
  const out = new Map<string, number>();
  const [w, h] = [BED[0] * TREES.step[0] * 2 ** level, BED[1] * TREES.step[1] * 2 ** level];
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      const { things } = sowPiece(doc, 0, level, i, j);
      for (let k = 0; k < things.length; k += THING) {
        const tall = things[k + (next ? 3 : 2)];
        if (tall) out.set(`${Math.round(i * w + things[k])},${Math.round(j * h + things[k + 1])}`, tall);
      }
    }
  return out;
};

describe('where things grow', () => {
  it('has every place of a coarse lattice among those of the next finer one', () => {
    for (let level = 1; level < 8; level++)
      for (let n = 0; n < 200; n++) {
        const [i, j] = [1000 + (n % 20), 3000 + Math.floor(n / 20)];
        const far = spot(TREES, level, i, j);
        const near = [0, 1, 2, 3].map((q) => spot(TREES, level - 1, 2 * i + (q & 1), 2 * j + (q >> 1))).filter((s) => s.elder);
        expect(near.length).toBe(1);
        expect([near[0].x, near[0].y]).toEqual([far.x, far.y]);
      }
  });

  it('shows the same wood at the moment one scale goes over to the next', () => {
    const doc = wood();
    const level = 5;
    const i = Math.floor(200_000 / (BED[0] * TREES.step[0] * 2 ** (level + 1)));
    const j = Math.floor(200_000 / (BED[1] * TREES.step[1] * 2 ** (level + 1)));
    const far = standing(doc, level + 1, i, i, j, j);
    const near = standing(doc, level, 2 * i, 2 * i + 1, 2 * j, 2 * j + 1, true);
    expect(far.size).toBeGreaterThan(50);
    expect(near.size).toBe(far.size);
    // (a place is told from its piece's corner in short floats: the same to a hand's breadth)
    const at = (m: Map<string, number>) => [...m].map(([k, tall]) => [...k.split(',').map(Number), tall]).sort((a, b) => a[2] - b[2]);
    const [a, b] = [at(far), at(near)];
    a.forEach((p, k) => {
      expect(Math.hypot(p[0] - b[k][0], p[1] - b[k][1])).toBeLessThan(3);
      expect(p[2]).toBeCloseTo(b[k][2], 3);
    });
  });

  it('has more of it the nearer one comes', () => {
    const doc = wood();
    const now = standing(doc, 5, 6, 7, 6, 7);
    const then = standing(doc, 5, 6, 7, 6, 7, true);
    expect(now.size).toBeGreaterThan(then.size * 2);
  });
});
