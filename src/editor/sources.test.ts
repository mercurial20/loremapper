import { afterEach, describe, expect, it, vi } from 'vitest';
import { history } from '../model/history';
import { emptyDocument } from '../model/types';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import { riverScene } from '../terrain/riverFixtures';
import { editor } from './Editor';
import { addSource, pushGroundChange, rerunAllSources, setSourceWidth } from './sources';

vi.mock('./Editor', () => ({ editor: { model: null } }));
vi.mock('./sourceWorker', async () => {
  const { runSources } = await import('../terrain/sourceRun');
  const { buildCatchment } = await import('../terrain/catchment');
  const { affectedSources } = await import('../terrain/sourceDependencies');
  const { TerrainModel } = await import('../terrain/TerrainModel');
  return { waitForSources: async () => {}, calculateSources: async (...[model, before, next, run, removed, cut, options, following]: Parameters<typeof import('./sourceWorker').calculateSources>) => {
    const copy = new TerrainModel(model.planet);
    for (const layer of ['height', 'lake', 'biome'] as const) {
      copy[layer].defaultValue = model[layer].defaultValue;
      for (const [key, data] of model.grid(layer).tiles) copy.grid(layer).tiles.set(key, data.slice());
    }
    if (following) run = affectedSources(copy, before, following(), undefined, buildCatchment(copy));
    return runSources(copy, before, next, run, removed, cut, options);
  } };
});

afterEach(() => {
  history.clear();
  useDoc.setState({ doc: emptyDocument(), meta: null });
  useEditor.setState({ sourceWidthM: null });
  editor.model = null;
});

describe('physical widths of sources', () => {
  it.each([1, 2] as const)('makes a physical river on C%i and keeps manual width through a rerun', async (scene) => {
    const { model, at } = riverScene(scene);
    editor.model = model;
    const id = (await addSource(at, 100))!;
    const paths = useDoc.getState().doc.paths;
    const main = Object.values(paths).find((p) => p.flow)!;
    expect(useDoc.getState().doc.sources[id].widthM).toBeNull();
    expect(main.physicalWidth).toBe(true);
    expect(main.width * model.geo.kmPerCellY * 1000).toBeCloseTo(4.5 * Math.sqrt(Math.max(...main.flow!)), 10);
    expect(main.width).toBeLessThan(0.25);

    setSourceWidth(id, 600);
    const changed = useDoc.getState().doc.paths[main.id];
    expect(changed.points).toBe(main.points);
    expect(changed.width * model.geo.kmPerCellY * 1000).toBeCloseTo(600, 10);
    history.undo();
    expect(useDoc.getState().doc.paths).toBe(paths);
    expect(useDoc.getState().doc.sources[id].widthM).toBeNull();
    history.redo();
    await rerunAllSources();
    expect(useDoc.getState().doc.sources[id].widthM).toBe(600);
    for (const p of Object.values(useDoc.getState().doc.paths)) if (p.flow) expect(p.width * model.geo.kmPerCellY * 1000).toBeCloseTo(600, 10);
  });
});

it('folds recalculated water into the same undo step as a terrain edit', async () => {
  const { model, at } = riverScene(1);
  editor.model = model;
  await addSource(at, 1);
  const before = useDoc.getState().doc.paths;
  const height = model.height.toFull((n) => new Float32Array(n));
  const change = model.replaceLayer('height', height.map((h) => h + 10));
  const changes = [change];
  pushGroundChange(model, changes, {
    label: 'Change terrain',
    undo: () => { for (const c of changes.slice().reverse()) model.applyTiles(c, 'before'); },
    redo: () => { for (const c of changes) model.applyTiles(c, 'after'); },
  });
  await vi.waitFor(() => expect(useDoc.getState().doc.paths).not.toBe(before), { timeout: 5000 });
  const after = useDoc.getState().doc.paths;
  const edited = model.height.toFull((n) => new Float32Array(n));
  expect(history.undoLabel).toBe('Change terrain');
  history.undo();
  expect(useDoc.getState().doc.paths).toBe(before);
  expect(model.height.toFull((n) => new Float32Array(n))).toEqual(height);
  history.redo();
  expect(useDoc.getState().doc.paths).toBe(after);
  expect(model.height.toFull((n) => new Float32Array(n))).toEqual(edited);
});
