import { describe, expect, it, vi } from 'vitest';
import { flatMap } from '../core/planet';
import type { DetailArea, PathFeature } from '../model/types';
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

function riverArea() {
  const world = new TerrainModel({ ...flatMap(128, 128), gridWidth: 128, gridHeight: 128, cellKm: 1 });
  world.height.loadFull(Float32Array.from({ length: world.W * world.H }, (_, k) => Math.floor(k / world.W) >= 96 ? -20 : 100));
  const area: DetailArea = { id: 'a', name: 'a', kind: 'relief', x: 44, y: 88, w: 8, h: 12, cells: 256, createdAt: 0 };
  const path: PathFeature = { id: 'r', kind: 'river', points: [[48.5, 40.5], [48.5, 70.5], [48.5, 95.5]], width: 0.03, physicalWidth: true, color: '#4f86ad', style: 'solid', taper: true, outlet: { kind: 'water' }, name: '', hidden: false, locked: false };
  const paths = { r: path }, land = new AreaLand(world, area);
  expect(land.syncRivers(paths)).not.toBeNull();
  return { world, land, paths };
}

describe('a detail area’s land', () => {
  it('leaves river pieces and the lake layer intact after a distant ground or lake edit', () => {
    const { world, land, paths } = riverArea(), sync = vi.spyOn(land.rivers, 'sync');
    const lake = land.model.revision.lake;
    world.height.ensureTile(0, 0)[0] += 20;
    world.lake.ensureTile(0, 0)[0] = 200;
    world.changed('height', { x0: 0, y0: 0, x1: 0, y1: 0 });
    world.changed('lake', { x0: 0, y0: 0, x1: 0, y1: 0 });
    expect(land.syncRivers(paths)).toBeNull();
    expect(sync).not.toHaveBeenCalled();
    expect(land.model.revision.lake).toBe(lake);
    land.rivers.dispose();
  });

  it('keeps the field when recalculated world paths produce identical area pieces', () => {
    const { land, paths } = riverArea(), sync = vi.spyOn(land.rivers, 'sync');
    const lake = land.model.revision.lake;
    expect(land.syncRivers(structuredClone(paths))).toBeNull();
    expect(sync).not.toHaveBeenCalled();
    expect(land.model.revision.lake).toBe(lake);
    // A real course change must still reach the field.
    const moved: PathFeature = { ...paths.r, points: paths.r.points.map(([x, y]) => [x + 1, y]) };
    expect(land.syncRivers({ r: moved })).not.toBeNull();
    expect(sync).toHaveBeenCalledOnce();
    land.rivers.dispose();
  });

  it('keeps equal pieces when a source rerun reinserts its paths in a different order', () => {
    const { land, paths } = riverArea();
    const second: PathFeature = { ...paths.r, id: 'second', points: paths.r.points.map(([x, y]) => [x + 2, y]) };
    land.syncRivers({ ...paths, second });
    const sync = vi.spyOn(land.rivers, 'sync'), lake = land.model.revision.lake;
    expect(land.syncRivers(structuredClone({ second, ...paths }))).toBeNull();
    expect(sync).not.toHaveBeenCalled();
    expect(land.model.revision.lake).toBe(lake);
    land.rivers.dispose();
  });

  it.each(['height', 'lake', 'sea'] as const)('updates a mouth when its local water changes through %s', (layer) => {
    const { world, land, paths } = riverArea();
    if (layer === 'sea') world.updatePlanet({ seaLevel: 200 });
    else {
      const grid = world[layer], tile = grid.ensureTile(0, 0);
      for (let y = 94; y <= 99; y++) for (let x = 46; x <= 51; x++) tile[y * world.TS + x] = layer === 'height' ? -100 : 200;
      world.changed(layer, { x0: 46, y0: 94, x1: 51, y1: 99 });
    }
    expect(land.syncRivers(paths)).not.toBeNull();
    const fresh = new AreaLand(world, { id: 'b', name: 'b', kind: 'relief', ...land.rect, cells: 256, createdAt: 0 });
    fresh.syncRivers(paths);
    expect([...land.rivers.grid.tiles.keys()]).toEqual([...fresh.rivers.grid.tiles.keys()]);
    for (const [key, data] of land.rivers.grid.tiles) expect(data.every((v, i) => v === fresh.rivers.grid.tiles.get(key)![i]), `tile ${key}`).toBe(true);
    land.rivers.dispose(); fresh.rivers.dispose();
  });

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
