import { describe, expect, it } from 'vitest';
import { flatMap } from '../core/planet';
import type { DetailArea, PathFeature } from '../model/types';
import { DRY_LAND, NO_WATER, TerrainModel } from './TerrainModel';
import { AreaLand } from './areaLand';
import { Stroke } from './brushes';

/*
 * A place on the world's lattice (see model/areas.ts) is never held whole: a tile of it is made
 * when it is looked at. What it shows must be what an area with the same grid, held whole, shows:
 * the same kernel's relief with the rivers' beds cut, the same biomes and painted water, the same
 * lakes; and what is made in it must be kept by its hand detail, tile by tile, and come back.
 */

const LATTICE = 32;

/** A world of 1 km cells: hills, a sea in the south, a lake, painted biomes and water, and a broad river. */
function world() {
  const w = new TerrainModel({ ...flatMap(128, 128), gridWidth: 128, gridHeight: 128, cellKm: 1 });
  w.height.loadFull(Float32Array.from({ length: w.W * w.H }, (_, k) => {
    const x = k % w.W;
    const y = Math.floor(k / w.W);
    return y >= 100 ? -30 : 200 + 60 * Math.sin(x / 3.1) * Math.cos(y / 2.3) + 15 * Math.sin(x * 1.7 + y);
  }));
  // (a lake of the world over a few cells, its level above the ground there)
  for (const [x, y] of [[50, 60], [51, 60], [50, 61], [51, 61], [52, 61]]) {
    const t = w.lake.ensureTile((x / w.TS) | 0, (y / w.TS) | 0);
    t[(y % w.TS) * w.TS + (x % w.TS)] = 260;
  }
  // (a mark of dry land)
  w.lake.ensureTile((70 / w.TS) | 0, (66 / w.TS) | 0)[(66 % w.TS) * w.TS + (70 % w.TS)] = DRY_LAND;
  // (biomes and painted water about the place)
  for (let y = 24; y < 40; y++)
    for (let x = 20; x < 40; x++) {
      const b = w.biome.ensureTile((x / w.biome.TS) | 0, (y / w.biome.TS) | 0);
      const o = ((y % w.biome.TS) * w.biome.TS + (x % w.biome.TS)) * w.biome.channels;
      b[o + ((x + y) % 3)] = 200;
      b[o + 5] = 55;
    }
  for (let y = 110; y < 150; y++)
    for (let x = 100; x < 160; x++) {
      const g = w.water;
      g.ensureTile((x / g.TS) | 0, (y / g.TS) | 0)[(y % g.TS) * g.TS + (x % g.TS)] = (x * 7 + y * 3) % 256;
    }
  return w;
}

const river: PathFeature = { id: 'r', kind: 'river', points: [[58.5, 20.5], [57.5, 52.5], [60.5, 64.5], [59.5, 99.5]], width: 1.2, physicalWidth: true, color: '#4f86ad', style: 'solid', taper: false, outlet: { kind: 'water' }, name: '', nameVisible: false, flow: [1, 1, 1, 1] } as unknown as PathFeature;
const paths = { r: river };

/** A place of 24 by 16 km on the lattice (3 by 2 tiles), and an area with the same grid held whole. */
function pair(w = world()) {
  const frame = { x: 48, y: 56, w: 24, h: 16 };
  const place: DetailArea = { id: 'p', name: 'p', kind: 'relief', ...frame, cells: 24 * LATTICE, lattice: LATTICE, createdAt: 0 };
  const whole: DetailArea = { id: 'w', name: 'w', kind: 'relief', ...frame, cells: 24 * LATTICE, createdAt: 0 };
  const a = new AreaLand(w, place);
  a.bake(paths);
  a.syncRivers(paths, false);
  a.derive();
  const b = new AreaLand(w, whole);
  b.syncRivers(paths, false);
  b.bake(paths);
  b.derive();
  return { w, a, b, place };
}

function differing(a: TerrainModel, b: TerrainModel, layer: 'height' | 'biome' | 'water' | 'lake'): number {
  const ga = a.grid(layer);
  const gb = b.grid(layer);
  let n = 0;
  for (let y = 0; y < ga.H; y++) for (let x = 0; x < ga.W; x++) for (let c = 0; c < ga.channels; c++) if (ga.get(x, y, c) !== gb.get(x, y, c)) n++;
  return n;
}

describe('a place on the lattice', () => {
  it('has the lattice’s grid: the world’s cells divided, in whole tiles', () => {
    const { a, b } = pair();
    expect(a.sparse).toBe(true);
    expect([a.nx, a.ny]).toEqual([768, 512]);
    expect([b.nx, b.ny]).toEqual([768, 512]);
    expect(a.cellKm).toBeCloseTo(1 / LATTICE, 12);
    expect(a.sx).toBe(LATTICE);
    b.dispose();
    a.dispose();
  });

  it('holds nothing until it is looked at, then the tile looked at', () => {
    const { a } = pair();
    expect(a.heldTiles).toBe(0);
    a.model.height.get(300, 300);
    expect(a.heldTiles).toBe(1);
    a.dispose();
  });

  it('shows the relief an area with the same grid shows, to the bit: the kernel’s, with the rivers’ beds cut', () => {
    const { a, b } = pair();
    expect(differing(a.model, b.model, 'height')).toBe(0);
    // (the river's bed is cut in it: its middle lies lower than the land a breadth off)
    const [rx, ry] = a.toArea(57.5, 60);
    expect(a.model.height.get(Math.floor(rx), Math.floor(ry))).toBeLessThan(a.model.height.get(Math.floor(rx) + 60, Math.floor(ry)) + 30);
    a.dispose();
    b.dispose();
  });

  it('shows the world’s biomes and painted water as that area does', () => {
    const { a, b } = pair();
    expect(differing(a.model, b.model, 'biome')).toBe(0);
    expect(differing(a.model, b.model, 'water')).toBe(0);
    a.dispose();
    b.dispose();
  });

  it('shows the world’s lakes and its marks of dry land as that area does, and no water of its own for a river', () => {
    const { a, b } = pair();
    const ga = a.model.lake;
    const gb = b.model.lake;
    let lake = 0;
    let dry = 0;
    let river = 0;
    let other = 0;
    for (let y = 0; y < gb.H; y++)
      for (let x = 0; x < gb.W; x++) {
        const va = ga.get(x, y);
        const vb = gb.get(x, y);
        if (va === vb) {
          if (va === DRY_LAND) dry++;
          else if (va !== NO_WATER) lake++;
        }
        // (the area held whole stands its broad river in its bed as water: the place draws the
        // river by the world's own field, as the world does, and holds no water for it)
        else if (va === NO_WATER || va === DRY_LAND) river++;
        else other++;
      }
    expect(lake).toBeGreaterThan(1000);
    expect(dry).toBeGreaterThan(100);
    expect(river).toBeGreaterThan(1000);
    expect(other).toBe(0);
    expect(a.wideRivers).toEqual([]);
    expect(a.flowField(64)).toBeNull();
    a.dispose();
    b.dispose();
  });

  it('lets go of tiles and makes them again the same', () => {
    const { a, b } = pair();
    // (every cell asked for: the layer holds only the tiles looked at)
    const lakes = Float32Array.from({ length: a.model.W * a.model.H }, (_, k) => a.model.lake.get(k % a.model.W, Math.floor(k / a.model.W)));
    a.trim(() => false);
    a.model.height.get(10, 10);
    a.model.height.get(600, 400);
    a.model.lake.get(300, 150);
    expect(a.heldTiles).toBeGreaterThan(1);
    a.trim((tx, ty) => tx === 0 && ty === 0);
    expect(a.heldTiles).toBe(1);
    expect(a.model.lake.tiles.size).toBe(0);
    expect(differing(a.model, b.model, 'height')).toBe(0);
    let differ = 0;
    for (let y = 0; y < a.model.H; y++) for (let x = 0; x < a.model.W; x++) if (a.model.lake.get(x, y) !== lakes[y * a.model.W + x]) differ++;
    expect(differ).toBe(0);
    a.dispose();
    b.dispose();
  });

  it('keeps what is sculpted in it as hand detail of the tiles sculpted, and nothing of the others', () => {
    const { a, w, place } = pair();
    const m = a.model;
    const before = m.height.get(300, 300);
    const far = m.height.get(700, 100);
    const stroke = new Stroke(m, 'raise', { radiusKm: 0.6, strength: 1, falloff: 0.5, opacity: 1 });
    stroke.dab(300.5, 300.5);
    const change = stroke.finish()!;
    expect(change).not.toBeNull();
    const raised = m.height.get(300, 300);
    expect(raised).toBeGreaterThan(before + 1);
    // (while the stroke's tiles are not told yet they are not let go of)
    a.trim(() => false);
    expect(a.heldTiles).toBe(change.after.size);
    a.settle();
    const touched = [...change.after.keys()];
    expect(touched.length).toBeGreaterThan(0);
    for (const k of touched) expect(a.detailTile(k)).not.toBeNull();
    // (a tile the stroke did not reach has no detail to keep)
    expect(a.detailTile(m.height.key(2, 0))).toBeNull();
    // (let go of, the tile comes back as it was sculpted; kept and loaded into the place made anew, the same)
    a.trim(() => false);
    expect(a.heldTiles).toBe(0);
    expect(m.height.get(300, 300)).toBeCloseTo(raised, 3);
    const kept = new Map(touched.map((k) => [a.storeIndex(k), a.detailTile(k)!] as const));
    const again = new AreaLand(w, place);
    again.load(again.fromStore(kept), paths);
    expect(again.model.height.get(300, 300)).toBeCloseTo(raised, 3);
    expect(again.model.height.get(700, 100)).toBe(far);
    // (undone, the tile has no detail any more)
    m.applyTiles(change, 'before');
    a.settle();
    for (const k of touched) expect(a.detailTile(k)).toBeNull();
    expect(m.height.get(300, 300)).toBe(before);
    a.dispose();
    again.dispose();
  });

  it('keeps a tile under the lattice’s own tile, so that another frame over the same ground reads it where it lies', () => {
    const { a, w } = pair();
    const m = a.model;
    const stroke = new Stroke(m, 'raise', { radiusKm: 0.5, strength: 1, falloff: 0.5, opacity: 1 });
    // (in the place's tile (1, 1): the world's cells 56 … 64 east, 64 … 72 south)
    stroke.dab(400.5, 400.5);
    const change = stroke.finish()!;
    a.settle();
    const [wx, wy] = a.toWorld(400.5, 400.5);
    const raised = m.height.get(400, 400);
    const kept = new Map([...change.after.keys()].map((k) => [a.storeIndex(k), a.detailTile(k)!] as const));
    // (a frame that begins a tile farther west and north, and is larger)
    const moved: DetailArea = { id: 'q', name: 'q', kind: 'relief', x: 40, y: 48, w: 40, h: 32, cells: 40 * LATTICE, lattice: LATTICE, createdAt: 0 };
    const b = new AreaLand(w, moved);
    b.load(b.fromStore(kept), paths);
    const [bx, by] = b.toArea(wx, wy);
    expect(b.model.height.get(Math.floor(bx), Math.floor(by))).toBeCloseTo(raised, 3);
    a.dispose();
    b.dispose();
  });

  it('lets its detail ride on the land when the world rises under it', () => {
    const { a, w } = pair();
    const m = a.model;
    const before = m.height.get(300, 300);
    const stroke = new Stroke(m, 'raise', { radiusKm: 0.6, strength: 1, falloff: 0.5, opacity: 1 });
    stroke.dab(300.5, 300.5);
    stroke.finish();
    a.settle();
    const lift = m.height.get(300, 300) - before;
    for (const t of w.height.tiles.values()) for (let i = 0; i < t.length; i++) t[i] += 10;
    expect(a.rebase(paths, 'keep')).toBeNull();
    expect(m.height.get(300, 300)).toBeCloseTo(before + 10 + lift, 2);
    expect(m.height.get(700, 100)).toBeCloseTo(new AreaLand(w, { ...a.rect, id: 'z', name: 'z', kind: 'relief', cells: 768, lattice: LATTICE, createdAt: 0 }).model.height.get(700, 100), 6);
    a.dispose();
  });

  it('fades a brush out over the same narrow band whatever its size', () => {
    const { a } = pair();
    expect(a.edgeWeight(0, 300)).toBe(0);
    expect(a.edgeWeight(12, 300)).toBeGreaterThan(0);
    expect(a.edgeWeight(12, 300)).toBeLessThan(1);
    expect(a.edgeWeight(30, 300)).toBe(1);
    a.dispose();
  });

  it('is laid in another frame as the same place: work left outside is hidden, not lost, and shown again when the frame takes it in', () => {
    const { a, w, place } = pair();
    const stroke = new Stroke(a.model, 'raise', { radiusKm: 0.5, strength: 1, falloff: 0.5, opacity: 1 });
    // (in the place's tile (1, 1): the world's cells 56 … 64 east, 64 … 72 south)
    stroke.dab(400.5, 400.5);
    const change = stroke.finish()!;
    a.settle();
    const [wx, wy] = a.toWorld(400.5, 400.5);
    const raised = a.model.height.get(400, 400);
    const index = a.storeIndex(a.model.height.key(1, 1));
    const was = a.model;
    // (drawn in to its eastern tile: the world's cells 64 … 72 east)
    a.reframe({ ...place, x: 64, w: 8, cells: 16 * LATTICE });
    expect(a.model).not.toBe(was);
    expect([a.nx, a.ny]).toEqual([256, 512]);
    expect(a.hiddenTiles).toBe(1);
    expect(a.workTiles()).toEqual([]);
    // (the work was not kept yet: it is still to be kept, under the lattice's tile it lies in)
    expect(a.beyondIsDirty).toBe(true);
    // (the land it shows now is the kernel's there, as a place made for that frame shows it)
    const fresh = new AreaLand(w, { ...place, id: 'n', x: 64, w: 8, cells: 16 * LATTICE });
    fresh.bake(paths);
    expect(differing(a.model, fresh.model, 'height')).toBe(0);
    const taken = a.takeBeyondDirty();
    expect([...taken.detail.keys()]).toEqual([index]);
    expect(a.beyondIsDirty).toBe(false);
    // (drawn out again, and farther west than it was: the work is where it lay in the world)
    a.reframe({ ...place, x: 40, w: 32, cells: 32 * LATTICE });
    expect(a.hiddenTiles).toBe(0);
    const [bx, by] = a.toArea(wx, wy);
    expect(a.model.height.get(Math.floor(bx), Math.floor(by))).toBeCloseTo(raised, 3);
    expect(a.storeIndex(a.model.height.key(Math.floor(bx / 256), Math.floor(by / 256)))).toBe(index);
    // (back in the frame it was sculpted in, the stroke is undone by its own record)
    a.reframe(place);
    expect(a.model.height.get(400, 400)).toBeCloseTo(raised, 3);
    a.model.applyTiles(change, 'before');
    a.settle();
    expect(a.workTiles()).toEqual([]);
    expect(a.detailTile(a.model.height.key(1, 1))).toBeNull();
    a.dispose();
    fresh.dispose();
  });

  it('holds work kept outside its frame as hidden when it is opened', () => {
    const { a, w, place } = pair();
    const stroke = new Stroke(a.model, 'raise', { radiusKm: 0.5, strength: 1, falloff: 0.5, opacity: 1 });
    stroke.dab(400.5, 400.5);
    const change = stroke.finish()!;
    a.settle();
    const kept = new Map([...change.after.keys()].map((k) => [a.storeIndex(k), a.detailTile(k)!] as const));
    const raised = a.model.height.get(400, 400);
    // (opened with a frame that leaves the work outside, then drawn out over it)
    const b = new AreaLand(w, { ...place, x: 64, w: 8, cells: 16 * LATTICE });
    b.load(b.fromStore(kept, 'detail'), paths);
    expect(b.hiddenTiles).toBe(kept.size);
    expect(b.beyondIsDirty).toBe(false);
    b.reframe(place);
    expect(b.hiddenTiles).toBe(0);
    expect(b.model.height.get(400, 400)).toBeCloseTo(raised, 3);
    a.dispose();
    b.dispose();
  });
});
