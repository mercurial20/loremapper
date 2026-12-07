import { describe, expect, it } from 'vitest';
import { inTurned, PLACE_FORMAT, type Building } from '../../model/buildings';
import type { Plot } from '../../model/plots';
import type { DetailArea } from '../../model/types';
import { COVER_TILE_M } from './forest';
import { Lots } from './lots';

/** A cell of the world, m. */
const CELL_M = 250;
const house = (id: string, xM: number, yM: number, rot = 0): Building => ({ id, x: xM / CELL_M, y: yM / CELL_M, w: 10, d: 8, rot, storeys: 1, roof: 'gable', cover: 'thatch' });
const place = (id: string, buildings: Record<string, Building>, plots: Record<string, Plot> = {}): DetailArea =>
  ({ id, name: id, x: 0, y: 0, w: 8, h: 8, content: { format: PLACE_FORMAT, data: { buildings, plots } } }) as unknown as DetailArea;
/** A town: houses 30 m apart in a square, some turned. */
const town = (n = 15): Record<string, Building> => {
  const all: Record<string, Building> = {};
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) all[`h${j}-${i}`] = house(`h${j}-${i}`, 500 + i * 30, 500 + j * 30, ((i * 7 + j * 3) % 5) * 0.3);
  return all;
};
/** Where the lots lie, asked point by point over the town: what two sortings must agree on. */
const picture = (lots: Lots) => {
  let out = '';
  for (let y = 480; y < 980; y += 3) for (let x = 480; x < 980; x += 3) out += lots.has(x / CELL_M, y / CELL_M) ? '1' : '0';
  return out;
};
const fresh = (areas: Record<string, DetailArea>) => {
  const lots = new Lots();
  lots.sync(areas, CELL_M);
  return lots;
};

describe('the lots the land’s things keep clear of', () => {
  it('holds a building with a little room about it, turned as it is turned', () => {
    const lots = fresh({ a: place('a', { h: house('h', 1000, 1000, Math.PI / 2) }) });
    const at = (dx: number, dy: number) => lots.has((1000 + dx) / CELL_M, (1000 + dy) / CELL_M);
    expect(at(0, 0)).toBe(true);
    // (10 by 8 m turned a quarter: 8 across and 10 deep, with 1.5 m about it)
    expect(at(5, 0)).toBe(true);
    expect(at(6, 0)).toBe(false);
    expect(at(0, 6)).toBe(true);
    expect(at(0, 7)).toBe(false);
  });

  it('tells of every point what the rectangles themselves tell, however they are turned', () => {
    const buildings = town(8);
    const plots: Record<string, Plot> = {};
    // (long strips, turned every way: the squares along them, and no point missed)
    for (let k = 0; k < 9; k++) plots[`s${k}`] = { id: `s${k}`, x: (560 + k * 40) / CELL_M, y: 880 / CELL_M, w: 200, d: 9, rot: k * 0.37 } as unknown as Plot;
    const lots = fresh({ a: place('a', buildings, plots) });
    const inside = (x: number, y: number) =>
      Object.values(buildings).some((b) => inTurned(x - b.x * CELL_M, y - b.y * CELL_M, Math.cos(b.rot), Math.sin(b.rot), b.w / 2 + 1.5, b.d / 2 + 1.5)) ||
      Object.values(plots).some((p) => inTurned(x - p.x * CELL_M, y - p.y * CELL_M, Math.cos(p.rot), Math.sin(p.rot), p.w / 2 + 4, p.d / 2 + 4));
    let wrong = 0;
    let on = 0;
    for (let y = 700; y < 1060; y += 2.5)
      for (let x = 400; x < 1100; x += 2.5) {
        const told = lots.has(x / CELL_M, y / CELL_M);
        if (told) on++;
        if (told !== inside(x, y)) wrong++;
      }
    expect(wrong).toBe(0);
    expect(on).toBeGreaterThan(2000);
  });

  it('kept sorted through changes is as sorted anew', () => {
    const lots = new Lots();
    let buildings = town();
    let areas: Record<string, DetailArea> = { a: place('a', buildings) };
    lots.sync(areas, CELL_M);
    const step = (next: Record<string, Building>) => {
      buildings = next;
      areas = { ...areas, a: place('a', buildings) };
      lots.sync(areas, CELL_M);
    };
    // (a house dragged across the town, step by step; one turned; one taken away; one built; a second place settled and deleted)
    for (let k = 1; k <= 12; k++) step({ ...buildings, 'h3-3': { ...buildings['h3-3'], x: buildings['h3-3'].x + 17 / CELL_M, y: buildings['h3-3'].y + 5 / CELL_M } });
    step({ ...buildings, 'h0-0': { ...buildings['h0-0'], rot: 1.1 } });
    const { 'h5-5': _gone, ...less } = buildings;
    step(less);
    step({ ...buildings, extra: house('extra', 733, 741, 0.4) });
    areas = { ...areas, b: place('b', { far: house('far', 900, 520) }) };
    lots.sync(areas, CELL_M);
    expect(picture(lots)).toBe(picture(fresh(areas)));
    expect(lots.size).toBe(fresh(areas).size);
    const { b: _b, ...without } = areas;
    lots.sync(without, CELL_M);
    expect(picture(lots)).toBe(picture(fresh(without)));
    expect(lots.size).toBe(fresh(without).size);
    lots.sync({}, CELL_M);
    expect(lots.size).toBe(0);
  });

  it('tells which of the cover’s tiles a change reaches: where the house stood and where it stands, and no others', () => {
    const lots = new Lots();
    const buildings = town();
    const areas = { a: place('a', buildings) };
    expect(lots.sync(areas, CELL_M).size).toBeGreaterThan(4);
    expect(lots.sync(areas, CELL_M).size).toBe(0);
    expect(lots.sync({ a: place('a', buildings) }, CELL_M).size).toBe(0);
    const from = buildings['h0-0'];
    const to = { ...from, x: from.x + 600 / CELL_M };
    const tiles = lots.sync({ a: place('a', { ...buildings, 'h0-0': to }) }, CELL_M);
    const tileOf = (b: Building) => `${Math.floor((b.x * CELL_M) / COVER_TILE_M)}/${Math.floor((b.y * CELL_M) / COVER_TILE_M)}`;
    expect(tiles.has(tileOf(from))).toBe(true);
    expect(tiles.has(tileOf(to))).toBe(true);
    // (each end reaches its own tile and at most those it lies on the bound of)
    expect(tiles.size).toBeLessThanOrEqual(8);
  });

  it('holds a land of fields in a few squares each, and tells of it what the rectangles tell', () => {
    // (strips of the fields, 230 m by 340, side by side and turned a little: a lot is in four squares at the most)
    const plots: Record<string, Plot> = {};
    for (let j = 0; j < 6; j++) for (let i = 0; i < 8; i++) plots[`f${j}-${i}`] = { id: `f${j}-${i}`, x: (3000 + i * 240) / CELL_M, y: (3000 + j * 350) / CELL_M, w: 227, d: 340, rot: 0.2 } as unknown as Plot;
    // (and one larger than the largest square)
    plots.common = { id: 'common', x: 9000 / CELL_M, y: 4000 / CELL_M, w: 2600, d: 700, rot: -0.5 } as unknown as Plot;
    const lots = fresh({ a: place('a', { h: house('h', 2950, 2800) }, plots) });
    expect(lots.size).toBeLessThanOrEqual(4 * 49 + 9);
    const inside = (x: number, y: number) =>
      inTurned(x - 2950, y - 2800, 1, 0, 6.5, 5.5) || Object.values(plots).some((p) => inTurned(x - p.x * CELL_M, y - p.y * CELL_M, Math.cos(p.rot), Math.sin(p.rot), p.w / 2 + 4, p.d / 2 + 4));
    let wrong = 0;
    let on = 0;
    for (let y = 2500; y < 5500; y += 13)
      for (let x = 2500; x < 10600; x += 13) {
        const told = lots.has(x / CELL_M, y / CELL_M);
        if (told) on++;
        if (told !== inside(x, y)) wrong++;
      }
    expect(wrong).toBe(0);
    expect(on).toBeGreaterThan(20000);
    lots.sync({}, CELL_M);
    expect(lots.size).toBe(0);
  });

  it('keeps a plot clear with more room than a building', () => {
    const plot = { id: 'p', x: 1000 / CELL_M, y: 1000 / CELL_M, w: 20, d: 20, rot: 0 } as unknown as Plot;
    const lots = fresh({ a: place('a', {}, { p: plot }) });
    expect(lots.has(1013 / CELL_M, 1000 / CELL_M)).toBe(true);
    expect(lots.has(1015 / CELL_M, 1000 / CELL_M)).toBe(false);
  });
});
