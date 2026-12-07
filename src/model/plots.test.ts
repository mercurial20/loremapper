import { describe, expect, it } from 'vitest';
import { withBuildings, type Building } from './buildings';
import { builtOn, withPlots, type Plot } from './plots';
import type { DetailArea } from './types';

describe('whether anything stands in a place', () => {
  const place: DetailArea = { id: 'a', name: 'A', kind: 'relief', x: 0, y: 0, w: 8, h: 8, cells: 1024, createdAt: 0 };
  const house = { id: 'b' } as Building;
  const garden = { id: 'p' } as Plot;

  it('is told by its buildings and its plots', () => {
    expect(builtOn(undefined)).toBe(false);
    expect(builtOn(place)).toBe(false);
    expect(builtOn(withBuildings(place, { b: house }))).toBe(true);
    expect(builtOn(withPlots(place, { p: garden }))).toBe(true);
  });

  it('is not so of a place whose last building was taken away', () => {
    expect(builtOn(withBuildings(withBuildings(place, { b: house }), {}))).toBe(false);
    expect(builtOn(withPlots(withBuildings(place, {}), {}))).toBe(false);
  });
});
