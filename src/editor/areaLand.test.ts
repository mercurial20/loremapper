import { describe, expect, it } from 'vitest';
import { flatMap } from '../core/planet';
import type { DetailArea } from '../model/types';
import { TerrainModel } from '../terrain/TerrainModel';
import { AreaLand } from './areaLand';

/** A flat 500 km world with gentle hills, and a 2 km area on it. */
function setup() {
  const world = new TerrainModel(flatMap(500, 500));
  const g = world.height;
  const full = new Float32Array(world.W * world.H);
  for (let y = 0; y < world.H; y++) for (let x = 0; x < world.W; x++) full[y * world.W + x] = 300 + 40 * Math.sin(x / 13) * Math.cos(y / 17);
  g.loadFull(full);
  const area: DetailArea = { id: 'a', name: 'a', kind: 'relief', x: 1000, y: 1000, w: 8, h: 8, cells: 1024, createdAt: 0 };
  return { world, area };
}

const at = (land: AreaLand, x: number, y: number) => land.model.height.get(x, y);

describe('a detail area’s land', () => {
  it('keeps only its hand detail, and reads it back over the world’s relief', () => {
    const { world, area } = setup();
    const land = new AreaLand(world, area);
    land.bake({});
    const base = at(land, 500, 500);
    land.model.height.ensureTile(1, 1)[244 * 256 + 244] += 7;
    const k = land.model.height.key(1, 1);
    const detail = land.detailTile(k)!;
    expect(detail[244 * 256 + 244]).toBeCloseTo(7, 4);
    expect(detail[0]).toBe(0);
    const again = new AreaLand(world, area);
    again.load(new Map([[k, detail]]), {});
    expect(at(again, 500, 500)).toBeCloseTo(base + 7, 4);
  });

  it('lets its detail ride on the land when the world rises under it, or resets it', () => {
    for (const mode of ['keep', 'reset'] as const) {
      const { world, area } = setup();
      const land = new AreaLand(world, area);
      land.bake({});
      const before = at(land, 500, 500);
      land.model.height.ensureTile(1, 1)[244 * 256 + 244] += 7;
      // the world raised by 10 m all round the area
      for (const t of world.height.tiles.values()) for (let i = 0; i < t.length; i++) t[i] += 10;
      const change = land.rebase({}, mode);
      expect(change).not.toBeNull();
      expect(at(land, 500, 500)).toBeCloseTo(before + 10 + (mode === 'keep' ? 7 : 0), 3);
      // and back as it was with the undo record
      land.model.applyTiles(change!, 'before');
      expect(at(land, 500, 500)).toBeCloseTo(before + 7, 3);
    }
  });

  it('fades a brush out at its edge', () => {
    const { world, area } = setup();
    const land = new AreaLand(world, area);
    expect(land.edgeWeight(0, 500)).toBe(0);
    expect(land.edgeWeight(500, 500)).toBe(1);
    expect(land.edgeWeight(20, 500)).toBeGreaterThan(0);
    expect(land.edgeWeight(20, 500)).toBeLessThan(1);
  });
});
