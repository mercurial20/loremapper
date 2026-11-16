import { describe, expect, it } from 'vitest';
import { RiverSegments, segmentCrossing, selfCrossing } from './riverSegments';

describe('river segment crossings', () => {
  it('finds a crossing between safe endpoints, but allows a confluence', () => {
    expect(segmentCrossing([0, 0], [2, 2], [0, 2], [2, 0])?.at).toEqual([1, 1]);
    expect(segmentCrossing([0, 0], [1, 1], [0, 2], [2, 0])).toBeNull();
    expect(selfCrossing([[0, 0], [2, 2], [0, 2], [2, 0]], { wraps: false, W: 100 })).toMatchObject({ from: 0, to: 2 });
  });

  it('checks across the planet seam without joining the sides of a flat map', () => {
    for (const wraps of [true, false]) {
      const index = new RiverSegments<string>({ wraps, W: 100 });
      index.add([99, 0], [101, 2], 'main');
      expect(index.first([0, 0], [0, 2])?.value ?? null).toBe(wraps ? 'main' : null);
    }
  });
});
