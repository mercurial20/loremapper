import { describe, expect, it } from 'vitest';
import { flatMap } from '../core/planet';
import type { PathFeature, WaterSource } from '../model/types';
import { buildCatchment } from './catchment';
import { affectedSources, changedHeightCells } from './sourceDependencies';
import { TerrainModel, type TileChange } from './TerrainModel';

function valleys() {
  const W = 128, H = 128, model = new TerrainModel({ ...flatMap(128, 128), gridWidth: W, gridHeight: H, cellKm: 1 });
  model.height.loadFull(Float32Array.from({ length: W * H }, (_, k) => {
    const x = k % W, y = Math.floor(k / W), centre = x < 64 ? 32 : 96;
    return y >= 120 ? -20 : 200 - y + 2 * Math.abs(x - centre);
  }));
  const sources: Record<string, WaterSource> = {}, paths: Record<string, PathFeature> = {};
  for (const [id, x] of [['left', 32], ['right', 96]] as const) {
    sources[id] = { id, name: '', at: [x + 0.5, 60.5], q: 1, catchment: true, widthM: null, aridity: -800, locked: false, made: { lakes: [], end: 'sea' } };
    paths[id] = { id, source: id, kind: 'river', points: [[x + 0.5, 60.5], [x + 0.5, 120.5]], width: 0.02, physicalWidth: true, color: '#4f86ad', style: 'solid', taper: true, name: '', hidden: false, locked: false };
  }
  const edit = (x: number, y: number): TileChange => {
    const key = model.height.key(0, 0), before = model.height.getTile(0, 0)!.slice(), after = before.slice();
    after[y * model.TS + x] += 0.1;
    return { layer: 'height', before: new Map([[key, before]]), after: new Map([[key, after]]) };
  };
  return { model, water: { sources, paths }, edit };
}

describe('source dependencies on edited ground', () => {
  it('selects the upstream side valley and leaves an independent source alone', () => {
    const { model, water, edit } = valleys(), catchment = buildCatchment(model);
    expect(affectedSources(model, water, [edit(40, 20)], catchment, catchment)).toEqual(['left']);
    expect(affectedSources(model, water, [edit(110, 20)], catchment, catchment)).toEqual(['right']);
    expect(affectedSources(model, water, [edit(20, 124)], catchment, catchment)).toEqual([]);
  });

  it('remembers the bed of a pond that the terrain edit has just drained', () => {
    const { model, water, edit } = valleys();
    water.sources.left.made.lakes = [18 * model.W + 42];
    expect(affectedSources(model, water, [edit(42, 18)])).toEqual(['left']);
  });

  it('notices both a lost catchment and newly captured land', () => {
    const { model, water, edit } = valleys(), catchment = buildCatchment(model);
    const empty = { ...catchment, end: catchment.start };
    expect(affectedSources(model, water, [edit(40, 20)], catchment, empty)).toEqual(['left']);
    expect(affectedSources(model, water, [edit(40, 20)], empty, catchment)).toEqual(['left']);
  });

  it('includes a course touched by the brush, and ignores identical tile snapshots', () => {
    const { model, water, edit } = valleys();
    expect([...changedHeightCells(model, [edit(32, 90)])]).toEqual([90 * model.W + 32]);
    expect(affectedSources(model, water, [edit(32, 90)])).toEqual(['left']);
    const c = edit(32, 90);
    expect(affectedSources(model, water, [{ ...c, after: c.before }])).toEqual([]);
  });
});
