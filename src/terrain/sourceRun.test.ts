import { describe, expect, it } from 'vitest';
import type { WaterSource } from '../model/types';
import { riverScene, wetFlowDrops } from './riverFixtures';
import { riverMetrics } from './riverMetrics';
import { carvingDepth, runSources } from './sourceRun';
import { buildCatchment, collectRunoff } from './catchment';
import { simulateSource } from './waterSim';
import { curveLengths, riverCurve } from '../model/rivers';
import { defaultPlanet } from '../core/planet';
import { TerrainModel } from './TerrainModel';
import { RiverField, riverDistance } from './riverField';
import { isOpenWater } from './lakes';

describe('terrain-fed river courses', () => {
  it('keeps the authored name and visibility when the discharge changes', () => {
    const { model, at } = riverScene(1);
    const s: WaterSource = { id: 's', at, q: 2, name: '', aridity: -800, widthM: null, made: { lakes: [], end: 'dry' }, locked: false };
    const opts = { seed: 7, color: '#4f86ad' };
    const first = runSources(model, { paths: {}, sources: {} }, { s }, ['s'], [], [], opts).after;
    const p = first.paths['s-r0'];
    expect(p.widenBelowTributaries).toBe(true);
    const style = { name: 'Headwater', hidden: true, secret: true, showName: false, widenBelowTributaries: false };
    const before = { ...first, paths: { ...first.paths, [p.id]: { ...p, ...style } } };
    const next = runSources(model, before, { s: { ...s, q: 50 } }, ['s'], [], [], opts).after.paths[p.id];
    expect(next).toMatchObject(style);
    expect(next.width).toBeGreaterThan(p.width);
  });

  it('carries a catchment-fed source through the planet seam without changing its course or losing the drawn channel', () => {
    const W = 128, H = 64;
    const heights = Float32Array.from({ length: W * H }, (_, k) => {
      const x = k % W, ux = x >= W / 2 ? x - W : x, y = Math.floor(k / W);
      return ux >= 25 ? -20 : 70 - (ux + 20) + 0.2 * (y - H / 2) ** 2;
    });
    const fresh = () => { const m = new TerrainModel({ ...defaultPlanet(), gridWidth: W, gridHeight: H, radiusKm: 20 }); m.height.loadFull(heights); return m; };
    const model = fresh();
    const source: WaterSource = { id: 'seam', name: '', at: [W - 18.2, H / 2 + 0.3], q: 1, catchment: true, widthM: null, aridity: -800, made: { lakes: [], end: 'dry' }, locked: false };
    const run = (m: TerrainModel) => runSources(m, { paths: {}, sources: {} }, { seam: source }, ['seam'], [], [], { seed: 11, color: '#4f86ad' });
    const result = run(model), paths = result.after.paths;
    expect(result.after.sources.seam.made.end).toBe('sea');
    const main = Object.values(paths).find((p) => p.flow)!;
    expect(main.points[0]).toEqual(source.at);
    expect(main.points.some(([x]) => x > W)).toBe(true);
    expect(main.flow!.at(-1)!).toBeGreaterThan(main.flow![0]);
    expect(model.height.toFull((n) => new Float32Array(n))).toEqual(heights);
    expect(run(fresh()).after.paths).toEqual(paths);
    const field = new RiverField(model);
    field.sync(paths);
    for (const p of Object.values(paths)) for (const [x, y] of riverCurve(p.points)) {
      const wx = model.geo.wrapX(x);
      if (!isOpenWater(model, wx, y)) expect(riverDistance(field.grid, wx, y, 0.35 / 128, 1 / 128)).toBeLessThan(1 / 128);
    }
  });

  it('starts at the placed spring rather than the centre of its terrain cell', () => {
    const { model } = riverScene(1);
    const source: WaterSource = { id: 'spring', name: '', at: [200.2, 40.9], q: 1, catchment: true, widthM: null, aridity: -800, made: { lakes: [], end: 'dry' }, locked: false };
    const result = runSources(model, { paths: {}, sources: {} }, { spring: source }, ['spring'], [], [], { seed: 11, color: '#4f86ad' });
    expect(result.after.paths['spring-r0'].points[0]).toEqual(source.at);
  });

  it('keeps the exact meeting point when a course continues through a lake', () => {
    const { model, at } = riverScene(5);
    const source: WaterSource = { id: 'spring', name: '', at, q: 1, catchment: true, widthM: null, aridity: -800, made: { lakes: [], end: 'dry' }, locked: false };
    const result = runSources(model, { paths: {}, sources: {} }, { spring: source }, ['spring'], [], [], { seed: 11, color: '#4f86ad' });
    const main = Object.values(result.after.paths).filter((p) => p.flow);
    expect(main.length).toBeGreaterThan(1);
    for (let i = 1; i < main.length; i++) expect(main[i].points[0]).toEqual(main[i - 1].points.at(-1));
  });

  it('leaves whole horseshoe oxbows instead of short scraps', () => {
    const { model, at } = riverScene(3);
    const source: WaterSource = { id: 'test-source', name: '', at, q: 1, catchment: true, widthM: null, aridity: -800, made: { lakes: [], end: 'dry' }, locked: false };
    const result = runSources(model, { paths: {}, sources: {} }, { [source.id]: source }, [source.id], [], [], { seed: 11, color: '#4f86ad' });
    const bows = Object.values(result.after.paths).filter((p) => p.oxbow);
    expect(bows.length).toBeGreaterThan(0);
    const scraps = bows.filter((p) => {
      const c = riverCurve(p.points), length = curveLengths(c).at(-1)!;
      return length < 8 * 0.3 || Math.hypot(c.at(-1)![0] - c[0][0], c.at(-1)![1] - c[0][1]) > length / 2;
    });
    expect(scraps.map((p) => p.id)).toEqual([]);
  });
  it.each([[1, 1.25, 1.6], [2, 1.25, 1.6], [3, 1.6, 2.3], [30, 1.03, 1.1]] as const)('follows the slope target on C%i', (scene, low, high) => {
    const { model, at } = riverScene(scene === 30 ? 1 : scene);
    if (scene === 30) for (const tile of model.height.tiles.values()) for (let i = 0; i < tile.length; i++) tile[i] *= 30;
    const source: WaterSource = { id: 'test-source', name: '', at, q: 1, catchment: true, widthM: null, aridity: -800, made: { lakes: [], end: 'dry' }, locked: false };
    const catchment = buildCatchment(model);
    const route = simulateSource(model, { at, q: 1, aridity: -800, seepage: 0, carve: carvingDepth, runoff: collectRunoff(catchment, -800), seed: 11 });
    expect(wetFlowDrops(model, route.rivers, catchment)).toEqual([]);
    const valleyKm = route.rivers.reduce((len, r) => len + r.points.slice(1).reduce((s, p, i) => s + model.geo.distanceKm(...r.points[i], ...p), 0), 0);
    const result = runSources(model, { paths: {}, sources: {} }, { [source.id]: source }, [source.id], [], [], { seed: 11, color: '#4f86ad', catchment });
    const main = Object.values(result.after.paths).find((p) => p.flow)!;
    const metrics = riverMetrics(main, model.geo);
    console.info(JSON.stringify({ scene, valleyKm, ...metrics, straightReaches: undefined }));
    if (valleyKm > 100) expect(Math.sqrt(metrics.qMouth / metrics.qSource)).toBeGreaterThanOrEqual(2);
    expect(metrics.sinuosity, JSON.stringify({ ...metrics, straightReaches: undefined })).toBeGreaterThanOrEqual(low);
    expect(metrics.sinuosity, JSON.stringify({ ...metrics, straightReaches: undefined })).toBeLessThanOrEqual(high);
    if (scene === 3) {
      expect(metrics.wavelength, JSON.stringify({ ...metrics, straightReaches: undefined })).toBeGreaterThanOrEqual(8);
      expect(metrics.wavelength, JSON.stringify({ ...metrics, straightReaches: undefined })).toBeLessThanOrEqual(16);
    }
  });
});
