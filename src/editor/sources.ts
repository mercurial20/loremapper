import { track } from '../analytics';
import { uid } from '../core/math';
import { t } from '../i18n';
import { history, type HistoryEntry } from '../model/history';
import { sourceWidth } from '../model/rivers';
import type { MapDocument, PathFeature, Vec2, WaterSource } from '../model/types';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import { isOpenWater, lakeAt } from '../terrain/lakes';
import type { TerrainModel, TileChange } from '../terrain/TerrainModel';
import { riverDetours } from '../terrain/riverDetour';
import { simulateSource } from '../terrain/waterSim';
import { editor } from './Editor';
import { marshOf, riverCells, smoothCourse, sourceAridity, sourceCarve } from '../terrain/sourceRun';
import { calculateSources, waitForSources } from './sourceWorker';
import type { Water, WaterRun } from '../terrain/sourceRun';
export type { Water, WaterRun } from '../terrain/sourceRun';
export { sourceAridity } from '../terrain/sourceRun';

/*
 * Water sources (alpha): the water of a source runs where the land takes it. Its rivers are
 * ordinary rivers (paths that know their source) and its lakes ordinary lakes; running a source
 * again (a new size, a new place) first takes away what it made before. Every change is one
 * undo step, for the map's water and the document together.
 */

export const setWater = (w: Water) => useDoc.setState((s) => ({ doc: { ...s.doc, paths: w.paths, sources: w.sources }, revision: s.revision + 1 }));

/**
 * Change the sources and run the ones affected (and those whose water joins what they made), as
 * one undo step. `removed` are sources taken away (with what they made).
 */
async function changeSources(label: string, next: Record<string, WaterSource>, run: string[], removed: WaterSource[] = [], cut: string[] = []) {
  const model = editor.model;
  if (!model) return;
  const result = await runSources(model, next, run, removed, cut);
  if (!result) return false;
  const { before, after, changes } = result;
  let bytes = 4096;
  for (const c of changes) for (const v of [...c.before.values(), ...c.after.values()]) bytes += v?.byteLength ?? 0;
  history.push({
    label,
    cost: bytes,
    undo: () => {
      for (const c of changes.slice().reverse()) model.applyTiles(c, 'before');
      setWater(before);
    },
    redo: () => {
      for (const c of changes) model.applyTiles(c, 'after');
      setWater(after);
    },
  });
  track('first_edit');
  return true;
}

/** Apply a validated worker result, preserving the main thread's original document for undo. */
async function runSources(model: TerrainModel, next: Record<string, WaterSource>, run: string[], removed: WaterSource[] = [], cut: string[] = [], before: Water = { paths: useDoc.getState().doc.paths, sources: useDoc.getState().doc.sources }, following?: () => TileChange[]): Promise<WaterRun | null> {
  const result = await calculateSources(model, before, next, run, removed, cut, { seed: useDoc.getState().meta?.seed ?? 0, color: useEditor.getState().pathDefaults.river.color }, following);
  if (!result) return null;
  for (const c of result.changes) model.applyTiles(c, 'after');
  if (result.after.paths !== before.paths || result.after.sources !== before.sources) setWater(result.after);
  return result;
}

interface GroundEdit {
  model: TerrainModel;
  changes: TileChange[];
  ground: TileChange[];
  entry: HistoryEntry;
  active: boolean;
  water: WaterRun | null;
  together: GroundEdit[];
}
const groundQueue = new Set<GroundEdit>();
let followingGround = false;
history.subscribe((action) => { if (action === 'clear') groundQueue.clear(); });

/** Pending brush edits share one calculation; a later stroke never drops an earlier source. */
async function followGround() {
  if (followingGround) return;
  followingGround = true;
  try {
    while (groundQueue.size) {
      await waitForSources();
      for (const e of groundQueue) if (!e.active || e.model !== editor.model) groundQueue.delete(e);
      const first = groundQueue.values().next().value;
      if (!first) break;
      const model = first.model, before = useDoc.getState().doc, revision = model.revision.height;
      const edits = () => [...groundQueue].filter((e) => e.active && e.model === model);
      const result = await sourcesFollowGround(model, () => edits().flatMap((e) => e.ground));
      if (!result) {
        await waitForSources();
        // A foreground edit may have cancelled us; retry against its completed document.
        // A calculation error with no new edits waits for the next edit instead of spinning.
        if (useDoc.getState().doc !== before || model.revision.height !== revision || !first.active || model !== editor.model) continue;
        break;
      }
      const batch = edits(), last = batch.at(-1);
      for (const e of batch) groundQueue.delete(e);
      if (!last) continue;
      last.water = result;
      last.together = batch;
      last.changes.splice(0, last.changes.length, ...last.ground, ...result.changes);
      for (const c of result.changes) for (const v of [...c.before.values(), ...c.after.values()]) last.entry.cost = (last.entry.cost ?? 0) + (v?.byteLength ?? 0);
    }
  } finally { followingGround = false; }
}

/** A ground edit is undoable immediately; the last completed edit takes the derived water. */
export function pushGroundChange(model: TerrainModel, changes: TileChange[], entry: HistoryEntry) {
  const initial = useDoc.getState().doc;
  const rerouted = riverDetours(model, initial.paths, changes);
  const courses = rerouted && { before: initial.paths, after: rerouted, sources: initial.sources };
  if (courses) setWater({ paths: courses.after, sources: courses.sources });
  const e: GroundEdit = { model, changes, ground: changes.slice(), entry, active: true, water: null, together: [] };
  const undo = entry.undo, redo = entry.redo;
  const queue = (edit: GroundEdit) => { groundQueue.add(edit); queueMicrotask(() => void followGround()); };
  entry.undo = () => {
    e.active = false;
    groundQueue.delete(e);
    undo();
    if (e.water) setWater(e.water.before);
    if (courses) setWater({ paths: courses.before, sources: courses.sources });
    // Earlier strokes in a coalesced calculation are still present after this undo.
    for (const prior of e.together) if (prior.active && prior !== e) queue(prior);
  };
  entry.redo = () => {
    e.active = true;
    redo();
    if (courses) setWater({ paths: courses.after, sources: courses.sources });
    if (e.water) { setWater(e.water.after); for (const prior of e.together) groundQueue.delete(prior); }
    else queue(e);
  };
  history.push(entry);
  if (Object.keys(useDoc.getState().doc.sources).length && changes.some((c) => c.layer === 'height')) queue(e);
}

/** Select affected catchments and courses on the worker, silently, against the latest terrain. */
export async function sourcesFollowGround(model: TerrainModel, changes: TileChange[] | (() => TileChange[])): Promise<WaterRun | null> {
  const sources = useDoc.getState().doc.sources;
  if (!Object.keys(sources).length) return null;
  const following = typeof changes === 'function' ? changes : () => changes;
  if (!following().some((c) => c.layer === 'height')) return null;
  return runSources(model, sources, [], [], [], undefined, following);
}

/** Whether water can come out at a point (on land, not in the sea or a lake). */
export function canPlaceSource(at: Vec2): boolean {
  const model = editor.model;
  if (!model) return false;
  const x = model.geo.wrapX(at[0]);
  // (on land: dry lowland under the sea's level too)
  return x >= 0 && x < model.W && at[1] >= 0 && at[1] < model.H && model.landHeightAt(x, at[1]) >= model.seaLevel && !isOpenWater(model, x, at[1]);
}

/** Place a new source; returns its id (null where no water can come out). */
export async function addSource(at: Vec2, q: number): Promise<string | null> {
  if (!canPlaceSource(at)) {
    useEditor.getState().notify(t('A source has to be on land, not in the water'));
    return null;
  }
  const sources = useDoc.getState().doc.sources;
  const n = Object.keys(sources).length;
  const s: WaterSource = { id: uid('source-'), name: t('Source {n}', { n: n + 1 }), at, q, widthM: useEditor.getState().sourceWidthM, catchment: true, aridity: null, made: { lakes: [], end: 'dry' }, locked: false };
  return await changeSources(t('Add a water source'), { ...sources, [s.id]: s }, [s.id]) ? s.id : null;
}

/** Change a source's settings (or move it) and run it again. */
export async function updateSource(id: string, patch: Partial<Pick<WaterSource, 'at' | 'q' | 'aridity' | 'name' | 'cuts' | 'catchment' | 'keepWaterFrom'>>) {
  const sources = useDoc.getState().doc.sources;
  const s = sources[id];
  if (!s) return;
  if (patch.at && !canPlaceSource(patch.at)) {
    useEditor.getState().notify(t('A source has to be on land, not in the water'));
    return;
  }
  const next = { ...sources, [id]: { ...s, ...(patch.at ? { keepWaterFrom: undefined } : {}), ...patch } };
  // a new name changes nothing on the map
  if (Object.keys(patch).every((k) => k === 'name')) {
    useDoc.getState().commit(t('Rename a water source'), () => ({ sources: next }), 'source-name-' + id);
    return;
  }
  // set to cut its way: its rivers cut into the ground along their course now
  if (patch.cuts && !s.cuts) {
    await changeSources(t('Rivers cut their way'), next, [id], [], [id]);
    return;
  }
  await changeSources(patch.at ? t('Move a water source') : t('Change a water source'), next, [id]);
}

/** Retry only the stopped reach without losses; upstream climate and water remain in effect. */
export function continueSource(id: string) {
  const s = useDoc.getState().doc.sources[id];
  if (s) return updateSource(id, { keepWaterFrom: s.made.stoppedAt ?? s.at });
}

/** Change width without changing the course, lakes or ground. The setting survives the next run. */
export function setSourceWidth(id: string, widthM: number | null) {
  const model = editor.model;
  const { sources, paths } = useDoc.getState().doc;
  const s = sources[id];
  if (!model || !s || (widthM !== null && (!Number.isFinite(widthM) || widthM <= 0))) return;
  const cellKm = model.geo.kmPerCellY;
  const next = { ...paths };
  for (const p of Object.values(paths)) {
    if (p.source !== id) continue;
    const width = p.flow?.length === p.points.length
      ? sourceWidth(Math.max(...p.flow), cellKm, widthM)
      : p.width * sourceWidth(s.q, cellKm, widthM) / sourceWidth(s.q, cellKm, s.widthM);
    next[p.id] = { ...p, width, physicalWidth: true };
  }
  useDoc.getState().commit(t('Change river width'), () => ({ paths: next, sources: { ...sources, [id]: { ...s, widthM } } }), 'source-width-' + id);
}

type Removable = Pick<MapDocument, 'objects' | 'paths' | 'territories' | 'labels' | 'sources'>;
const removable = (d: MapDocument): Removable => ({ objects: d.objects, paths: d.paths, territories: d.territories, labels: d.labels, sources: d.sources });

/**
 * Remove sources with the rivers and lakes they made, as one undo step; `also` removes other
 * things in the same step (the rest of a selection being deleted).
 */
export async function removeSources(ids: string[], label: string, also?: (d: MapDocument) => Partial<Removable>) {
  const model = editor.model;
  if (!model || useEditor.getState().readOnly) return;
  const set = (c: Removable) => useDoc.setState((s) => ({ doc: { ...s.doc, ...c }, revision: s.revision + 1 }));
  const before = removable(useDoc.getState().doc);
  const other = also?.(useDoc.getState().doc) ?? {};
  const sources = other.sources ?? before.sources;
  const gone = ids.map((id) => sources[id]).filter((s): s is WaterSource => !!s);
  const next = { ...sources };
  for (const s of gone) delete next[s.id];
  const result = await runSources(model, next, [], gone, [], { sources, paths: other.paths ?? before.paths });
  if (!result) return;
  const { changes } = result;
  const after = { ...before, ...other, ...result.after };
  set(after);
  let bytes = 4096;
  for (const c of changes) for (const v of [...c.before.values(), ...c.after.values()]) bytes += v?.byteLength ?? 0;
  history.push({
    label,
    cost: bytes,
    undo: () => {
      for (const c of changes.slice().reverse()) model.applyTiles(c, 'before');
      set(before);
    },
    redo: () => {
      for (const c of changes) model.applyTiles(c, 'after');
      set(after);
    },
  });
  const active = useEditor.getState().activeSource;
  if (active && ids.includes(active)) useEditor.getState().set({ activeSource: null });
  track('first_edit');
}

/** Remove a source with the rivers and lakes it made. */
export function deleteSource(id: string) {
  return removeSources([id], t('Delete a water source'));
}

/** Remove every source with its rivers and lakes. */
export function deleteAllSources() {
  const ids = Object.keys(useDoc.getState().doc.sources);
  if (ids.length) return removeSources(ids, t('Delete all water sources'));
}

/** Run every source again (after the ground changed in ways no edit told them, say). */
export function rerunAllSources() {
  const sources = useDoc.getState().doc.sources;
  const ids = Object.keys(sources);
  if (ids.length) return changeSources(t('Run the water sources again'), sources, ids);
}

/** Keep what a source made as ordinary rivers and lakes; the source itself goes. */
export function detachSource(id: string) {
  const { sources, paths } = useDoc.getState().doc;
  if (!sources[id]) return;
  const nextSources = { ...sources };
  delete nextSources[id];
  const nextPaths = { ...paths };
  for (const p of Object.values(paths))
    if (p.source === id) {
      const { source: _s, ...rest } = p;
      nextPaths[p.id] = rest;
    }
  if (useEditor.getState().activeSource === id) useEditor.getState().set({ activeSource: null });
  useDoc.getState().commit(t('Keep the rivers, remove their source'), () => ({ sources: nextSources, paths: nextPaths }));
}

/** Where the water of a source would go, roughly and quickly: for a preview while placing or moving one. */
export interface SourcePreview {
  /** Its rivers' courses, smoothed a little. */
  lines: Vec2[][];
  /** The cells of the lakes it would fill. */
  lakes: number[];
  /** Out of time: it goes on beyond these. */
  partial: boolean;
}

/**
 * Where water given out at `at` would go, within `budgetMs` (what is found by then). `self` is a
 * source being moved: its own rivers and lakes are not in the water's way.
 */
export function previewSource(at: Vec2, q: number, aridity: number | null, self?: string, budgetMs = 50): SourcePreview | null {
  const model = editor.model;
  if (!model || !canPlaceSource(at)) return null;
  const { paths, sources } = useDoc.getState().doc;
  const W = model.W;
  const others: Record<string, PathFeature> = {};
  for (const p of Object.values(paths)) if (!self || p.source !== self) others[p.id] = p;
  const cells = riverCells(model, others);
  const notLake = new Set<number>();
  if (self && sources[self]) for (const k of sources[self].made.lakes) for (const c of lakeAt(model, (k % W) + 0.5, Math.floor(k / W) + 0.5)) notLake.add(c);
  const res = simulateSource(
    model,
    { at, q, aridity: sourceAridity(model, { at, aridity }), seepage: 0, carve: sourceCarve(self ? sources[self] ?? {} : {}), seed: useDoc.getState().meta?.seed ?? 0, deadline: performance.now() + budgetMs, notLake, marsh: marshOf(model) },
    (p) => (cells.has(Math.floor(p[1]) * W + ((Math.floor(p[0]) % W) + W) % W) ? { id: '', t: 0 } : null),
  );
  let x0 = at[0];
  const lines = res.rivers.map((r) => {
    const pts: Vec2[] = [];
    for (const [x, y] of r.points) {
      x0 = x0 + model.geo.deltaX(x0, x);
      pts.push([x0, y]);
    }
    return smoothCourse(pts, 1.5);
  });
  return { lines, lakes: res.lakes.flatMap((l) => l.cells), partial: !!res.partial };
}

/** The source nearest to a point within `maxDist` cells. */
export function sourceAt(p: Vec2, maxDist: number): string | null {
  const model = editor.model;
  if (!model) return null;
  let best: string | null = null;
  let bd = maxDist;
  for (const s of Object.values(useDoc.getState().doc.sources)) {
    const d = Math.hypot(model.geo.deltaX(p[0], s.at[0]), s.at[1] - p[1]);
    if (d <= bd) {
      bd = d;
      best = s.id;
    }
  }
  return best;
}
