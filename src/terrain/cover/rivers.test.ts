import { describe, expect, it } from 'vitest';
import { coverTile } from './biomes';
import { COVER_TILE_M, FOREST_KINDS, type CoverWorld } from './forest';
import { riverTile } from './rivers';

describe('the things along a river', () => {
  // a map of 10 m cells; a river 40 m wide running north to south about x = 100 (its banks at x = 98 and 102);
  // a road over it along y = 50, 8 m to each side
  const world = (over: Partial<CoverWorld> = {}): CoverWorld => ({
    W: 1024,
    cellM: 10,
    seed: 12.5,
    forestAt: () => 0,
    landAt: (x) => Math.abs(x - 100) > 2,
    bankAt: (x, y) => (Math.abs(y - 50) < 0.8 ? null : (Math.abs(x - 100) - 2) * 10),
    ...over,
  });
  const nameOf = (o: { kind: number }) => FOREST_KINDS[o.kind].name;
  const t = (c: number, w: CoverWorld) => Math.floor((c * w.cellM) / COVER_TILE_M);
  const over = (w: CoverWorld, x0: number, y0: number, x1: number, y1: number) => {
    const out = [];
    for (let ty = t(y0, w); ty <= t(y1, w); ty++) for (let tx = t(x0, w); tx <= t(x1, w); tx++) out.push(...riverTile(w, tx, ty));
    return out;
  };

  it('reeds stand at the water’s edge and in the shallows, in beds; stones on the bank and in the water by it', () => {
    const w = world();
    const all = over(w, 90, 0, 110, 400);
    const reeds = all.filter((o) => nameOf(o).startsWith('reeds'));
    const stones = all.filter((o) => nameOf(o).startsWith('stone'));
    expect(reeds.length).toBeGreaterThan(200);
    expect(stones.length).toBeGreaterThan(20);
    expect(all.length).toBe(reeds.length + stones.length);
    for (const o of reeds) {
      const bank = w.bankAt!(o.x, o.y)!;
      expect(bank).toBeGreaterThanOrEqual(-3.2);
      expect(bank).toBeLessThanOrEqual(0.9);
    }
    for (const o of stones) {
      const bank = w.bankAt!(o.x, o.y)!;
      expect(bank).toBeGreaterThanOrEqual(-4.5);
      expect(bank).toBeLessThanOrEqual(2.8);
    }
    // (in beds: some stretches of the bank, a hundred metres long, hold many reeds, others none)
    const per = new Map<number, number>();
    for (let k = 0; k < 40; k++) per.set(k, 0);
    for (const o of reeds) per.set(Math.floor(o.y / 10), (per.get(Math.floor(o.y / 10)) ?? 0) + 1);
    const counts = [...per.values()];
    expect(counts.some((n) => n === 0)).toBe(true);
    expect(Math.max(...counts)).toBeGreaterThan(20);
  });

  it('none on a road or a bridge, none far from a river, none where the map tells no banks; the same at every asking', () => {
    const w = world();
    const all = over(w, 90, 0, 110, 400);
    expect(all.some((o) => Math.abs(o.y - 50) < 0.8)).toBe(false);
    expect(over(w, 0, 0, 80, 100).length).toBe(0);
    expect(over(world({ bankAt: undefined }), 90, 0, 110, 100).length).toBe(0);
    expect(over(w, 90, 0, 110, 400)).toEqual(all);
    // (each thing in the tile it stands in, and a tile's things hold the river's among them)
    for (const o of riverTile(w, t(98, w), t(120, w))) {
      expect(t(o.x, w)).toBe(t(98, w));
      expect(t(o.y, w)).toBe(t(120, w));
    }
    expect(coverTile(w, t(98, w), t(120, w)).length).toBeGreaterThanOrEqual(riverTile(w, t(98, w), t(120, w)).length);
  });

  it('a brook has its stones in its bed', () => {
    // a brook 6 m wide about x = 100
    const w = world({ bankAt: (x) => (Math.abs(x - 100) - 0.3) * 10, landAt: (x) => Math.abs(x - 100) > 0.3 });
    const stones = over(w, 95, 0, 105, 600).filter((o) => nameOf(o).startsWith('stone'));
    expect(stones.filter((o) => w.bankAt!(o.x, o.y)! < 0).length).toBeGreaterThan(5);
  });
});
