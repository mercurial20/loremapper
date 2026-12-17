import { riverCurve } from '../model/rivers';
import type { Catchment } from './catchment';
import { lakeAt } from './lakes';
import type { Water } from './sourceRun';
import type { TerrainModel, TileChange } from './TerrainModel';

/** Exact edited cells; used on the worker, including for whole-layer edits. */
export function changedHeightCells(model: TerrainModel, changes: TileChange[]): Set<number> {
  const cells = new Set<number>(), g = model.height, TS = g.TS;
  for (const c of changes) {
    if (c.layer !== 'height') continue;
    const beforeDefault = c.beforeDefault ?? g.defaultValue, afterDefault = c.afterDefault ?? g.defaultValue;
    const keys = beforeDefault !== afterDefault ? Array.from({ length: g.tileCount }, (_, i) => i) : new Set([...c.before.keys(), ...c.after.keys()]);
    for (const key of keys) {
      const before = c.before.get(key), after = c.after.get(key), [tx, ty] = g.tileXY(key);
      for (let i = 0; i < TS * TS; i++) {
        if ((before?.[i] ?? beforeDefault) === (after?.[i] ?? afterDefault)) continue;
        const x = tx * TS + i % TS, y = ty * TS + Math.floor(i / TS);
        if (x < model.W && y < model.H) cells.add(y * model.W + x);
      }
    }
  }
  return cells;
}

/**
 * A river depends on the ground near its course and on upstream drainage, before AND
 * after an edit. The latter catches a divide lowered to capture a neighbouring valley.
 * All raster scans and drainage queries stay on the worker.
 */
export function affectedSources(model: TerrainModel, water: Water, changes: TileChange[], previous?: Catchment, current?: Catchment): string[] {
  const changed = changedHeightCells(model, changes);
  if (!changed.size) return [];
  const { W, H, geo } = model;
  const orders = [previous, current].filter((c): c is Catchment => !!c).map((c) => ({ c, changed: [...changed].map((k) => c.start[k]).sort((a, b) => a - b) }));
  const upstreamChanged = (k: number) => orders.some(({ c, changed }) => {
    const from = c.start[k], to = c.end[k];
    if (to <= from) return false;
    let lo = 0, hi = changed.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (changed[mid] < from) lo = mid + 1; else hi = mid; }
    return lo < changed.length && changed[lo] < to;
  });
  const near = new Set<number>();
  for (const k of changed) for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
    const x = geo.wrapX(k % W + dx), y = Math.floor(k / W) + dy;
    if (x >= 0 && x < W && y >= 0 && y < H) near.add(y * W + x);
  }
  const paths = Object.values(water.paths);
  return Object.values(water.sources).filter((s) => {
    const cells = new Set<number>([Math.floor(s.at[1]) * W + geo.wrapX(Math.floor(s.at[0]))]);
    for (const p of paths) if (p.source === s.id && !p.oxbow) {
      const curve = riverCurve(p.points);
      for (let i = 1; i < curve.length; i++) {
        const a = curve[i - 1], b = curve[i], dx = geo.deltaX(a[0], b[0]), dy = b[1] - a[1];
        const steps = Math.max(1, Math.ceil(2 * Math.max(Math.abs(dx), Math.abs(dy))));
        for (let j = 0; j <= steps; j++) cells.add(Math.floor(a[1] + dy * j / steps) * W + geo.wrapX(Math.floor(a[0] + dx * j / steps)));
      }
    }
    for (const k of s.made.lakes) {
      // Following the brush may already have emptied the lake on this snapshot.
      cells.add(k);
      for (const cell of lakeAt(model, k % W + 0.5, Math.floor(k / W) + 0.5)) cells.add(cell);
    }
    for (const k of cells) if (near.has(k) || (s.catchment && upstreamChanged(k))) return true;
    return false;
  }).map((s) => s.id);
}
