import { describe, expect, it } from 'vitest';
import { flatMap } from '../core/planet';
import type { DetailArea } from '../model/types';
import { DRY_LAND, NO_WATER, TerrainModel } from './TerrainModel';
import { AreaLand, MIDDLE_RATIO, SMALL_RATIO } from './areaLand';
import { Stroke } from './brushes';

/*
 * A place on the lattice has two levels of ground: its fine grid, and a middle one sixteen times
 * as coarse. Broad strokes are sculpted on the middle level, fine ones on the fine; the place's
 * ground is the kernel's relief plus both, and each level keeps only its own hand detail. The
 * middle level shows the place from afar, so it must show the fine level's work too: its detail,
 * its lakes and its biomes, each as the mean of a middle cell.
 */

const LATTICE = 64;

/** A world of 1 km cells with gentle hills; a place of 32 km on it (8 by 8 tiles of the fine grid, a cell of 15.6 m; the middle level's cell 250 m). */
function setup() {
  const w = new TerrainModel({ ...flatMap(128, 128), gridWidth: 128, gridHeight: 128, cellKm: 1 });
  w.height.loadFull(Float32Array.from({ length: w.W * w.H }, (_, k) => 300 + 50 * Math.sin((k % w.W) / 5) * Math.cos(Math.floor(k / w.W) / 7)));
  const place: DetailArea = { id: 'p', name: 'p', kind: 'relief', x: 72, y: 80, w: 32, h: 32, cells: 32 * LATTICE, lattice: LATTICE, createdAt: 0 };
  const a = new AreaLand(w, place);
  a.bake({});
  return { w, a, place, m: a.middle! };
}

const brush = (radiusKm: number) => ({ radiusKm, strength: 1, falloff: 0.5, opacity: 1 });

describe('the middle level of a place', () => {
  it('lies over the place’s frame taken outwards to its own tiles, sixteen fine cells to one of its own', () => {
    const { a, m } = setup();
    expect(m).not.toBeNull();
    expect(m.owner).toBe(a);
    expect(m.cellKm).toBeCloseTo(a.cellKm * MIDDLE_RATIO, 12);
    // (the place: the world's cells 72 … 104 east, 80 … 112 south; its tiles are 64 of them: 64 … 128 both ways)
    expect(m.rect).toEqual({ x: 64, y: 64, w: 64, h: 64 });
    expect(m.frame).toEqual({ x0: 32, y0: 64, x1: 160, y1: 192 });
    expect(m.holds(73, 81)).toBe(true);
    expect(m.holds(66, 81)).toBe(false);
    // (a stroke on it fades out at the place's frame, not at its own)
    expect(m.edgeWeight(32, 100)).toBe(0);
    expect(m.edgeWeight(40, 100)).toBe(1);
    a.dispose();
  });

  it('shows what is sculpted on the fine level, as the mean of each of its cells, while the stroke is still on', () => {
    const { a, m } = setup();
    // (the fine cells 1024 … 1040 are the middle cell 32 + 64 = 96 east, 64 + 64 = 128 south)
    const before = m.model.height.get(96, 128);
    const stroke = new Stroke(a.model, 'raise', brush(1));
    stroke.dab(1032.5, 1032.5);
    let mean = 0;
    for (let j = 1024; j < 1040; j++) for (let i = 1024; i < 1040; i++) mean += a.model.height.get(i, j);
    mean /= 256;
    const lifted = m.model.height.get(96, 128);
    expect(lifted).toBeGreaterThan(before + 1);
    // (the middle level's kernel relief is the world's enlarged to its cell, the fine level's to its own: near enough the same ground)
    expect(lifted).toBeCloseTo(mean, 0);
    // (and it keeps none of it: the detail is the fine level's)
    stroke.finish();
    a.settle();
    m.settle();
    expect(m.workTiles()).toEqual([]);
    expect(a.workTiles().length).toBeGreaterThan(0);
    expect(m.model.height.get(96, 128)).toBeCloseTo(lifted, 4);
    a.dispose();
  });

  it('takes broad strokes of its own, which the fine level shows enlarged smoothly and keeps nothing of', () => {
    const { a, m } = setup();
    const far = a.model.height.get(300, 300);
    const at = a.model.height.get(1032, 1032);
    const beside = a.model.height.get(1040, 1032);
    const stroke = new Stroke(m.model, 'raise', brush(3));
    stroke.dab(96.5, 128.5);
    // (seen on the fine level at once, the stroke still on)
    const live = a.model.height.get(1032, 1032);
    expect(live).toBeGreaterThan(at + 5);
    const change = stroke.finish()!;
    m.settle();
    const raised = a.model.height.get(1032, 1032);
    expect(raised).toBeCloseTo(live, 4);
    // (smoothly: the next fine cells rise nearly as much, not by a middle cell's step)
    const lift = raised - at;
    expect(Math.abs(a.model.height.get(1040, 1032) - beside - lift)).toBeLessThan(lift * 0.05);
    expect(a.model.height.get(300, 300)).toBe(far);
    a.settle();
    expect(a.workTiles()).toEqual([]);
    expect(m.workTiles().length).toBeGreaterThan(0);
    // (undone on the middle level, the fine ground is as it was)
    m.model.applyTiles(change, 'before');
    m.settle();
    expect(a.model.height.get(1032, 1032)).toBeCloseTo(at, 5);
    expect(m.workTiles()).toEqual([]);
    a.dispose();
  });

  it('adds both: a fine stroke on a broad one rides on it, and each level keeps its own', () => {
    const { a, m } = setup();
    const at = a.model.height.get(1032, 1032);
    const broad = new Stroke(m.model, 'raise', brush(3));
    broad.dab(96.5, 128.5);
    broad.finish();
    m.settle();
    const afterBroad = a.model.height.get(1032, 1032);
    const fine = new Stroke(a.model, 'raise', brush(0.2));
    fine.dab(1032.5, 1032.5);
    fine.finish();
    a.settle();
    const both = a.model.height.get(1032, 1032);
    expect(both).toBeGreaterThan(afterBroad + 1);
    // (the fine detail is what the fine stroke added, no more: the broad lift is not in it)
    const k = a.model.height.key(4, 4);
    const d = a.detailTile(k)!;
    expect(d[(1032 - 1024) * 256 + (1032 - 1024)]).toBeCloseTo(both - afterBroad, 3);
    expect(afterBroad - at).toBeGreaterThan(5);
    // (let go of and made again, the ground is the same)
    a.trim(() => false);
    expect(a.model.height.get(1032, 1032)).toBeCloseTo(both, 3);
    a.dispose();
  });

  it('shows the lakes made in the place and the biomes painted in it', () => {
    const { a, m } = setup();
    // (a lake over the fine cells 1024 … 1088 both ways: the middle cells 96 … 100 east, 128 … 132 south)
    const lake = new Float32Array(256 * 256).fill(NO_WATER);
    for (let j = 0; j < 64; j++) for (let i = 0; i < 64; i++) lake[j * 256 + i] = 420;
    a.setOwnLakes(new Map([[a.model.lake.key(4, 4), lake]]));
    expect(m.model.lake.get(97, 129)).toBe(420);
    expect(m.model.lake.get(101, 129)).toBe(NO_WATER);
    // (a biome painted over the same ground: the biomes' grid is half as fine, the fine cells 512 … 544 of it)
    const C = a.model.biome.channels;
    const own = new Uint8Array(128 * 128 * (C + 1));
    for (let j = 0; j < 32; j++)
      for (let i = 0; i < 32; i++) {
        const o = (j * 128 + i) * (C + 1);
        own[o + 3] = 200;
        own[o + C] = 1;
      }
    a.setOwnBiomes(new Map([[a.model.biome.key(4, 4), own]]));
    // (the middle level's biome cells 48 … 50 east, 64 … 66 south)
    expect(m.model.biome.get(48, 64, 3)).toBe(200);
    expect(m.model.biome.get(49, 65, 3)).toBe(200);
    expect(m.model.biome.get(51, 64, 3)).toBe(0);
    a.dispose();
  });

  it('is laid with the place in another frame, its own work where it was in the world', () => {
    const { a, m, place } = setup();
    const stroke = new Stroke(m.model, 'raise', brush(3));
    stroke.dab(96.5, 128.5);
    stroke.finish();
    m.settle();
    const [wx, wy] = a.toWorld(1032.5, 1032.5);
    const raised = a.model.height.get(1032, 1032);
    // (drawn out westwards by 8 of the world's cells)
    a.reframe({ ...place, x: 64, w: 40, cells: 40 * LATTICE });
    expect(a.middle).toBe(m);
    expect(m.frame).toEqual({ x0: 0, y0: 64, x1: 160, y1: 192 });
    const [ax, ay] = a.toArea(wx, wy);
    expect(a.model.height.get(Math.floor(ax), Math.floor(ay))).toBeCloseTo(raised, 3);
    a.dispose();
  });
});

/*
 * On a small map (its cell under some 45 m) a middle level would be no finer than the world, and a
 * place has none: nothing is sculpted on one. It is shown from afar by a level that is nothing
 * but a coarser picture of its fine grid: whole on the screen, a place may hold thousands of tiles.
 */
describe('a place of a small map', () => {
  /** A world 5 km across, a cell of 4.9 m, wooded; a place over the whole of it: 16 by 16 tiles of the fine grid, 4 by 4 of the level from afar. */
  function small() {
    const w = new TerrainModel({ ...flatMap(5, 5), gridWidth: 1024, gridHeight: 1024 });
    w.height.loadFull(new Float32Array(w.W * w.H).fill(100));
    const wood = new Uint8Array(512 * 512 * w.biome.channels);
    for (let i = 0; i < 512 * 512; i++) wood[i * w.biome.channels + 1] = 255;
    w.biome.loadFull(wood);
    const a = new AreaLand(w, { id: 'p', name: 'p', kind: 'relief', x: 0, y: 0, w: 1024, h: 1024, cells: 4096, lattice: 4, createdAt: 0 });
    a.bake({});
    return { a, far: a.afar! };
  }
  const paint = (a: AreaLand) => new Stroke(a.model, 'paint', brush(0.2), { biome: 0, seed: 1 });

  it('has no middle level, and one that only shows it', () => {
    const { a, far } = small();
    expect(a.middle).toBeNull();
    expect(far.ratio).toBe(SMALL_RATIO);
    expect(far.owner).toBe(a);
    expect([a.model.height.NX, far.model.height.NX]).toEqual([16, 4]);
    expect(a.workAfar().size).toBe(0);
    a.dispose();
  });

  it('shows from afar a biome painted in it, while the stroke is on, ended and undone', () => {
    const { a, far } = small();
    // (the fine cell 1536, 2560 is the far level's 384, 640, its biomes' 192, 320)
    const at = () => [far.model.biome.get(192, 320, 0), far.model.biome.get(192, 320, 1)];
    expect(at()).toEqual([0, 255]);
    const stroke = paint(a);
    for (let i = 0; i < 6; i++) stroke.dab(1536, 2560);
    const live = at();
    expect(live[0]).toBeGreaterThan(200);
    expect([...a.workAfar()]).toEqual([2 * 4 + 1]);
    // (let go of all that is not shown, what the stroke has painted stays)
    a.trim(() => false);
    const own = a.adoptBiomes(stroke.finish()!)!;
    expect(Math.abs(at()[0] - live[0])).toBeLessThanOrEqual(1);
    // (let go of and made again, the same)
    far.forget();
    expect(Math.abs(at()[0] - live[0])).toBeLessThanOrEqual(1);
    expect(far.model.biome.get(20, 20, 1)).toBe(255);
    a.setOwnBiomes(own.before);
    expect(at()).toEqual([0, 255]);
    expect(a.workAfar().size).toBe(0);
    a.dispose();
  });

  it('shows from afar the ground sculpted in it, its lakes and its dry land under the sea’s level, and keeps none of it', () => {
    const { a, far } = small();
    const stroke = new Stroke(a.model, 'raise', brush(0.2));
    for (let i = 0; i < 5; i++) stroke.dab(1200, 2200);
    const live = far.model.height.get(300, 550);
    expect(live).toBeGreaterThan(101);
    expect(live).toBeCloseTo(a.model.height.get(1202, 2202), 1);
    stroke.finish();
    a.settle();
    expect(far.model.height.get(300, 550)).toBeCloseTo(live, 3);
    const lake = new Float32Array(256 * 256).fill(NO_WATER);
    for (let j = 0; j < 64; j++) for (let i = 0; i < 128; i++) lake[j * 256 + i] = i < 64 ? 120 : DRY_LAND;
    a.setOwnLakes(new Map([[a.model.lake.key(4, 4), lake]]));
    expect([far.model.lake.get(258, 258), far.model.lake.get(258 + 16, 258), far.model.lake.get(258 + 32, 258)]).toEqual([120, DRY_LAND, NO_WATER]);
    expect(far.workTiles()).toEqual([]);
    expect(far.model.persistDirty.height.size).toBe(0);
    a.dispose();
  });
});
