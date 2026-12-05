import { describe, expect, it } from 'vitest';
import { Geo } from '../core/geo';
import { defaultPlanet, flatMap } from '../core/planet';
import { AREA_CELLS, AREA_CELLS_FINE, AUTO_PLACE_CELLS, AUTO_PLACE_KM, PLACE_TS, areaGrid, areaWeight, checkArea, checkPlace, gridOf, grownRect, largestSideKm, latticeAt, latticeStep, onLattice, placeWeight, rectAround, rectBetween, rectKm, relinkAreas, nextAreaName } from './areas';
import type { DetailArea } from './types';

const flat = flatMap(10000, 10000);
const fgeo = new Geo(flat);
const fmap = { W: flat.gridWidth, H: flat.gridHeight };
const planet = defaultPlanet();
const pgeo = new Geo(planet);
const pmap = { W: planet.gridWidth, H: planet.gridHeight };

const area = (id: string, r: { x: number; y: number; w: number; h: number }, cells = AREA_CELLS): DetailArea => ({ id, name: id, kind: 'relief', ...r, cells, createdAt: 0 });

describe('detail areas', () => {
  it('places a 1 km square where it is asked, on a flat map and on a planet away from the equator', () => {
    const r = rectAround(fgeo, 2000, 1500, 1, 1);
    expect(rectKm(fgeo, r).wKm).toBeCloseTo(1, 9);
    expect(rectKm(fgeo, r).hKm).toBeCloseTo(1, 9);
    expect(r.x + r.w / 2).toBeCloseTo(2000, 9);
    const y = pmap.H * 0.2; // 54° north
    const p = rectAround(pgeo, 100, y, 1, 1);
    expect(rectKm(pgeo, p).wKm).toBeCloseTo(1, 6);
    expect(rectKm(pgeo, p).hKm).toBeCloseTo(1, 9);
    expect(p.w).toBeGreaterThan(p.h * 1.5);
  });

  it('gives an area square cells, the long side its cells', () => {
    const r = rectAround(fgeo, 2000, 1500, 20, 10);
    const g = areaGrid(fgeo, r, AREA_CELLS_FINE);
    expect(g.nx).toBe(2048);
    expect(g.ny).toBe(1024);
    expect(g.cellKm * 1000).toBeCloseTo(9.77, 2);
    // a 20 km city at 2048 cells: 16 MB of heights in memory, about a tenth of it on disk
    const w = areaWeight(2048, 2048);
    expect(w.memory).toBe(16 * 1024 * 1024);
    expect(w.disk).toBeLessThan(2 * 1024 * 1024);
  });

  it('spans two corners the short way round the planet', () => {
    const r = rectBetween(pgeo, [pmap.W - 2, 100], [3, 104]);
    expect(r.x).toBeCloseTo(pmap.W - 2, 9);
    expect(r.w).toBeCloseTo(5, 9);
    expect(r.h).toBe(4);
  });

  it('lets areas lie apart, touch, or one wholly in another; not cross', () => {
    const a = area('a', { x: 100, y: 100, w: 10, h: 10 });
    const areas = { a };
    expect(checkArea(fgeo, fmap, areas, { x: 120, y: 100, w: 5, h: 5 }, AREA_CELLS).problem).toBeNull();
    expect(checkArea(fgeo, fmap, areas, { x: 110, y: 100, w: 5, h: 5 }, AREA_CELLS).problem).toBeNull();
    const inner = checkArea(fgeo, fmap, areas, { x: 102, y: 102, w: 1, h: 1 }, AREA_CELLS);
    expect(inner.problem).toBeNull();
    expect(inner.parent?.id).toBe('a');
    expect(checkArea(fgeo, fmap, areas, { x: 105, y: 105, w: 10, h: 2 }, AREA_CELLS).problem).toBe('cross');
    // an area round an existing one holds it
    const outer = checkArea(fgeo, fmap, areas, { x: 90, y: 90, w: 40, h: 40 }, AREA_CELLS);
    expect(outer.problem).toBeNull();
    expect(outer.children.map((c) => c.id)).toEqual(['a']);
    // (changing an area is not checked against itself)
    expect(checkArea(fgeo, fmap, areas, { x: 101, y: 100, w: 10, h: 10 }, AREA_CELLS, 'a').problem).toBeNull();
  });

  it('crosses the planet’s seam like any other place', () => {
    const a = area('a', { x: pmap.W - 3, y: 100, w: 6, h: 6 });
    expect(checkArea(pgeo, pmap, { a }, { x: 1, y: 101, w: 1, h: 1 }, AREA_CELLS).parent?.id).toBe('a');
    expect(checkArea(pgeo, pmap, { a }, { x: 2.5, y: 101, w: 2, h: 1 }, AREA_CELLS).problem).toBe('cross');
  });

  it('keeps areas on a flat map and on the map’s rows', () => {
    expect(checkArea(fgeo, fmap, {}, { x: -1, y: 10, w: 2, h: 2 }, AREA_CELLS).problem).toBe('edge');
    expect(checkArea(fgeo, fmap, {}, { x: 10, y: fmap.H - 1, w: 2, h: 2 }, AREA_CELLS).problem).toBe('edge');
    expect(checkArea(pgeo, pmap, {}, { x: -1, y: 10, w: 2, h: 2 }, AREA_CELLS).problem).toBeNull();
  });

  it('wants an area’s cell four times finer than what it lies in', () => {
    const side = largestSideKm(fgeo, 0, AREA_CELLS);
    expect(side).toBeCloseTo((AREA_CELLS * flat.cellKm!) / 4, 6);
    expect(checkArea(fgeo, fmap, {}, rectAround(fgeo, fmap.W / 2, fmap.H / 2, side * 0.99, side * 0.99), AREA_CELLS).problem).toBeNull();
    expect(checkArea(fgeo, fmap, {}, rectAround(fgeo, fmap.W / 2, fmap.H / 2, side * 1.01, 1), AREA_CELLS).problem).toBe('coarse');
    // in an area of 1 km at 1024 cells (a metre a cell) another needs cells of 25 cm: 256 m at most
    const a = area('a', rectAround(fgeo, 2000, 2000, 1, 1));
    expect(checkArea(fgeo, fmap, { a }, rectAround(fgeo, 2000, 2000, 0.25, 0.25), AREA_CELLS).problem).toBeNull();
    expect(checkArea(fgeo, fmap, { a }, rectAround(fgeo, 2000, 2000, 0.3, 0.3), AREA_CELLS).problem).toBe('coarse');
    // nor may it hold one that is not four times finer than itself
    expect(checkArea(fgeo, fmap, { a }, rectAround(fgeo, 2000, 2000, 3, 3), AREA_CELLS).problem).toBe('holds');
    expect(checkArea(fgeo, fmap, {}, rectAround(fgeo, 2000, 2000, 0.2, 0.2), AREA_CELLS).problem).toBe('small');
  });

  it('works out parents again after a change', () => {
    const a = area('a', { x: 100, y: 100, w: 10, h: 10 });
    const b = area('b', { x: 101, y: 101, w: 1, h: 1 });
    const c = area('c', { x: 90, y: 90, w: 40, h: 40 });
    const linked = relinkAreas(fgeo, { a, b, c });
    expect(linked.b.parent).toBe('a');
    expect(linked.a.parent).toBe('c');
    expect(linked.c.parent).toBeUndefined();
    const { a: _gone, ...rest } = linked;
    expect(relinkAreas(fgeo, rest).b.parent).toBe('c');
    // an area whose parent did not change stays the same object
    expect(relinkAreas(fgeo, linked).b).toBe(linked.b);
  });

  it('names new areas one after another', () => {
    expect(nextAreaName({}, 'Area')).toBe('Area 1');
    expect(nextAreaName({ a: area('Area 1', { x: 0, y: 0, w: 1, h: 1 }) }, 'Area')).toBe('Area 2');
  });
});

describe('a place grown by nesting', () => {
  // a map of 1000 km, and on it a place of a kilometre made under a stroke
  const big = flatMap(1000, 1000);
  const geo = new Geo(big);
  const map = { W: big.gridWidth, H: big.gridHeight };
  const inner = area('inner', rectAround(geo, 2000, 1500, AUTO_PLACE_KM, AUTO_PLACE_KM), AUTO_PLACE_CELLS);
  const within = (o: { x: number; y: number; w: number; h: number }, i: typeof o) => i.x >= o.x - 1e-9 && i.y >= o.y - 1e-9 && i.x + i.w <= o.x + o.w + 1e-9 && i.y + i.h <= o.y + o.h + 1e-9;

  it('the larger frame is centred on the place and holds it; by the map’s edge it is moved in, and holds it still', () => {
    const r = grownRect(geo, map, inner, 10, 10);
    expect(rectKm(geo, r).wKm).toBeCloseTo(10, 6);
    expect(r.x + r.w / 2).toBeCloseTo(inner.x + inner.w / 2, 9);
    expect(within(r, inner)).toBe(true);
    // (a place 300 m from the map's west edge: the frame of 20 km begins at the edge)
    const edge = area('edge', rectAround(geo, 3.3, 1500, AUTO_PLACE_KM, AUTO_PLACE_KM), AUTO_PLACE_CELLS);
    const e = grownRect(geo, map, edge, 20, 20);
    expect(e.x).toBeCloseTo(0, 9);
    expect(within(e, edge)).toBe(true);
    // (asked for less than the place itself: no smaller than the place)
    const s = grownRect(geo, map, inner, 0.2, 0.2);
    expect(s.w).toBeCloseTo(inner.w, 9);
  });

  it('may be as small as four of the place’s cells to one of its own: 2 km at the usual grid, 4 km at the fine one', () => {
    const areas = { inner };
    const at = (km: number, cells: number) => checkArea(geo, map, areas, grownRect(geo, map, inner, km, km), cells);
    // (the place's cell is 0.49 m: the larger place's must be 1.95 m at least)
    expect(at(2, AREA_CELLS).problem).toBeNull();
    expect(at(2, AREA_CELLS).children.map((c) => c.id)).toEqual(['inner']);
    expect(at(2, AREA_CELLS_FINE).problem).toBe('holds');
    expect(at(4, AREA_CELLS_FINE).problem).toBeNull();
    expect(at(1.5, AREA_CELLS).problem).toBe('holds');
    // (and as large as the map's own cell allows: a cell four times finer than the world's)
    expect(at(20, AREA_CELLS).problem).toBeNull();
    expect(at(20, AREA_CELLS).cellKm * 1000).toBeCloseTo(19.53, 1);
    expect(at(20, AREA_CELLS_FINE).cellKm * 1000).toBeCloseTo(9.77, 1);
    expect(at(largestSideKm(geo, 1500, AREA_CELLS) * 0.99, AREA_CELLS).problem).toBeNull();
    expect(at(largestSideKm(geo, 1500, AREA_CELLS) * 1.01, AREA_CELLS).problem).toBe('coarse');
  });

  it('weighs by its own grid, not by the place’s within it', () => {
    const c = checkArea(geo, map, { inner }, grownRect(geo, map, inner, 20, 20), AREA_CELLS_FINE);
    expect(areaWeight(c.nx, c.ny).memory).toBe(2048 * 2048 * 4);
    const u = checkArea(geo, map, { inner }, grownRect(geo, map, inner, 20, 20), AREA_CELLS);
    expect(areaWeight(u.nx, u.ny).memory).toBe(1024 * 1024 * 4);
  });
});

describe('the lattice of places', () => {
  // (the user's map: 1000 km of 4096 cells, a cell of 244 m)
  const planet = { ...flatMap(1000, 1000), gridWidth: 4096, gridHeight: 4096, cellKm: 1000 / 4096 };
  const geo = new Geo(planet);
  const map = { W: 4096, H: 4096 };

  it('has a cell of about a metre: the world’s cell divided by a power of two', () => {
    const lattice = latticeAt(geo, 2000);
    expect(lattice).toBe(256);
    expect((1000 / 4096 / lattice) * 1000).toBeCloseTo(0.954, 3);
    // (a tile of it is a cell of this world)
    expect(latticeStep(lattice)).toBe(1);
    // (other worlds: a cell of 117 m, of 7.8 km, of 2 m)
    expect(latticeAt(new Geo({ ...flatMap(480, 480), gridWidth: 4096, gridHeight: 4096, cellKm: 480 / 4096 }), 100)).toBe(128);
    expect(latticeAt(new Geo({ ...flatMap(8000, 8000), gridWidth: 1024, gridHeight: 1024, cellKm: 8000 / 1024 }), 100)).toBe(8192);
    expect(latticeAt(new Geo({ ...flatMap(2, 2), gridWidth: 1024, gridHeight: 1024, cellKm: 2 / 1024 }), 100)).toBe(4);
  });

  it('lays a frame on whole tiles, about its middle, and keeps it on the map', () => {
    expect(onLattice(geo, map, { x: 100.3, y: 200.7, w: 4.1, h: 3.9 }, 256)).toEqual({ x: 100, y: 201, w: 4, h: 4 });
    expect(onLattice(geo, map, { x: 100, y: 200, w: 4, h: 4 }, 256)).toEqual({ x: 100, y: 200, w: 4, h: 4 });
    // (smaller than a tile: a tile)
    expect(onLattice(geo, map, { x: 100.4, y: 200.4, w: 0.2, h: 0.2 }, 256)).toEqual({ x: 100, y: 200, w: 1, h: 1 });
    // (past the map's edge: moved back onto it)
    expect(onLattice(geo, map, { x: 4094.5, y: -2, w: 4, h: 4 }, 256)).toEqual({ x: 4092, y: 0, w: 4, h: 4 });
    // (a lattice whose tile is two of the world's cells)
    expect(onLattice(geo, map, { x: 101, y: 201, w: 2.5, h: 1 }, 128)).toEqual({ x: 102, y: 200, w: 2, h: 2 });
    expect(latticeStep(128) * 128).toBe(PLACE_TS);
  });

  it('gives a place the lattice’s grid whatever its size, and an area made before its own', () => {
    const place = { x: 100, y: 200, w: 41, h: 12, cells: 41 * 256, lattice: 256 };
    const g = gridOf(geo, place);
    expect([g.nx, g.ny]).toEqual([41 * 256, 12 * 256]);
    expect(g.cellKm * 1000).toBeCloseTo(0.954, 3);
    const old = { x: 100, y: 200, w: 41, h: 12, cells: 1024 };
    expect(gridOf(geo, old)).toEqual(areaGrid(geo, old, 1024));
  });

  it('weighs, wholly worked over, 6 MB a square kilometre: 24, 54, 150 and 600 MB for 2, 3, 5 and 10 km', () => {
    const mb = (km: number) => Math.round(placeWeight(km, km).memory / 1e6);
    expect([mb(2), mb(3), mb(5), mb(10)]).toEqual([24, 54, 150, 600]);
    expect(placeWeight(10, 10).disk).toBeLessThan(placeWeight(10, 10).memory / 10);
  });

  it('checks a frame as a place: laid on whole tiles, ten kilometres at most, in no other place and about none', () => {
    const c = checkPlace(geo, map, {}, { x: 100.3, y: 200.7, w: 8.2, h: 8.2 });
    expect(c.problem).toBeNull();
    expect(c.rect).toEqual({ x: 100, y: 201, w: 8, h: 8 });
    expect(c.lattice).toBe(256);
    expect([c.nx, c.ny]).toEqual([8 * 256, 8 * 256]);
    // (10 km is 40.96 cells: on whole tiles it is 41, which is let be, wherever it is put; 11 km is too much)
    expect(checkPlace(geo, map, {}, { x: 579.52, y: 579.52, w: 40.96, h: 40.96 }).rect).toEqual({ x: 580, y: 580, w: 41, h: 41 });
    expect(checkPlace(geo, map, {}, { x: 100, y: 200, w: 40.96, h: 40.96 }).problem).toBeNull();
    expect(checkPlace(geo, map, {}, { x: 100, y: 200, w: 45, h: 20 }).problem).toBe('big');
    // (a frame of a few metres is a place of two tiles: an area is 250 m across at least)
    expect(checkPlace(geo, map, {}, { x: 100.4, y: 200.4, w: 0.01, h: 0.01 }).rect).toEqual({ x: 100, y: 200, w: 2, h: 2 });
    const place: DetailArea = { id: 'p', name: 'p', kind: 'relief', x: 300, y: 300, w: 20, h: 20, cells: 20 * 256, lattice: 256, createdAt: 0 };
    const areas = { p: place };
    // (within another place, and about one: their cells are the same; across its edge; beside it)
    expect(checkPlace(geo, map, areas, { x: 305, y: 305, w: 4, h: 4 }).problem).toBe('coarse');
    expect(checkPlace(geo, map, areas, { x: 295, y: 295, w: 30, h: 30 }).problem).toBe('holds');
    expect(checkPlace(geo, map, areas, { x: 310, y: 310, w: 20, h: 4 }).problem).toBe('cross');
    expect(checkPlace(geo, map, areas, { x: 320, y: 300, w: 10, h: 10 }).problem).toBeNull();
    // (its own frame changed: checked without itself)
    expect(checkPlace(geo, map, areas, { x: 300, y: 300, w: 30, h: 30 }, 'p').problem).toBeNull();
    // (within an area made before whose cell is coarse enough: 20 km at 1024 cells, a cell of 19.5 m)
    const old: DetailArea = { id: 'o', name: 'o', kind: 'relief', x: 1000, y: 1000, w: 81.92, h: 81.92, cells: 1024, createdAt: 0 };
    const inOld = checkPlace(geo, map, { o: old }, { x: 1010, y: 1010, w: 8, h: 8 });
    expect(inOld.problem).toBeNull();
    expect(inOld.parent?.id).toBe('o');
  });
});
