import { describe, expect, it } from 'vitest';
import { defaultPlanet } from '../core/planet';
import { fogMask, layFog } from './fogCover';
import { TerrainModel } from './TerrainModel';

const small = () => new TerrainModel({ ...defaultPlanet(), gridWidth: 512, gridHeight: 256, tileSize: 64 });

describe('fog laid over a thing of the map', () => {
  it('an area is covered whole, with a margin and a soft edge about it', () => {
    const m = small();
    const change = layFog(m, [{ kind: 'area', outline: [[100, 60], [180, 60], [180, 120], [100, 120]], pad: 4 }]);
    expect(change).not.toBeNull();
    expect(m.fogAt(140, 90)).toBe(1);
    expect(m.fogAt(101, 61)).toBe(1);
    // (the margin: just outside the outline is covered too, so the line drawn on it is)
    expect(m.fogAt(97, 90)).toBe(1);
    // (far from it: none)
    expect(m.fogAt(80, 90)).toBe(0);
    expect(m.fogAt(140, 140)).toBe(0);
  });

  it('a line is covered along itself and a spot about itself', () => {
    const m = small();
    layFog(m, [{ kind: 'line', points: [[50, 50], [150, 50], [150, 150]], reach: 6 }, { kind: 'spot', x: 300, y: 100, reach: 10 }]);
    expect(m.fogAt(100, 50)).toBe(1);
    expect(m.fogAt(150, 100)).toBe(1);
    expect(m.fogAt(100, 70)).toBe(0);
    expect(m.fogAt(300, 100)).toBe(1);
    expect(m.fogAt(300, 92)).toBe(1);
    expect(m.fogAt(300, 120)).toBe(0);
  });

  it('the fog already there stays, and laying it again changes nothing', () => {
    const m = small();
    const shape = [{ kind: 'spot' as const, x: 200, y: 100, reach: 12 }];
    const first = layFog(m, shape);
    expect(first).not.toBeNull();
    expect(layFog(m, shape)).toBeNull();
    // a smaller one inside it: nothing to add
    expect(layFog(m, [{ kind: 'spot', x: 200, y: 100, reach: 4 }])).toBeNull();
  });

  it('is undone and done again by its change', () => {
    const m = small();
    const change = layFog(m, [{ kind: 'spot', x: 200, y: 100, reach: 12 }])!;
    m.applyTiles(change, 'before');
    expect(m.fogAt(200, 100)).toBe(0);
    m.applyTiles(change, 'after');
    expect(m.fogAt(200, 100)).toBe(1);
  });

  it('wraps round a planet’s seam', () => {
    const m = small();
    layFog(m, [{ kind: 'spot', x: 510, y: 100, reach: 8 }]);
    expect(m.fogAt(510, 100)).toBe(1);
    expect(m.fogAt(2, 100)).toBe(1);
  });

  it('the mask of nothing is nothing', () => {
    expect(fogMask([], 2)).toBeNull();
    expect(fogMask([{ kind: 'line', points: [], reach: 3 }], 2)).toBeNull();
  });
});
