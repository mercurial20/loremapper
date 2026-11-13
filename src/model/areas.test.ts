import { describe, expect, it } from 'vitest';
import { Geo } from '../core/geo';
import { defaultPlanet, flatMap } from '../core/planet';
import { AREA_CELLS, AREA_CELLS_FINE, areaGrid, areaWeight, checkArea, largestSideKm, rectAround, rectBetween, rectKm, relinkAreas, nextAreaName } from './areas';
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
