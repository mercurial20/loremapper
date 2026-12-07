import { describe, expect, it } from 'vitest';
import { ROAD_MAX_M, ROAD_MAX_PX, roadClass, roadLook, roadRank, roadSurface, roadWidthM } from './roads';
import type { PathFeature } from './types';

const road = (o: Partial<PathFeature> = {}): PathFeature => ({ id: 'r', kind: 'road', points: [], width: 1.4, color: '#000', style: 'dashed', taper: false, name: '', hidden: false, locked: false, ...o });

describe('roads at their true size', () => {
  it('gives a road of an older map the defaults: a stone road 6 m wide', () => {
    expect(roadClass(road())).toBe('road');
    expect(roadSurface(road())).toBe('stone');
    expect(roadWidthM(road())).toBe(6);
    expect(roadWidthM(road({ roadClass: 'highway' }))).toBe(12);
    expect(roadWidthM(road({ widthM: 90 }))).toBe(ROAD_MAX_M);
  });

  it('keeps its line thin on screen close up, then draws the road itself', () => {
    // a 500 km map: cells of 244 m; the line is 1.4 cells (340 m) wide as drawn from afar
    const km = 0.244;
    const far = roadLook(road(), 0.4, km);
    expect(far.line * 0.4).toBeCloseTo(1.2, 5);
    expect(far.surface).toBe(0);
    const mid = roadLook(road(), 20, km);
    expect(mid.line * 20).toBeCloseTo(ROAD_MAX_PX.road, 5);
    expect(mid.surface).toBe(0);
    // 6 m on 244 m cells at zoom 400: about 10 px wide, the road itself
    const near = roadLook(road(), 400, km);
    expect(near.real * 400).toBeCloseTo(9.84, 1);
    expect(near.surface).toBe(1);
  });

  it('lets trails fade out from afar, roads and highways stay', () => {
    const km = 2.44;
    expect(roadLook(road({ roadClass: 'trail' }), 0.5, km).alpha).toBe(0);
    expect(roadLook(road({ roadClass: 'trail' }), 20, km).alpha).toBe(1);
    expect(roadLook(road(), 0.5, km).alpha).toBe(1);
  });
  it('ranks roads for where one is drawn over another: by class, then by true width', () => {
    const rank = (roadClass: 'trail' | 'road' | 'highway' | undefined, widthM?: number) => roadRank({ roadClass, widthM });
    expect(rank('highway')).toBeGreaterThan(rank('road'));
    expect(rank('road')).toBeGreaterThan(rank('trail'));
    // (the widest lane is still a lane; a road with no class kept is a road)
    expect(rank('road', 3)).toBeGreaterThan(rank('trail', 40));
    expect(rank(undefined)).toBe(rank('road'));
    expect(rank('road', 9)).toBeGreaterThan(rank('road', 6));
  });
});
