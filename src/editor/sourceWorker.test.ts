import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flatMap } from '../core/planet';
import { history } from '../model/history';
import { emptyDocument, type PathFeature } from '../model/types';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import { riverScene } from '../terrain/riverFixtures';
import { buildCatchment } from '../terrain/catchment';
import { affectedSources } from '../terrain/sourceDependencies';
import type { SourceReply, SourceRequest } from '../terrain/source.worker';
import type { Water } from '../terrain/sourceRun';
import { TerrainModel, type TileChange } from '../terrain/TerrainModel';
import { editor } from './Editor';
import { calculateSources, cancelSources } from './sourceWorker';
import { pushGroundChange } from './sources';

vi.mock('./Editor', () => ({ editor: { model: null } }));

class TestWorker {
  static instances: TestWorker[] = [];
  messages: SourceRequest[] = [];
  terminated = false;
  onmessage: ((e: { data: SourceReply }) => void) | null = null;
  onerror: ((e: { message: string }) => void) | null = null;
  constructor() { TestWorker.instances.push(this); }
  postMessage(m: SourceRequest) { this.messages.push(m); }
  terminate() { this.terminated = true; }
  reply(m: SourceReply) { this.onmessage?.({ data: m }); }
}

/** Run the actual worker handler, with isolated module state and structured messages. */
class CalculatingWorker extends TestWorker {
  replies: SourceReply[] = [];
  private scope = {
    onmessage: null as ((e: { data: SourceRequest }) => void) | null,
    postMessage: (m: SourceReply) => { this.replies.push(m); this.reply(structuredClone(m)); },
  };
  private ready: Promise<unknown>;
  constructor() {
    super();
    vi.resetModules();
    vi.stubGlobal('self', this.scope);
    this.ready = import('../terrain/source.worker');
  }
  postMessage(m: SourceRequest) {
    super.postMessage(m);
    const data = structuredClone(m);
    void this.ready.then(() => {
      if (this.terminated) return;
      vi.stubGlobal('self', this.scope);
      this.scope.onmessage!({ data });
    });
  }
}

beforeEach(() => {
  vi.stubGlobal('Worker', TestWorker);
  TestWorker.instances = [];
  editor.model = riverScene(1).model;
  useDoc.setState({ doc: emptyDocument(), meta: null });
  useEditor.setState({ busy: null, busyCancel: null });
});
afterEach(() => { cancelSources(); history.clear(); editor.model = null; vi.unstubAllGlobals(); });

const water = (): Water => ({ paths: useDoc.getState().doc.paths, sources: useDoc.getState().doc.sources });
const start = () => calculateSources(editor.model!, water(), {}, [], [], [], { seed: 11, color: '#4f86ad' });
const running = async (count = 1) => {
  await vi.waitFor(() => expect(TestWorker.instances.at(-1)!.messages.filter((m) => m.kind === 'run')).toHaveLength(count));
  return TestWorker.instances.at(-1)!;
};

describe('source worker transactions', () => {
  it('recalculates a source that loses its catchment again after undoing a valley diversion', async () => {
    vi.stubGlobal('Worker', CalculatingWorker);
    const model = new TerrainModel({ ...flatMap(128, 128), gridWidth: 128, gridHeight: 128, cellKm: 1 });
    model.height.loadFull(Float32Array.from({ length: model.W * model.H }, (_, k) => {
      const x = k % model.W, y = Math.floor(k / model.W);
      return y >= 120 ? -20 : 200 - y + 2 * Math.abs(x - 32);
    }));
    editor.model = model;
    const source = { id: 's', name: '', at: [32.5, 60.5] as [number, number], q: 1, widthM: null, catchment: true, aridity: -800, made: { lakes: [], end: 'sea' as const }, locked: false };
    const path: PathFeature = { id: 'r', source: 's', kind: 'river', points: [[32.5, 60.5], [32.5, 120.5]], width: 0.02, physicalWidth: true, color: '#4f86ad', style: 'solid', taper: true, name: '', hidden: false, locked: false };
    useDoc.getState().doc.sources.s = source;
    useDoc.getState().doc.paths.r = path;
    const before = water(), original = buildCatchment(model);
    const divert = (depth: number) => {
      const tile = model.height.ensureTile(0, 0).slice(), after = tile.slice();
      // Intercept the upstream valley, far from the source and its visible course.
      for (let x = 0; x <= 32; x++) after[20 * model.TS + x] = -depth - 32 + x;
      const c: TileChange = { layer: 'height', before: new Map([[0, tile]]), after: new Map([[0, after]]) };
      const changes = [c];
      model.applyTiles(c, 'after');
      pushGroundChange(model, changes, { label: 'Divert valley', undo() { for (const c of changes.slice().reverse()) model.applyTiles(c, 'before'); }, redo() { for (const c of changes) model.applyTiles(c, 'after'); } });
      return c;
    };
    const first = divert(20), diverted = buildCatchment(model);
    // The source is affected only through its OLD catchment. Using the diverted
    // cache for both states would miss it, even though the same valley was edited.
    expect(affectedSources(model, before, [first], original, diverted)).toEqual(['s']);
    expect(affectedSources(model, before, [first], diverted, diverted)).toEqual([]);
    await vi.waitFor(() => expect(useDoc.getState().doc.sources.s).not.toBe(source));
    const oldWorker = TestWorker.instances.at(-1)!;
    history.undo();
    expect(useDoc.getState().doc.sources.s).toBe(source);
    divert(21);
    await vi.waitFor(() => expect(useDoc.getState().doc.sources.s).not.toBe(source));
    const worker = TestWorker.instances.at(-1)! as CalculatingWorker;
    expect(worker.replies.findLast((m) => m.kind === 'done')?.affected).toEqual(['s']);
    expect(oldWorker.terminated).toBe(true);
    expect(worker).not.toBe(oldWorker);
    expect(useEditor.getState().busy).toBeNull();
  });

  it.each(['undo', 'redo'] as const)('discards completed drainage on %s even without a pending calculation', async (action) => {
    history.push({ label: 'Terrain edit', undo() {}, redo() {} });
    if (action === 'redo') history.undo();
    const before = water(), result = start(), worker = await running();
    worker.reply({ kind: 'done', result: { before, after: before, changes: [] } });
    await result;
    expect(worker.terminated).toBe(false);
    history[action]();
    expect(worker.terminated).toBe(true);
  });

  it('keeps two pending strokes in history and recalculates the first after undoing the second', async () => {
    const model = editor.model!, source = { id: 's', name: '', at: [200, 40] as [number, number], q: 1, widthM: null, catchment: true, aridity: null, made: { lakes: [], end: 'sea' as const }, locked: false };
    useDoc.getState().doc.sources.s = source;
    const before = water();
    const stroke = (key: number) => {
      const original = model.height.tiles.get(key)!.slice(), after = original.slice();
      after[0] += 10;
      const changes: import('../terrain/TerrainModel').TileChange[] = [{ layer: 'height', before: new Map([[key, original]]), after: new Map([[key, after]]) }];
      model.applyTiles(changes[0], 'after');
      pushGroundChange(model, changes, { label: `Stroke ${key}`, undo() { for (const c of changes.slice().reverse()) model.applyTiles(c, 'before'); }, redo() { for (const c of changes) model.applyTiles(c, 'after'); } });
    };
    stroke(0);
    const worker = await running();
    stroke(1);
    worker.reply({ kind: 'done', affected: ['s'], result: { before, after: before, changes: [] } });
    await running(2);
    expect(worker.messages.filter((m) => m.kind === 'ground').slice(-2).map((m) => m.index)).toEqual([0, 1]);
    const both = { ...before, sources: { s: { ...source, q: 3 } } };
    worker.reply({ kind: 'done', affected: ['s'], result: { before, after: both, changes: [] } });
    await vi.waitFor(() => expect(useDoc.getState().doc.sources.s.q).toBe(3));
    expect(useEditor.getState().busy).toBeNull();
    history.undo();
    const retry = await running();
    expect(worker.terminated).toBe(true);
    expect(retry).not.toBe(worker);
    const first = { ...before, sources: { s: { ...source, q: 2 } } };
    retry.reply({ kind: 'done', affected: ['s'], result: { before, after: first, changes: [] } });
    await vi.waitFor(() => expect(useDoc.getState().doc.sources.s.q).toBe(2));
    history.redo();
    expect(useDoc.getState().doc.sources.s.q).toBe(3);
    history.undo(); history.undo();
    await Promise.resolve();
    expect(useDoc.getState().doc.sources.s).toBe(source);
  });

  it('keeps unchanged path identities when the worker returns a cloned document', async () => {
    const path: PathFeature = { id: 'old', kind: 'river', points: [[10, 10], [20, 20]], width: 0.02, physicalWidth: true, color: '#4f86ad', style: 'solid', taper: true, name: '', hidden: false, locked: false };
    useDoc.getState().doc.paths.old = path;
    const before = water(), result = start(), worker = await running();
    const copy = structuredClone(before);
    worker.reply({ kind: 'done', result: { before: copy, after: { ...copy, paths: { ...copy.paths, added: { ...path, id: 'added' } } }, changes: [] } });
    expect((await result)!.after.paths.old).toBe(path);
  });

  it('silently retries all affected sources after a second terrain edit', async () => {
    const changes: import('../terrain/TerrainModel').TileChange[] = [];
    const before = water();
    const result = calculateSources(editor.model!, before, {}, [], [], [], { seed: 11, color: '#4f86ad' }, () => changes);
    const worker = await running();
    worker.reply({ kind: 'progress', stage: 'water', fraction: 0.5 });
    expect(useEditor.getState().busy).toBeNull();
    history.push({ label: 'Another brush stroke', undo() {}, redo() {} });
    expect(worker.terminated).toBe(false);
    editor.model!.revision.height++;
    changes.push({ layer: 'height', before: new Map([[0, null]]), after: new Map([[0, new Float32Array(256 * 256)]]) });
    worker.reply({ kind: 'done', affected: ['old-source'], result: { before, after: before, changes: [] } });
    await running(2);
    const request = worker.messages.filter((m) => m.kind === 'run').at(-1)!;
    expect(request.run).toContain('old-source');
    expect(worker.messages.some((m) => m.kind === 'ground')).toBe(true);
    worker.reply({ kind: 'done', result: { before, after: before, changes: [] } });
    expect(await result).not.toBeNull();
    expect(useEditor.getState().busy).toBeNull();
  });

  it('cancels without waiting for the calculation and restores the busy state', async () => {
    const result = start(), worker = await running();
    useEditor.getState().busyCancel!();
    expect(await result).toBeNull();
    expect(worker.terminated).toBe(true);
    expect(useEditor.getState().busy).toBeNull();
  });

  it('recalculates when terrain changes during calculation', async () => {
    const before = water(), result = start(), worker = await running();
    editor.model!.revision.height++;
    worker.reply({ kind: 'done', result: { before, after: before, changes: [] } });
    await running(2);
    worker.reply({ kind: 'done', result: { before, after: before, changes: [] } });
    const applied = await result;
    expect(applied?.before.paths).toBe(before.paths);
    expect(useEditor.getState().busy).toBeNull();
  });

  it('discards results belonging to a different document', async () => {
    const before = water(), result = start(), worker = await running();
    useDoc.setState({ doc: emptyDocument() });
    worker.reply({ kind: 'done', result: { before, after: before, changes: [] } });
    expect(await result).toBeNull();
  });

  it('cancels a pending source when history changes', async () => {
    const result = start(), worker = await running();
    history.push({ label: 'Edit', undo() {}, redo() {} });
    expect(await result).toBeNull();
    expect(worker.terminated).toBe(true);
  });
});
