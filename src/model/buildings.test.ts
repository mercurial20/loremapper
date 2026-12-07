import { describe, expect, it } from 'vitest';
import { buildingMeshes, faceLight, shadowOf } from '../render/buildingGeometry';
import { buildingsOf, corners, eavesM, fitShape, groundUnder, holds, inTurned, ridgeM, roofFaces, roundTurn, shapeOf, toPlan, toWorld, withBuildings, type Building } from './buildings';
import type { DetailArea } from './types';

/*
 * A building is data: a plan, a turn, storeys, a roof. From that come its place on the map, the
 * faces of its roof and their light, its shadow, and what the ground does under it.
 */

// (a map whose cell is 244 m, as the user's)
const scale = { mx: 244, my: 244 };
const house: Building = { id: 'b1', x: 100, y: 200, w: 12, d: 8, rot: Math.PI / 6, storeys: 2, roof: 'gable', cover: 'tile' };

/** The area of a polygon given by its corners, round it. */
const areaOf = (pts: [number, number][]) => Math.abs(pts.reduce((s, [x, y], i) => s + x * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * y, 0)) / 2;

describe('a building', () => {
  it('lies on the map where its plan says: its corners a turned rectangle of its true size about its middle', () => {
    const c = corners(house, scale);
    const m = (a: [number, number], b: [number, number]) => Math.hypot((a[0] - b[0]) * scale.mx, (a[1] - b[1]) * scale.my);
    expect(m(c[0], c[1])).toBeCloseTo(12, 6);
    expect(m(c[1], c[2])).toBeCloseTo(8, 6);
    // (its ridge runs 30 degrees from east towards south)
    expect(Math.atan2((c[1][1] - c[0][1]) * scale.my, (c[1][0] - c[0][0]) * scale.mx)).toBeCloseTo(Math.PI / 6, 6);
    // (a point of the plan and back)
    const [x, y] = toWorld(house, scale, 3, -2);
    const [u, v] = toPlan(house, scale, x, y);
    expect([u, v].map((n) => +n.toFixed(6))).toEqual([3, -2]);
    expect(holds(house, scale, x, y)).toBe(true);
    expect(holds(house, scale, ...toWorld(house, scale, 6.5, 0))).toBe(false);
    expect(holds(house, scale, ...toWorld(house, scale, 6.5, 0), 1)).toBe(true);
  });

  it('is as high as its storeys and its roof: three metres a storey, a pitched roof rising at 40 degrees over half its depth', () => {
    expect(eavesM(house)).toBe(6);
    expect(ridgeM(house)).toBeCloseTo(6 + 4 * Math.tan((40 * Math.PI) / 180), 6);
    expect(ridgeM({ ...house, roof: 'flat' })).toBe(6);
  });

  it('has a roof whose faces cover its plan, each facing its own way', () => {
    for (const roof of ['gable', 'hip', 'flat'] as const)
      for (const [w, d] of [[12, 8], [8, 8], [6, 10]]) {
        const faces = roofFaces({ ...house, w, d, roof });
        // (seen from above the faces make up the plan, no more and no less)
        const seen = faces.reduce((s, f) => s + areaOf(f.points.map(([u, v]) => [u, v])), 0);
        expect(seen).toBeCloseTo(w * d, 6);
        for (const f of faces) expect(Math.hypot(...f.normal)).toBeCloseTo(1, 9);
        expect(faces.length).toBe(roof === 'flat' ? 1 : roof === 'gable' ? 2 : 4);
      }
    // (a gable's two slopes face away from each other, across the ridge)
    const [a, b] = roofFaces(house);
    expect(a.normal[1]).toBeLessThan(0);
    expect(b.normal[1]).toBeGreaterThan(0);
    expect(a.normal[0]).toBe(0);
  });

  it('is lit from the north-west: the slope that faces the sun is lighter than the one that faces away', () => {
    // (a ridge running east to west: one slope faces north, one south)
    const [north, south] = roofFaces({ ...house, rot: 0 });
    expect(faceLight(north.normal, 0)).toBeGreaterThan(faceLight(south.normal, 0) + 0.2);
    // (turned half round, the same faces are the other way about)
    expect(faceLight(north.normal, Math.PI)).toBeLessThan(faceLight(south.normal, Math.PI) - 0.2);
  });

  it('casts a shadow to the south-east, longer the higher it is', () => {
    const low = shadowOf({ ...house, rot: 0, storeys: 1 }, scale);
    const high = shadowOf({ ...house, rot: 0, storeys: 4 }, scale);
    const reach = (pts: [number, number][]) => Math.max(...pts.map(([x, y]) => (x - house.x) * scale.mx + (y - house.y) * scale.my));
    expect(reach(high)).toBeGreaterThan(reach(low) + 5);
    // (and it holds the plan itself)
    expect(areaOf(low.map(([x, y]) => [x * scale.mx, y * scale.my]))).toBeGreaterThan(12 * 8);
  });

  it('is drawn as triangles: the eaves, the roof’s faces, and a shadow under them', () => {
    const { roofs, shadows } = buildingMeshes([house, { ...house, id: 'b2', x: 100.2, roof: 'hip' }], () => scale);
    expect(roofs.idx.length % 3).toBe(0);
    expect(roofs.pos.length / 2).toBe(roofs.col.length / 4);
    expect(Math.max(...roofs.idx)).toBe(roofs.pos.length / 2 - 1);
    expect(shadows.idx.length).toBeGreaterThan(0);
    // (two buildings alike but for their ids are not the same tint)
    const twin = buildingMeshes([{ ...house, id: 'other' }], () => scale).roofs;
    const one = buildingMeshes([house], () => scale).roofs;
    expect(twin.col[twin.col.length - 4]).not.toBe(one.col[one.col.length - 4]);
  });

  it('knows the ground under it: how far it drops across the plan, and whether that is too steep', () => {
    // (ground rising a metre in four eastwards: a quarter over a plan 12 m long is 3 m)
    const slope = (k: number) => (x: number) => (x - 100) * scale.mx * k;
    const gentle = groundUnder({ ...house, rot: 0 }, scale, slope(0.1));
    expect(gentle.drop).toBeCloseTo(1.2, 6);
    expect(gentle.steep).toBe(false);
    const steep = groundUnder({ ...house, rot: 0 }, scale, slope(0.3));
    expect(steep.drop).toBeCloseTo(3.6, 6);
    expect(steep.steep).toBe(true);
    // (turned along the slope it stands across less of it)
    expect(groundUnder({ ...house, rot: Math.PI / 2 }, scale, slope(0.3)).steep).toBe(false);
  });

  it('is kept with its place, and kept within what a building may be', () => {
    const place: DetailArea = { id: 'p', name: 'p', kind: 'village', x: 90, y: 190, w: 20, h: 20, cells: 5120, lattice: 256, createdAt: 0 };
    expect(buildingsOf(place)).toEqual({});
    const with1 = withBuildings(place, { b1: house });
    expect(buildingsOf(with1)).toEqual({ b1: house });
    expect(with1.kind).toBe('village');
    expect(buildingsOf(withBuildings(with1, {}))).toEqual({});
    const odd = fitShape({ ...house, w: 0.5, d: 500, storeys: 40 });
    expect([odd.w, odd.d, odd.storeys]).toEqual([2, 80, 6]);
  });
});

describe('a point in a turned rectangle', () => {
  it('is told by the sides of the rectangle itself, whichever way it is turned', () => {
    // (a strip of a field: 200 m long, 18 m broad, turned 124 degrees; the point 15 m along it and 7 m across)
    const rot = 2.168;
    const c = Math.cos(rot);
    const n = Math.sin(rot);
    const at = (u: number, v: number): [number, number] => [u * c - v * n, u * n + v * c];
    expect(inTurned(...at(15, 7), c, n, 100, 9)).toBe(true);
    expect(inTurned(...at(99, -8.5), c, n, 100, 9)).toBe(true);
    expect(inTurned(...at(15, 10), c, n, 100, 9)).toBe(false);
    expect(inTurned(...at(101, 0), c, n, 100, 9)).toBe(false);
    // (and as holds tells it of a building's plan)
    const b: Building = { id: 'b', x: 10, y: 10, w: 200, d: 18, rot, storeys: 1, roof: 'flat', cover: 'turf' };
    const s = { mx: 250, my: 250 };
    for (const [u, v] of [[15, 7], [99, -8.5], [15, 10], [101, 0], [-60, 3]]) {
      const [du, dv] = at(u, v);
      expect(inTurned(du, dv, c, n, 100, 9)).toBe(holds(b, s, 10 + du / s.mx, 10 + dv / s.my));
    }
  });
});

describe('the shape of a building that stands', () => {
  it('is all of its look, so that another placed with it is its like: its kind, its figure, its tone, how it stands', () => {
    const church: Building = { id: 'c', x: 3, y: 4, w: 26, d: 12, rot: 1, storeys: 3, roof: 'gable', cover: 'slate', kind: 'church', figure: 'skew', tone: 2, state: 'ruin', set: 'town-1' };
    expect(shapeOf(church)).toEqual({ w: 26, d: 12, rot: 1, storeys: 3, roof: 'gable', cover: 'slate', kind: 'church', figure: 'skew', tone: 2, state: 'ruin' });
  });

  it('is not of the settlement the building is of: one placed by hand after it is no part of that', () => {
    expect('set' in shapeOf({ id: 'h', x: 0, y: 0, w: 10, d: 7, rot: 0, storeys: 1, roof: 'gable', cover: 'tile', set: 'village-1' })).toBe(false);
  });
});

describe('a turn', () => {
  it('is kept within one round, whichever way it is turned and however far', () => {
    const deg = (d: number) => (d * Math.PI) / 180;
    expect(roundTurn(deg(350) + deg(15))).toBeCloseTo(deg(5), 9);
    expect(roundTurn(deg(5) - deg(15))).toBeCloseTo(deg(350), 9);
    expect(roundTurn(deg(90) * 4)).toBe(0);
    expect(roundTurn(-deg(720))).toBe(0);
    // (end for end is another turn: a church's tower is at one end of it)
    expect(roundTurn(deg(180))).toBeCloseTo(deg(180), 9);
  });
});
