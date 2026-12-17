import { routeRiverThrough } from '../model/riverRoute';
import { riverCurve } from '../model/rivers';
import type { PathFeature, Vec2 } from '../model/types';
import type { CellRect, TerrainModel, TileChange } from './TerrainModel';

/** Keep the exact footprint of a brush edit. A planetary tile can be thousands
 * of kilometres across, so rerouting every river touching the tile is costly. */
function changedGround(model: TerrainModel, changes: TileChange[]): CellRect[] {
  const { height, TS } = model;
  const boxes: CellRect[] = [];
  for (const change of changes) {
    if (change.layer !== 'height') continue;
    for (const [key, after] of change.after) {
      const before = change.before.get(key);
      let left = TS, right = -1, top = TS, bottom = -1;
      for (let i = 0; i < TS * TS; i++) {
        if ((before?.[i] ?? height.defaultValue) === (after?.[i] ?? height.defaultValue)) continue;
        const x = i % TS, y = Math.floor(i / TS);
        left = Math.min(left, x); right = Math.max(right, x);
        top = Math.min(top, y); bottom = Math.max(bottom, y);
      }
      if (right < left) continue;
      const [tx, ty] = height.tileXY(key);
      // The ground interpolator samples two cells on each side.
      boxes.push({ x0: tx * TS + left - 2, x1: tx * TS + right + 3, y0: ty * TS + top - 2, y1: ty * TS + bottom + 3 });
    }
  }
  return boxes;
}

/** Reconnect just the blocked stretch of a hand-drawn river. Keep both
 * endpoints, and keep the old way if the new one climbs as much. */
export function riverDetours(model: TerrainModel, paths: Record<string, PathFeature>, changes: TileChange[]) {
  const rivers = Object.values(paths).filter((p) => p.kind === 'river' && p.followLand && !p.source && !p.locked && !p.oxbow);
  if (!rivers.length) return null;
  const boxes = changedGround(model, changes);
  const heightAt = (x: number, y: number) => model.drawnHeightAt(x, y);
  const land = { heightAt, w: model.W, h: model.H, seaLevel: model.seaLevel };
  const climb = (points: Vec2[]) => {
    let up = 0, last = Infinity;
    const curve = riverCurve(points);
    for (let i = 1; i < curve.length; i++) {
      const [ax, ay] = curve[i - 1], [bx, by] = curve[i];
      // A straight two-point spline has only its endpoints.
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) * 2));
      for (let j = i === 1 ? 0 : 1; j <= steps; j++) {
        const level = Math.max(model.seaLevel, heightAt(ax + (bx - ax) * j / steps, ay + (by - ay) * j / steps));
        up += Math.max(0, level - last);
        last = level;
      }
    }
    return up;
  };
  let next: typeof paths | null = null;
  for (const p of rivers) {
    const { points } = p;
    let first = points.length, last = 0;
    for (let i = 1; i < points.length; i++) {
      const [x, y] = points[i - 1], [u, v] = points[i];
      if (!boxes.some((box) => {
        if (Math.max(y, v) < box.y0 || Math.min(y, v) > box.y1) return false;
        const dx = Math.abs(model.geo.deltaX((x + u) / 2, (box.x0 + box.x1) / 2));
        return dx <= (Math.abs(x - u) + box.x1 - box.x0) / 2;
      })) continue;
      first = Math.min(first, i - 1);
      last = i;
    }
    if (last <= first) continue;
    const old = points.slice(first, last + 1);
    const rise = climb(old);
    if (rise < 0.01) continue;
    const detour = routeRiverThrough(land, [points[first], points[last]], model.geo.kmPerCellY * 1000);
    if (climb(detour) >= rise - 0.01) continue;
    next ??= { ...paths };
    next[p.id] = { ...p, points: [...points.slice(0, first), ...detour, ...points.slice(last + 1)] };
  }
  return next;
}
