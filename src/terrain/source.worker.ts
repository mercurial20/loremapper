import type { PlanetSettings } from '../core/planet';
import type { WaterSource } from '../model/types';
import { RiverField, type PreparedRiver } from '../render/riverField';
import { buildCatchment, type Catchment } from './catchment';
import { affectedSources } from './sourceDependencies';
import { runSources, type SourceRunOptions, type Water, type WaterRun } from './sourceRun';
import { TerrainModel, type TileChange } from './TerrainModel';
import type { RasterArray } from './TileGrid';

export type SourceLayer = 'height' | 'lake' | 'biome';
export type SourceRequest =
  | { kind: 'start'; planet: PlanetSettings; defaults: Record<SourceLayer, number> }
  | { kind: 'tile'; layer: SourceLayer; key: number; data: RasterArray }
  | { kind: 'ground'; index: number; key: number; before: RasterArray | null; after: RasterArray | null; beforeDefault?: number; afterDefault?: number }
  | { kind: 'run'; key: string; before: Water; next: Water['sources']; run: string[]; removed: WaterSource[]; cut: string[]; following?: boolean; options: Pick<SourceRunOptions, 'seed' | 'color' | 'minLoop'> };
export type SourceReply =
  | { kind: 'progress'; stage: 'catchment' | 'water' | 'meanders'; fraction: number }
  | { kind: 'done'; result: WaterRun; fields?: PreparedRiver[]; affected?: string[] }
  | { kind: 'error'; error: string };

const post = (reply: SourceReply, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(reply, transfer);
let model: TerrainModel | null = null;
let cached: { key: string; value: Catchment } | null = null;
let ground: TileChange[] = [];

self.onmessage = (e: MessageEvent<SourceRequest>) => {
  const m = e.data;
  if (m.kind === 'start') {
    model = new TerrainModel(m.planet);
    ground = [];
    for (const layer of ['height', 'lake', 'biome'] as const) model[layer].defaultValue = m.defaults[layer];
    return;
  }
  if (!model) return;
  if (m.kind === 'tile') {
    model.grid(m.layer).tiles.set(m.key, m.data);
    return;
  }
  if (m.kind === 'ground') {
    const c = ground[m.index] ?? (ground[m.index] = { layer: 'height', before: new Map(), after: new Map(), beforeDefault: m.beforeDefault, afterDefault: m.afterDefault });
    if (m.key >= 0) { c.before.set(m.key, m.before); c.after.set(m.key, m.after); }
    return;
  }
  try {
    const progress: SourceRunOptions['progress'] = (stage, fraction) => post({ kind: 'progress', stage, fraction });
    let catchment = cached?.key === m.key ? cached.value : undefined;
    let run = m.run, cut = m.cut;
    if (m.following) {
      let previous = cached?.value;
      if (Object.values(m.next).some((s) => s.catchment)) {
        if (!previous) {
          // A saved map has no worker cache. Reconstruct the pre-edit drainage once,
          // so a diverted catchment is still noticed after it no longer feeds the river.
          const old = new TerrainModel(model.planet);
          old.height.defaultValue = model.height.defaultValue;
          for (const [key, data] of model.height.tiles) old.height.tiles.set(key, data);
          for (const c of ground.slice().reverse()) old.applyTiles(c, 'before');
          previous = buildCatchment(old);
        }
        catchment ??= buildCatchment(model);
      }
      run = [...new Set([...run, ...affectedSources(model, m.before, ground, previous, catchment)])];
      cut = run.filter((id) => m.next[id]?.cuts);
    }
    const options = { ...m.options, catchment, progress };
    const result = run.length || m.removed.length ? runSources(model, m.before, m.next, run, m.removed, cut, options) : { before: m.before, after: m.before, changes: [] };
    const changed = new Set(Object.values(result.after.paths).filter((p) => p.source && result.after.sources[p.source]?.catchment && p !== m.before.paths[p.id]).map((p) => p.source!));
    const fields = RiverField.prepareSources(model, result.after.paths, changed);
    cached = !cut.length && options.catchment ? { key: m.key, value: options.catchment } : null;
    // The next run starts with a fresh terrain snapshot. Transfer changed tiles instead of
    // copying a second large raster back to the main thread; catchment arrays stay cached here.
    const buffers = new Set<ArrayBuffer>();
    for (const c of result.changes) for (const a of [...c.before.values(), ...c.after.values()]) if (a) buffers.add(a.buffer as ArrayBuffer);
    for (const f of fields) {
      for (const data of f.tiles.values()) buffers.add(data.buffer as ArrayBuffer);
      for (const data of [f.shape.pts, f.shape.hw, f.blocks]) buffers.add(data.buffer as ArrayBuffer);
    }
    post({ kind: 'done', result, fields, affected: run }, [...buffers]);
    model = null;
  } catch (error) {
    post({ kind: 'error', error: error instanceof Error ? error.message : String(error) });
    model = null;
  }
};
