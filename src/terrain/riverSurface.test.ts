import { describe, expect, it } from 'vitest';
import { defaultPlanet, flatMap } from '../core/planet';
import { riverNet } from '../model/rivers';
import { routeRiverThrough } from '../model/riverRoute';
import type { PathFeature } from '../model/types';
import { riverDetours } from './riverDetour';
import { riverProfile, RiverWindow } from './riverSurface';
import { TerrainModel } from './TerrainModel';

function stream(model: TerrainModel, x: number, y: number): PathFeature {
  return {
    id: 'brook', kind: 'river', name: '', color: '#4f86ad', style: 'solid', hidden: false, locked: false,
    points: [[x, y - 1], [x, y + 1]], width: 0.003 / model.geo.kmPerCellY,
    physicalWidth: true, followLand: true, taper: false, flow: [1, 1],
  };
}

describe('water across scales', () => {
  it('keeps the two banks of a 3 metre stream distinct on the far side of a planet', () => {
    const model = new TerrainModel(defaultPlanet());
    model.height.defaultValue = 200;
    const x = 4095.876543, y = 1024;
    const brook = stream(model, x, y);
    const rivers = new RiverWindow(model);
    rivers.sync({ brook });
    const m = 0.001 / model.geo.kmPerCellY;
    const win = rivers.view(x, y, 2 / m, 1200, 800)!;
    expect(win.data.byteLength).toBeLessThan(48 * 1024 ** 2);
    expect(rivers.sample(x, y)?.depth).toBeGreaterThan(0.4);
    expect(rivers.sample(x + m, y)).toBeTruthy();
    expect(rivers.sample(x - 2 * m, y)).toBeNull();
    expect(rivers.view(x, y, 2 / m, 1200, 800)).toBe(win);
    model.changed('height', null);
    expect(rivers.view(x, y, 2 / m, 1200, 800) === win).toBe(false);
    expect(rivers.view(x, y, 0.3, 1200, 800)).toBeNull();
    expect(rivers.sample(x, y)).toBeNull();
    expect(model.height.tiles.size).toBe(0);
  });

  it('follows a reach across the seam and releases it outside the view', () => {
    const model = new TerrainModel(defaultPlanet());
    model.height.defaultValue = 200;
    const brook = stream(model, 0, 1024);
    brook.points = [[4095.95, 1024], [4096.05, 1024]];
    const rivers = new RiverWindow(model);
    rivers.sync({ brook });
    rivers.view(0, 1024, 16000, 600, 300);
    expect(rivers.sample(0.01, 1024)).toBeTruthy();
    expect(rivers.sample(4095.99, 1024)).toBeTruthy();
    expect(rivers.view(20, 1024, 16000, 600, 300)).toBeNull();
  });

  it('ponds behind a sill and does not draw an uphill current', () => {
    const model = new TerrainModel({ ...flatMap(256, 256), gridWidth: 256, gridHeight: 256, cellKm: 1 });
    const brook = stream(model, 100, 100);
    model.height.loadFull(Float32Array.from({ length: 256 ** 2 }, (_, i) => Math.floor(i / 256) === 100 ? 220 : 200));
    const profile = riverProfile(model, brook, { brook }, riverNet({ brook }))!;
    expect(profile.speed[0]).toBe(0);
    expect(profile.level[0]).toBeGreaterThan(205);
    for (let i = 1; i < profile.level.length; i++) expect(profile.level[i]).toBeLessThanOrEqual(profile.level[i - 1]);
  });

  it('routes around a hill smaller than a world cell', () => {
    const heightAt = (x: number, y: number) => 100 - x + (Math.hypot(x - 5.5, y - 5.5) < 0.08 ? 10 : 0);
    const course = routeRiverThrough({ w: 10, h: 10, seaLevel: 0, heightAt }, [[5.2, 5.5], [5.8, 5.5]], 1000);
    expect(course.some(([, y]) => Math.abs(y - 5.5) >= 0.08)).toBe(true);
  });

  it('reroutes only a river following edited land and leaves a fixed course intact', () => {
    const model = new TerrainModel({ ...flatMap(256, 256), gridWidth: 256, gridHeight: 256, cellKm: 1 });
    const before = Float32Array.from({ length: 256 ** 2 }, (_, i) => 400 - Math.floor(i / 256));
    const after = before.map((v, i) => Math.hypot(i % 256 - 100, Math.floor(i / 256) - 100) < 5 ? v + 100 : v);
    model.height.loadFull(after);
    const brook = stream(model, 100, 100);
    brook.points = [[100, 75], [100, 125]];
    delete brook.flow;
    const fixed = { ...brook, id: 'fixed', followLand: false };
    const next = riverDetours(model, { brook, fixed }, [{ layer: 'height', before: new Map([[0, before]]), after: new Map([[0, after]]) }])!;
    expect(next.fixed).toBe(fixed);
    expect(next.brook.points.some(([x]) => Math.abs(x - 100) > 4)).toBe(true);
    expect(brook.points).toHaveLength(2);
  });
});
