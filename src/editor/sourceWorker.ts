import { t } from '../i18n';
import { history } from '../model/history';
import type { WaterSource } from '../model/types';
import { registerPreparedRivers, type PreparedRiver } from '../terrain/riverField';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import type { SourceReply, SourceRequest } from '../terrain/source.worker';
import type { SourceRunOptions, Water, WaterRun } from '../terrain/sourceRun';
import type { TerrainModel, TileChange } from '../terrain/TerrainModel';
import { editor } from './Editor';

let worker: Worker | null = null;
let pending: { cancel: () => void; finished: Promise<void> } | null = null;
let owner: TerrainModel | null = null;

/** Cancel a pending transaction (including on undo or when another project opens). */
export function cancelSources() {
  pending?.cancel();
  worker?.terminate();
  worker = null;
  pending = null;
  owner = null;
}

// A completed worker still holds drainage from its last snapshot. Undo/redo can
// restore another valley without running it, so discard that cache even when idle.
history.subscribe((action) => { if (action !== 'push') cancelSources(); });

const revisionOf = (m: TerrainModel) => `${m.revision.height}:${m.revision.lake}:${m.revision.biome}`;
const turn = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Terrain updates wait behind explicit source edits instead of cancelling them. */
export async function waitForSources() {
  while (pending) await pending.finished;
}

/**
 * Run on a snapshot and return only a result still belonging to this document and relief.
 * Copy tiles in short batches: copying all of a 4096² raster in one postMessage stalls input.
 * The worker stays alive to cache drainage until heights or planet settings change.
 */
export async function calculateSources(model: TerrainModel, before: Water, next: Water['sources'], run: string[], removed: WaterSource[], cut: string[], options: Pick<SourceRunOptions, 'seed' | 'color' | 'minLoop'>, following?: () => TileChange[]): Promise<WaterRun | null> {
  if (pending || owner !== model) cancelSources();
  owner = model;
  const doc = useDoc.getState().doc;
  const belongs = () => editor.model === model && useDoc.getState().doc.paths === doc.paths && useDoc.getState().doc.sources === doc.sources;
  const previousBusy = useEditor.getState().busy;
  const previousCancel = useEditor.getState().busyCancel;
  const st = useEditor.getState();
  let cancelled = false;
  const forced = new Set(run);
  let resolveRun: ((result: WaterRun | null) => void) | null = null;
  let finished!: () => void;
  const job = { finished: new Promise<void>((resolve) => { finished = resolve; }), cancel: () => {
    cancelled = true;
    resolveRun?.(null);
    if (pending === job) { pending = null; if (!following) st.set({ busy: previousBusy, busyCancel: previousCancel }); }
  } };
  pending = job;
  const unwatch = history.subscribe((action) => { if (!following || action !== 'push') cancelSources(); });
  if (!following) st.set({ busy: t('Preparing the river…'), busyCancel: cancelSources });
  try {
    while (!cancelled && belongs()) {
      const revision = revisionOf(model);
      const planet = model.planet;
      const unchanged = () => revisionOf(model) === revision && model.planet === planet;
      const w = worker ?? (worker = new Worker(new URL('../terrain/source.worker.ts', import.meta.url), { type: 'module' }));
      const send = (message: SourceRequest) => w.postMessage(message);
      let fields: PreparedRiver[] | undefined;
      let affected: string[] = [];
      const result = new Promise<WaterRun | null>((resolve, reject) => {
        resolveRun = resolve;
        w.onerror = (e) => reject(new Error(e.message));
        w.onmessage = (e: MessageEvent<SourceReply>) => {
          const m = e.data;
          if (cancelled) return;
          if (m.kind === 'done') { fields = m.fields; affected = m.affected ?? []; resolve(m.result); }
          else if (m.kind === 'error') reject(new Error(m.error));
          else if (!following) {
            const stage = m.stage === 'catchment' ? t('Measuring the catchment…') : m.stage === 'water' ? t('Following the water…') : t('Shaping river bends…');
            st.set({ busy: m.fraction > 0 && m.fraction < 1 ? `${stage} ${Math.round(m.fraction * 100)}%` : stage });
          }
        };
      });
      send({ kind: 'start', planet, defaults: { height: model.height.defaultValue, lake: model.lake.defaultValue, biome: model.biome.defaultValue } });
      let since = performance.now();
      for (const layer of ['height', 'lake', 'biome'] as const) {
        for (const [key, data] of model.grid(layer).tiles) {
          if (cancelled || !belongs()) return null;
          send({ kind: 'tile', layer, key, data });
          if (performance.now() - since > 8) { await turn(); since = performance.now(); }
        }
      }
      // Changed tiles are streamed too: a whole-map edit must not be cloned in one task.
      const ground = following?.().filter((c) => c.layer === 'height') ?? [];
      for (let index = 0; index < ground.length; index++) {
        const c = ground[index], keys = new Set([...c.before.keys(), ...c.after.keys()]);
        if (!keys.size) keys.add(-1);
        for (const key of keys) {
          if (cancelled || !belongs()) return null;
          send({ kind: 'ground', index, key, before: c.before.get(key) ?? null, after: c.after.get(key) ?? null, beforeDefault: c.beforeDefault, afterDefault: c.afterDefault });
          if (performance.now() - since > 8) { await turn(); since = performance.now(); }
        }
      }
      if (cancelled || !belongs()) return null;
      // An edit during copying invalidates the snapshot, before any calculation is started.
      if (!unchanged()) continue;
      send({ kind: 'run', key: `${model.revision.height}:${JSON.stringify(planet)}`, before, next, run: [...forced], removed, cut, following: !!following, options });
      const out = await result;
      if (!out || cancelled || !belongs()) return null;
      if (!unchanged()) { for (const id of affected) forced.add(id); continue; }
      // Structured cloning preserves sharing within a reply, but not with the editor.
      // Keep identities of untouched features, or every river is redrawn on delivery.
      for (const [id, p] of Object.entries(out.after.paths)) if (p === out.before.paths[id]) out.after.paths[id] = before.paths[id];
      for (const [id, s] of Object.entries(out.after.sources)) if (s === out.before.sources[id]) out.after.sources[id] = before.sources[id];
      if (Object.keys(out.after.paths).length === Object.keys(before.paths).length && Object.entries(out.after.paths).every(([id, p]) => p === before.paths[id])) out.after.paths = before.paths;
      if (Object.keys(out.after.sources).length === Object.keys(before.sources).length && Object.entries(out.after.sources).every(([id, s]) => s === before.sources[id])) out.after.sources = before.sources;
      if (fields) registerPreparedRivers(out.after.paths, fields);
      return { ...out, before };
    }
    return null;
  } catch (e) {
    console.error(e);
    st.notify(t('The river could not be calculated. Your map has not changed.'));
    worker?.terminate();
    worker = null;
    return null;
  } finally {
    unwatch();
    if (pending === job) {
      pending = null;
      if (!following) st.set({ busy: previousBusy, busyCancel: previousCancel });
    }
    finished();
  }
}
