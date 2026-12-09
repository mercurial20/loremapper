import { describe, expect, it, vi } from 'vitest';
import { flatMap } from '../core/planet';
import type { DetailArea, PathFeature } from '../model/types';
import { TerrainModel } from './TerrainModel';
import { AreaLand, kernelOf, KERNEL_VERSION } from './areaLand';
import { KERNEL_V2 } from './detail/v2';
import { PLACE_FORMAT } from '../model/buildings';
import { AUTO_PLACE_CELLS, AUTO_PLACE_KM } from '../model/areas';
import { Stroke, brushLeast, brushRange } from './brushes';
import { KERNEL_V3, levelOfFrame } from './detail/v3';
import { fineAt } from './pyramid/shore';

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

describe('the kernel a detail area’s relief is made by', () => {
  /** A world of land with a channel one cell wide under the sea’s level across it: the map draws no water there (see drawnHeight.ts). */
  function channelWorld() {
    const world = new TerrainModel(flatMap(500, 500));
    const full = new Float32Array(world.W * world.H);
    for (let y = 0; y < world.H; y++) for (let x = 0; x < world.W; x++) full[y * world.W + x] = y === 1004 ? -1.7 : 5;
    world.height.loadFull(full);
    return world;
  }
  const area: DetailArea = { id: 'a', name: 'a', kind: 'relief', x: 1000, y: 1000, w: 8, h: 8, cells: 256, createdAt: 0 };
  const underSea = (land: AreaLand) => {
    land.bake({});
    let n = 0;
    for (let j = 0; j < land.ny; j++) for (let i = 0; i < land.nx; i++) if (at(land, i, j) < 0) n++;
    return n;
  };

  it('an area made by the second kernel stands on the ground the map draws: no water where the map shows none', () => {
    const land = new AreaLand(channelWorld(), { ...area, baked: { seed: 1, kernel: 2, detail: true } });
    expect(land.kernelVersion).toBe(2);
    expect(underSea(land)).toBe(0);
  });

  it('a new area stands on the land the map shows close up, its shore’s fretting with it: no step at its edge', () => {
    const world = channelWorld();
    const land = new AreaLand(world, area, null, 7.5);
    expect(land.kernelVersion).toBe(KERNEL_V3);
    land.bake({});
    const level = levelOfFrame({ x: area.x, y: area.y, sx: land.sx, sy: land.sy });
    const fine = { at: (i: number, j: number) => world.height.get(i, j), W: world.W, sea: world.seaLevel, seed: 7.5, cellM: world.geo.kmPerCellY * 1000 };
    // (its first and last cells and some in its middle are what the map's pyramid holds at those places)
    for (const [i, j] of [[0, 0], [land.nx - 1, 0], [0, 100], [128, 128], [land.nx - 1, land.ny - 1], [77, 3]])
      expect(at(land, i, j)).toBeCloseTo(fineAt(fine, level, area.x + (i + 0.5) / land.sx, area.y + (j + 0.5) / land.sy), 2);
  });

  it('a place built in keeps the ground it was built on, whatever kernel new places are laid by', () => {
    const built = { ...area, content: { format: PLACE_FORMAT, data: { buildings: { b: {} } } } } as DetailArea;
    // (built in before the kernel was told: version 2, the one there was)
    expect(kernelOf(built)).toBe(KERNEL_V2);
    expect(kernelOf({ ...built, kernel: KERNEL_V3 })).toBe(KERNEL_V3);
    expect(kernelOf({ ...built, kernel: KERNEL_V3, baked: { seed: 1, kernel: 1, detail: true } })).toBe(1);
    expect(kernelOf(area)).toBe(KERNEL_VERSION);
  });

  it('an area worked in before stays on the relief it was made by, as its hand detail stands over that', () => {
    const land = new AreaLand(channelWorld(), { ...area, baked: { seed: 1, kernel: 1, detail: true } });
    expect(land.kernelVersion).toBe(1);
    expect(underSea(land)).toBeGreaterThan(land.nx * 8);
  });
});

describe('biomes painted in a detail area', () => {
  /** How much of a place of the area is a biome, 0 … 255. */
  const share = (land: AreaLand, ax: number, ay: number, biome: number) => land.model.biome.sample(ax / land.model.biome.scale, ay / land.model.biome.scale, biome);

  it('are painted as fine as the area’s grid, are the area’s own, and leave the world’s as they were', () => {
    const { world, area } = setup();
    const land = new AreaLand(world, area);
    land.bake({});
    land.derive();
    // (the area: 8 world cells of about 244 m over 1024 cells, so about 2 m a cell; a brush of 12 m)
    const cellM = land.cellKm * 1000;
    expect(cellM).toBeLessThan(3);
    const stroke = new Stroke(land.model, 'paint', { radiusKm: 0.012, strength: 1, falloff: 0.1, opacity: 1 }, { biome: 2 });
    for (let k = 0; k < 8; k++) stroke.dab(500, 500);
    const change = stroke.finish()!;
    expect(change.layer).toBe('biome');
    const own = land.adoptBiomes(change)!;
    expect(own.after.size).toBeGreaterThan(0);
    expect(land.hasOwnBiomes).toBe(true);
    // (farmland under the brush, none 30 m off: the world's grid, a cell of it some 490 m, could not hold that)
    expect(share(land, 500, 500, 2)).toBeGreaterThan(200);
    expect(share(land, 500 + 30 / cellM, 500, 2)).toBe(0);
    // (the world knows nothing of it)
    expect(world.biome.tiles.size).toBe(0);
    // (taken from the world again, the area keeps what was painted in it)
    land.derive();
    expect(share(land, 500, 500, 2)).toBeGreaterThan(200);
    expect(land.biomesDirty.size).toBeGreaterThan(0);
  });

  it('the world’s biomes show where the area has none of its own, and what is painted or rubbed out in the area stays as it is when the world’s change', () => {
    const { world, area } = setup();
    // (the world: forest all over the area)
    const paintWorld = (biome: number) => {
      const st = new Stroke(world, 'paint', { radiusKm: 6, strength: 1, falloff: 0, opacity: 1 }, { biome });
      for (let k = 0; k < 6; k++) st.dab(area.x + area.w / 2, area.y + area.h / 2);
      st.finish();
    };
    paintWorld(1);
    const land = new AreaLand(world, area);
    land.bake({});
    land.derive();
    expect(share(land, 300, 300, 1)).toBeGreaterThan(200);
    // a clearing rubbed out of the forest in the area, 20 m across
    const stroke = new Stroke(land.model, 'erase', { radiusKm: 0.01, strength: 1, falloff: 0.1, opacity: 1 });
    for (let k = 0; k < 10; k++) stroke.dab(300, 300);
    const own = land.adoptBiomes(stroke.finish()!)!;
    expect(share(land, 300, 300, 1)).toBeLessThan(20);
    expect(share(land, 340, 300, 1)).toBeGreaterThan(200);
    // (the world repainted as grass: the area follows, but for its clearing)
    paintWorld(0);
    land.derive();
    expect(share(land, 340, 300, 0)).toBeGreaterThan(200);
    expect(share(land, 300, 300, 0)).toBeLessThan(20);
    // (the stroke taken back: the clearing goes, the world's shows there again; and done again)
    land.setOwnBiomes(own.before);
    expect(land.hasOwnBiomes).toBe(false);
    expect(share(land, 300, 300, 0)).toBeGreaterThan(200);
    land.setOwnBiomes(own.after);
    expect(share(land, 300, 300, 0)).toBeLessThan(20);
  });

  it('are kept and come back: the tiles as kept, loaded into the area made anew', () => {
    const { world, area } = setup();
    const land = new AreaLand(world, area);
    land.bake({});
    land.derive();
    const stroke = new Stroke(land.model, 'paint', { radiusKm: 0.02, strength: 1, falloff: 0.1, opacity: 1 }, { biome: 3 });
    for (let k = 0; k < 8; k++) stroke.dab(700, 200);
    land.adoptBiomes(stroke.finish()!);
    const kept = new Map([...land.biomesDirty].map((k) => [k, land.ownBiomeTile(k)!.slice()] as const));
    const again = new AreaLand(world, area);
    again.bake({});
    again.loadBiomes(kept);
    again.derive();
    expect(share(again, 700, 200, 3)).toBeGreaterThan(200);
    expect(share(again, 760, 200, 3)).toBe(0);
    expect(again.biomesDirty.size).toBe(0);
  });

  it('a biome brush is never so small that a dab may fall between the cells of the biomes’ grid', () => {
    const { world } = setup();
    // (the biomes' grid is half as fine as the land's: wherever a dab of the least brush falls, it changes a cell)
    const least = brushRange(world.geo, 'paint').min;
    for (const [x, y] of [[100.0, 100.0], [100.99, 100.99], [101.0, 100.5], [100.3, 101.7]]) {
      const st = new Stroke(world, 'paint', { radiusKm: least, strength: 1, falloff: 0, opacity: 1 }, { biome: 1 });
      st.dab(x, y);
      expect(st.finish()).not.toBeNull();
    }
  });
});

describe('which way a detail area’s broad rivers run', () => {
  /** A world of 1 km cells, land north of y = 96; an area of 8 by 12 km on a river running south down x = 48.5, `width` cells wide. */
  const withRiver = (width: number) => {
    const world = new TerrainModel({ ...flatMap(128, 128), gridWidth: 128, gridHeight: 128, cellKm: 1 });
    world.height.loadFull(Float32Array.from({ length: world.W * world.H }, (_, k) => (Math.floor(k / world.W) >= 96 ? -20 : 100)));
    const area: DetailArea = { id: 'a', name: 'a', kind: 'relief', x: 44, y: 84, w: 8, h: 12, cells: 256, createdAt: 0 };
    const path: PathFeature = { id: 'r', kind: 'river', points: [[48.5, 40.5], [48.5, 70.5], [48.5, 95.5]], width, physicalWidth: true, color: '#4f86ad', style: 'solid', taper: false, outlet: { kind: 'water' }, name: '', hidden: false, locked: false };
    const land = new AreaLand(world, area);
    land.syncRivers({ r: path });
    return land;
  };

  it('a broad river, which stands in its bed as water, tells its way over its breadth and nowhere else', () => {
    // (2 km wide: some 43 of the area's cells, more than the rivers' field draws)
    const land = withRiver(2);
    expect(land.wideRivers).not.toBeNull();
    const size = 64;
    const f = land.flowField(size)!;
    expect(f).not.toBeNull();
    const at = (ax: number, ay: number) => {
      const k = (Math.floor((ay / land.ny) * size) * size + Math.floor((ax / land.nx) * size)) * 4;
      return [f[k], f[k + 1], f[k + 2], f[k + 3]];
    };
    // (the river's middle in the area's cells: x = 48.5 of the world; it runs south, +y)
    const [mx] = land.toArea(48.5, 88);
    const [, my] = land.toArea(48.5, 88);
    const [wx, wy, far, half] = at(mx, my);
    // (it runs south; at its middle nothing of its half breadth off; its half breadth, 1 km, more than the byte tells: 255)
    expect(Math.abs(wx - 128)).toBeLessThanOrEqual(2);
    expect(wy).toBeGreaterThan(250);
    expect(far).toBeLessThan(12);
    expect(half).toBe(255);
    // (near its bank: nine tenths of a half breadth off; a breadth and a half off its middle, still within the area: no river told)
    const cellsWide = 2 * land.sx;
    expect(Math.abs(at(mx + cellsWide * 0.45, my)[2] - 92)).toBeLessThan(8);
    expect(mx + cellsWide * 1.6).toBeLessThan(land.nx);
    expect(at(mx + cellsWide * 1.6, my)[3]).toBe(0);
    land.rivers.dispose();
  });

  it('a narrow river is the rivers’ field’s to draw: the area tells no way for it', () => {
    const land = withRiver(0.03);
    expect(land.flowField(64)).toBeNull();
    land.rivers.dispose();
  });
});

describe('a place made by itself under a fine stroke', () => {
  it('holds brushes far finer than the world’s grid does, and every dab of its least brush changes a cell of it', () => {
    const { world, area } = setup();
    // (the world: cells of some 244 m; the place: a kilometre at 2048 cells, half a metre a cell)
    const cellKm = AUTO_PLACE_KM / AUTO_PLACE_CELLS;
    expect(cellKm * 1000).toBeLessThan(0.5);
    for (const group of ['terrain', 'paint', 'erase']) expect(brushLeast(cellKm, group)).toBeLessThan(brushRange(world.geo, group).min / 100);
    // (the same rule as on any grid: the least brush on a grid is the one brushRange gives for it)
    const land = new AreaLand(world, { ...area, w: AUTO_PLACE_KM / world.geo.kmPerCellY, h: AUTO_PLACE_KM / world.geo.kmPerCellY, cells: AUTO_PLACE_CELLS });
    for (const group of ['terrain', 'paint', 'water']) expect(brushLeast(land.cellKm, group)).toBeCloseTo(brushRange(land.model.geo, group).min, 9);
    land.bake({});
    land.derive();
    const least = brushLeast(land.cellKm, 'paint');
    for (const [x, y] of [[700.0, 700.0], [700.99, 700.99], [701.0, 700.5], [700.3, 701.7]]) {
      const st = new Stroke(land.model, 'paint', { radiusKm: least, strength: 1, falloff: 0, opacity: 1 }, { biome: 2 });
      st.dab(x, y);
      expect(st.finish()).not.toBeNull();
    }
  });
});
