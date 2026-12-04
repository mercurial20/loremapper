import { describe, expect, it } from 'vitest';
import { COVER_TILE_M, FOREST_KINDS, forestTile, gladeAt, type CoverWorld } from './forest';

/*
 * A map of 400 cells of 100 m: forest west of x = 200 (thinning out to x = 220), open land east of
 * it; the sea south of y = 300.
 */
const world: CoverWorld = {
  W: 400,
  cellM: 100,
  seed: 7.5,
  forestAt: (x) => Math.max(0, Math.min(1, (220 - x) / 20)),
  landAt: (_x, y) => y < 300,
};
/** The tile a place of the map lies in. */
const tileOf = (x: number, y: number): [number, number] => [Math.floor((x * world.cellM) / COVER_TILE_M), Math.floor((y * world.cellM) / COVER_TILE_M)];
const kindOf = (o: { kind: number }) => FOREST_KINDS[o.kind];

describe('what stands in a forest', () => {
  it('is the same whenever a tile is asked for', () => {
    expect(forestTile(world, 100, 100)).toEqual(forestTile(world, 100, 100));
  });

  it('stands inside its own tile: no thing is given by two tiles, none is left out between them', () => {
    const [tx, ty] = tileOf(60, 60);
    const side = COVER_TILE_M / world.cellM;
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1]])
      for (const o of forestTile(world, tx + dx, ty + dy)) {
        expect(o.x).toBeGreaterThanOrEqual((tx + dx) * side);
        expect(o.x).toBeLessThan((tx + dx + 1) * side);
        expect(o.y).toBeGreaterThanOrEqual((ty + dy) * side);
        expect(o.y).toBeLessThan((ty + dy + 1) * side);
      }
  });

  it('is a forest: mostly trees, some 5 m apart, with bushes, and now and then a trunk, a boulder, mushrooms', () => {
    // (a square of 10 × 10 tiles deep in the forest: 640 m a side)
    const [tx, ty] = tileOf(60, 60);
    const all = [];
    for (let j = 0; j < 10; j++) for (let i = 0; i < 10; i++) all.push(...forestTile(world, tx + i, ty + j));
    const trees = all.filter((o) => kindOf(o).tier === 2);
    const bushes = all.filter((o) => kindOf(o).tier === 1);
    const low = all.filter((o) => kindOf(o).tier === 0);
    // (a lattice of 5.2 m holds 15,000 trees in 640 m square; glades and chance leave most of them)
    expect(trees.length).toBeGreaterThan(8000);
    expect(trees.length).toBeLessThan(15200);
    expect(bushes.length).toBeGreaterThan(300);
    expect(bushes.length).toBeLessThan(trees.length / 3);
    expect(low.length).toBeGreaterThan(60);
    expect(low.length).toBeLessThan(bushes.length);
    // (both firs and broadleaves, and every drawing of the forest's own used: the first fourteen kinds; the rest are the other biomes')
    expect(new Set(all.map((o) => o.kind)).size).toBe(14);
    expect(Math.max(...all.map((o) => o.kind))).toBe(13);
    expect(FOREST_KINDS.length).toBeGreaterThan(14);
    for (const o of all) {
      expect(o.size).toBeGreaterThan(0.75);
      expect(o.size).toBeLessThan(1.25);
    }
  });

  it('keeps to the forest and to the land', () => {
    expect(forestTile(world, ...tileOf(300, 60))).toEqual([]);
    expect(forestTile(world, ...tileOf(60, 340))).toEqual([]);
    // (where the forest thins out there are fewer trees than deep in it)
    const count = (x: number) => {
      const [tx, ty] = tileOf(x, 60);
      let n = 0;
      for (let j = 0; j < 6; j++) for (let i = 0; i < 2; i++) n += forestTile(world, tx + i, ty + j).filter((o) => kindOf(o).tier === 2).length;
      return n;
    };
    expect(count(214)).toBeLessThan(count(60) * 0.8);
  });

  it('leaves its glades open: far fewer trees stand where the glade is', () => {
    // (look for a glade and for thick forest among the tiles, by the glade at each tile's middle)
    let open: [number, number] | null = null;
    let shut: [number, number] | null = null;
    for (let y = 20; y < 280 && !(open && shut); y += 0.64)
      for (let x = 20; x < 180; x += 0.64) {
        const g = gladeAt(world, x + 0.32, y + 0.32);
        if (g > 0.99 && !open) open = tileOf(x + 0.32, y + 0.32);
        if (g === 0 && !shut) shut = tileOf(x + 0.32, y + 0.32);
      }
    expect(open && shut).toBeTruthy();
    const trees = (t: [number, number]) => forestTile(world, ...t).filter((o) => kindOf(o).tier === 2).length;
    expect(trees(open!)).toBeLessThan(trees(shut!) * 0.5);
  });
});
