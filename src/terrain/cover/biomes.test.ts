import { describe, expect, it } from 'vitest';
import { biomeTile, coverTile } from './biomes';
import { FOREST_KINDS, type CoverWorld } from './forest';

describe('the things of the other biomes', () => {
  // a map of 10 m cells: a swamp west of x = 50, a steppe east of it; no forest; a pond about (20, 20)
  const world = (over: Partial<CoverWorld> = {}): CoverWorld => ({
    W: 256,
    cellM: 10,
    seed: 12.5,
    forestAt: () => 0,
    landAt: (x, y) => Math.hypot(x - 20, y - 20) > 3,
    biomeAt: (x, _y, biome) => (biome === 4 ? (x < 50 ? 1 : 0) : biome === 7 ? (x >= 50 ? 1 : 0) : 0),
    ...over,
  });
  const names = (list: { kind: number }[]) => new Set(list.map((o) => FOREST_KINDS[o.kind].name));
  const tiles = (w: CoverWorld, tx0: number, tx1: number) => {
    const out = [];
    for (let ty = 0; ty < 6; ty++) for (let tx = tx0; tx <= tx1; tx++) out.push(...biomeTile(w, tx, ty));
    return out;
  };

  it('stand each on its own ground: reeds and hummocks in the swamp, dry tufts on the steppe', () => {
    // (a tile is 64 m, 6.4 cells: tiles 0 … 6 lie in the swamp, 9 … 15 on the steppe)
    const swamp = tiles(world(), 0, 6);
    const steppe = tiles(world(), 9, 15);
    expect(swamp.length).toBeGreaterThan(200);
    expect(steppe.length).toBeGreaterThan(200);
    expect([...names(swamp)].every((n) => /reeds|hummock|snag/.test(n))).toBe(true);
    expect(names(swamp).has('reeds-01')).toBe(true);
    expect([...names(steppe)].every((n) => /tuft|bush-dry|stone/.test(n))).toBe(true);
    for (const o of swamp) expect(o.x).toBeLessThan(50);
    for (const o of steppe) expect(o.x).toBeGreaterThanOrEqual(50);
  });

  it('are the same whenever a tile is asked, stand in no water, and leave the forest to its own things', () => {
    const w = world();
    expect(biomeTile(w, 3, 3)).toEqual(biomeTile(w, 3, 3));
    for (const o of tiles(w, 0, 6)) expect(Math.hypot(o.x - 20, o.y - 20)).toBeGreaterThan(3);
    // (under a forest: none of theirs; and a map that tells no biomes has the forest's things alone)
    expect(tiles(world({ forestAt: () => 1 }), 0, 6).length).toBe(0);
    expect(biomeTile(world({ biomeAt: undefined }), 3, 3).length).toBe(0);
    expect(coverTile(world({ biomeAt: undefined, forestAt: () => 1 }), 3, 3).length).toBeGreaterThan(50);
  });
});
