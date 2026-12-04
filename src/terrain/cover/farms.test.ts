import { describe, expect, it } from 'vitest';
import { coverTile } from './biomes';
import { farmTile, FIELD, fieldAt } from './farms';
import { COVER_TILE_M, FOREST_KINDS, type CoverWorld } from './forest';

describe('the things of farmland', () => {
  // a map of 244 m cells (1000 km over 4096), farmland everywhere but a strip of meadow west of x = 2
  const world = (over: Partial<CoverWorld> = {}): CoverWorld => ({
    W: 4096,
    cellM: 244.140625,
    seed: 51.5,
    forestAt: () => 0,
    landAt: () => true,
    biomeAt: (x, _y, biome) => (biome === 2 ? (x >= 2 ? 1 : 0) : biome === 0 ? (x < 2 ? 1 : 0) : 0),
    ...over,
  });
  const nameOf = (o: { kind: number }) => FOREST_KINDS[o.kind].name;
  /** The things of the tiles over a square of the map, cells. */
  const over = (w: CoverWorld, x0: number, y0: number, x1: number, y1: number) => {
    const out = [];
    const t = (c: number) => Math.floor((c * w.cellM) / COVER_TILE_M);
    for (let ty = t(y0); ty <= t(y1); ty++) for (let tx = t(x0); tx <= t(x1); tx++) out.push(...farmTile(w, tx, ty));
    return out;
  };

  it('a field is of a true size and of every kind somewhere', () => {
    const w = world();
    const kinds = new Set<number>();
    for (let y = 10; y < 16; y += 0.05) for (let x = 10; x < 16; x += 0.05) kinds.add(fieldAt(w, x, y).kind);
    expect([...kinds].sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
    const f = fieldAt(w, 12.3, 12.7);
    expect(f.fieldM).toBeGreaterThan(110);
    expect(f.fieldM).toBeLessThan(220);
    // (a place lies within its field)
    expect(f.across).toBeLessThan(f.fieldM);
    expect(f.along).toBeLessThan(f.fieldM);
    expect(f.edgeM).toBeLessThanOrEqual(f.fieldM / 2);
    // (a 100 km map's cells are of 24 m: its fields are of the same size on the ground)
    const small = fieldAt(world({ cellM: 24.4140625 }), 123, 127);
    expect(small.fieldM).toBeGreaterThan(110);
    expect(small.fieldM).toBeLessThan(220);
  });

  it('orchard trees stand in orchards, in rows, and haystacks on meadows, off the bounds', () => {
    const w = world();
    const all = over(w, 8, 8, 20, 20);
    const trees = all.filter((o) => nameOf(o).startsWith('tree'));
    const stacks = all.filter((o) => nameOf(o).startsWith('haystack'));
    expect(trees.length).toBeGreaterThan(300);
    expect(stacks.length).toBeGreaterThan(20);
    expect(all.length).toBe(trees.length + stacks.length);
    for (const o of trees) {
      const f = fieldAt(w, o.x, o.y);
      expect(f.kind).toBe(FIELD.orchard);
      expect(f.edgeM).toBeGreaterThanOrEqual(4.5);
      // (in its row: within a metre of the row's middle, rows a whole number to the field)
      const rowM = f.fieldM / Math.floor(f.fieldM / 8);
      const off = Math.abs((f.across / rowM) % 1 - 0.5) * rowM;
      expect(off).toBeLessThan(0.6);
    }
    for (const o of stacks) {
      const f = fieldAt(w, o.x, o.y);
      expect(f.kind).toBe(FIELD.meadow);
      expect(f.edgeM).toBeGreaterThanOrEqual(6);
    }
    // (a meadow is mown or grazed: some meadows hold no stack)
    const meadows = new Map<string, boolean>();
    for (let y = 8; y < 20; y += 0.1) for (let x = 8; x < 20; x += 0.1) {
      const f = fieldAt(w, x, y);
      if (f.kind === FIELD.meadow) meadows.set(f.id, f.chance <= 0.5);
    }
    expect([...meadows.values()].some((v) => v)).toBe(true);
    expect([...meadows.values()].some((v) => !v)).toBe(true);
  });

  it('stand on farmland only, on land, out of the forest; the same at every asking; each thing in one tile', () => {
    const w = world();
    expect(over(w, 0, 8, 1.5, 20).length).toBe(0);
    expect(over(world({ landAt: () => false }), 8, 8, 14, 14).length).toBe(0);
    expect(over(world({ forestAt: () => 1 }), 8, 8, 14, 14).length).toBe(0);
    expect(over(world({ biomeAt: undefined }), 8, 8, 14, 14).length).toBe(0);
    const a = over(w, 8, 8, 14, 14);
    expect(over(w, 8, 8, 14, 14)).toEqual(a);
    const places = new Set(a.map((o) => `${o.x.toFixed(4)}/${o.y.toFixed(4)}`));
    expect(places.size).toBe(a.length);
    for (const o of farmTile(w, 40, 40)) {
      expect(Math.floor((o.x * w.cellM) / COVER_TILE_M)).toBe(40);
      expect(Math.floor((o.y * w.cellM) / COVER_TILE_M)).toBe(40);
    }
    // (a tile's things hold farmland's among them)
    const t = (c: number) => Math.floor((c * w.cellM) / COVER_TILE_M);
    let held = 0;
    for (let ty = t(8); ty <= t(14); ty++) for (let tx = t(8); tx <= t(14); tx++) held += coverTile(w, tx, ty).length;
    expect(held).toBe(a.length);
  });
});
