import { describe, expect, it } from 'vitest';
import { coverTile } from './biomes';
import { farmTile, FIELD, fieldAt } from './farms';
import { COVER_TILE_M, FOREST_KINDS, type CoverWorld } from './forest';

describe('the things of farmland', () => {
  // a map of 244 m cells (1000 km over 4096), farmland east of x = 2, a meadow west of it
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

  it('a field is of a true size, of every kind somewhere, whole or one of a few strips', () => {
    const w = world();
    const kinds = new Set<number>();
    const widths = new Set<number>();
    for (let y = 10; y < 18; y += 0.05)
      for (let x = 10; x < 18; x += 0.05) {
        const f = fieldAt(w, x, y);
        kinds.add(f.kind);
        widths.add(Math.round(f.alongM / f.acrossM));
        // (a place lies within its field)
        expect(f.across).toBeLessThanOrEqual(f.acrossM);
        expect(f.along).toBeLessThanOrEqual(f.alongM);
        expect(f.edgeM).toBeLessThanOrEqual(f.acrossM / 2 + 1e-9);
      }
    expect([...kinds].sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect([...widths].sort()).toEqual([1, 2, 3]);
    const f = fieldAt(w, 12.3, 12.7);
    expect(f.alongM).toBeGreaterThan(110);
    expect(f.alongM).toBeLessThan(220);
    // (a 100 km map's cells are of 24 m: its fields are of the same size on the ground)
    const small = fieldAt(world({ cellM: 24.4140625 }), 123, 127);
    expect(small.alongM).toBeGreaterThan(110);
    expect(small.alongM).toBeLessThan(220);
  });

  it('a field knows its own places: its middle and any place told by its rows lie in it', () => {
    const w = world();
    let asked = 0;
    for (let k = 0; k < 40; k++) {
      const [x, y] = [7.3 + k * 1.37, 9.1 + ((k * 2.71) % 30)];
      const f = fieldAt(w, x, y);
      // (a field at a district's bound is cut short by the road: ask those that lie well within)
      if (f.roadM < 320) continue;
      asked++;
      const m = fieldAt(w, f.mid[0], f.mid[1]);
      expect(m.id).toBe(f.id);
      expect(m.across).toBeCloseTo(f.acrossM / 2, 3);
      expect(m.along).toBeCloseTo(f.alongM / 2, 3);
      // (and back: the place of the map told by a place's own measures is that place)
      const [bx, by] = f.at(f.across, f.along);
      expect(bx).toBeCloseTo(x, 6);
      expect(by).toBeCloseTo(y, 6);
      // (no field is cut short: its four corners, a little inside, are its own)
      for (const [a, o] of [[1, 1], [f.acrossM - 1, 1], [1, f.alongM - 1], [f.acrossM - 1, f.alongM - 1]]) {
        const [cx, cy] = f.at(a, o);
        expect(fieldAt(w, cx, cy).id).toBe(f.id);
      }
    }
    expect(asked).toBeGreaterThan(10);
  });

  it('the fields of a district are straight and turned one way; the districts are turned differently', () => {
    const w = world();
    // (two places told by the same measures along a field's row lie on a straight line with a third)
    const f = fieldAt(w, 12.3, 12.7);
    const [a, b, c] = [f.at(5, 10), f.at(5, 60), f.at(5, 110)];
    expect((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])).toBeCloseTo(0, 9);
    const turns = new Set<string>();
    for (let y = 5; y < 60; y += 1.7)
      for (let x = 5; x < 60; x += 1.7) {
        const g = fieldAt(w, x, y);
        const [p0, p1] = [g.at(0, 0), g.at(0, 50)];
        // (a row runs along the lattice or across it: its turn told to a quarter turn)
        const t = ((Math.atan2(p1[1] - p0[1], p1[0] - p0[0]) % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2);
        turns.add(`${g.id.split('/').slice(0, 2).join('/')}:${t.toFixed(3)}`);
      }
    const districts = new Set([...turns].map((t) => t.split(':')[0]));
    // (one turn to a district, and many turns among the districts)
    expect(turns.size).toBe(districts.size);
    expect(districts.size).toBeGreaterThan(10);
    expect(new Set([...turns].map((t) => t.split(':')[1])).size).toBeGreaterThan(8);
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
      const rowM = f.acrossM / Math.floor(f.acrossM / 8);
      expect(Math.abs(((f.across / rowM) % 1) - 0.5) * rowM).toBeLessThan(0.6);
    }
    for (const o of stacks) {
      const f = fieldAt(w, o.x, o.y);
      expect(f.kind).toBe(FIELD.meadow);
      expect(f.chance).toBeLessThanOrEqual(0.5);
      expect(f.edgeM).toBeGreaterThanOrEqual(6);
    }
  });

  it('farmland ends along its fields: a field is farmland as a whole, by its middle', () => {
    const w = world();
    const all = over(w, 0, 8, 4, 30);
    expect(all.length).toBeGreaterThan(50);
    let beyond = 0;
    for (const o of all) {
      // (every thing stands in a field whose middle is farmland, though the thing itself may stand past the line)
      expect(fieldAt(w, o.x, o.y).mid[0]).toBeGreaterThanOrEqual(2);
      if (o.x < 2) beyond++;
    }
    expect(beyond).toBeGreaterThan(0);
    // (and a field whose middle is not farmland holds nothing, though part of it is)
    const east = all.filter((o) => o.x >= 2).length;
    const fields = new Set<string>();
    for (let y = 8; y < 30; y += 0.05) for (let x = 2; x < 2.4; x += 0.05) {
      const f = fieldAt(w, x, y);
      if (f.mid[0] < 2) fields.add(f.id);
    }
    expect(fields.size).toBeGreaterThan(5);
    expect(east).toBeGreaterThan(0);
    expect(over(w, 0, 8, 1, 30).length).toBe(0);
  });

  it('stand on land, out of the forest; the same at every asking; each thing in one tile', () => {
    const w = world();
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
    // (the map's own things hold none of them any more: the biome is fertile land, which draws no
    // fields of its own; fields come with a settlement, as its plots)
    const t = (c: number) => Math.floor((c * w.cellM) / COVER_TILE_M);
    let held = 0;
    for (let ty = t(8); ty <= t(14); ty++) for (let tx = t(8); tx <= t(14); tx++) held += coverTile(w, tx, ty).length;
    expect(a.length).toBeGreaterThan(0);
    expect(held).toBe(0);
  });
});
