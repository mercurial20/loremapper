import { flowAt, ownWidth, widthForFlow } from '../model/rivers';
import type { PathFeature, WaterSource } from '../model/types';
import type { AreaLand, AreaRiver } from './areaLand';
import { cutBeds, type KernelRiver } from './detail/v1';
import type { FlowGrid } from './flowGrid';
import { DRY_LAND, isLake } from './TerrainModel';

/** A bounded full-place calculation, independent of camera position and of visible terrain tiles. */
export const FLOW_SIDE = 384;

export function waterSize(land: AreaLand) {
  const step = Math.max(1, Math.max(land.nx, land.ny) / FLOW_SIDE);
  const w = Math.max(1, Math.round(land.nx / step)), h = Math.max(1, Math.round(land.ny / step));
  return { w, h, step, cellM: land.cellKm * 1000 * step };
}

/** Feed the whole cross-section. At an upstream edge the river enters instead of draining out. */
function inlet(grid: FlowGrid, x: number, y: number, width: number, q: number) {
  const { w, h, feeds, drains, depth } = grid;
  const radius = Math.max(1, width / 2);
  const cells: number[] = [];
  let total = 0;
  for (let j = Math.max(0, Math.floor(y - radius - 1)); j < Math.min(h, y + radius + 1); j++)
    for (let i = Math.max(0, Math.floor(x - radius - 1)); i < Math.min(w, x + radius + 1); i++) {
      const d = Math.hypot(i + 0.5 - x, j + 0.5 - y);
      if (d > radius + 1) continue;
      const k = j * w + i;
      drains[k] = 0;
      if (d > radius || !depth[k]) continue;
      cells.push(k);
      total += depth[k];
    }
  if (!total) {
    const k = Math.floor(y) * w + Math.floor(x);
    feeds.set(k, (feeds.get(k) ?? 0) + q);
  } else for (const k of cells) feeds.set(k, (feeds.get(k) ?? 0) + q * depth[k] / total);
}

/** Where the centre line first enters the frame. Its first point often lies outside. */
function entry(r: AreaRiver, w: number, h: number) {
  for (let i = 1; i < r.points.length; i++) {
    const [ax, ay] = r.points[i - 1], [bx, by] = r.points[i];
    // A step of half a cell also catches a stretch crossing the place without a vertex in it.
    const steps = Math.max(1, Math.ceil(2 * Math.hypot(bx - ax, by - ay)));
    for (let j = 0; j <= steps; j++) {
      const t = j / steps;
      const x = ax + t * (bx - ax), y = ay + t * (by - ay);
      if (x >= 0 && y >= 0 && x < w && y < h) {
        const at = r.along[i - 1] * (1 - t) + r.along[i] * t;
        return { x, y, at, width: r.widths[i - 1] * (1 - t) + r.widths[i] * t };
      }
    }
  }
  return null;
}

/** Give a stream at least one connected row of cells even on a diagonal. Broaden
 * just its computational section, reducing its depth so that it stores the same
 * volume per metre. In the shared bed kernel depth is proportional to width^⅝. */
function sections(r: KernelRiver): KernelRiver[] {
  const span = 2;
  if (r.widths.every((width) => width >= span)) return [r];
  const result: KernelRiver[] = [];
  for (let i = 1; i < r.points.length; i++) {
    const a = r.widths[i - 1], b = r.widths[i];
    const scale = Math.max(1, span / Math.max(1e-6, (a + b) / 2));
    result.push({
      points: [r.points[i - 1], r.points[i]],
      widths: [a * scale, b * scale],
      cellM: r.cellM / scale ** (1 + 8 / 5),
    });
  }
  return result;
}

/** Tributaries that joined above the boundary arrive with the main river. A
 * confluence inside the place happens on the grid and needs no additional feed. */
function upstream(paths: Record<string, PathFeature>, cellKm: number) {
  const children = new Map<string, { path: PathFeature; at: number }[]>();
  for (const p of Object.values(paths)) {
    if (p.kind !== 'river' || p.hidden || p.oxbow || p.points.length < 2 || p.outlet?.kind !== 'path') continue;
    const { id, t } = p.outlet;
    const list = children.get(id) ?? [];
    list.push({ path: p, at: t });
    children.set(id, list);
  }
  const discharge = (p: PathFeature, at: number, seen = new Set<string>()): number => {
    if (seen.has(p.id)) return 0;
    seen.add(p.id);
    let q = p.flow?.length === p.points.length ? flowAt(p, at) : (ownWidth(p, at) / widthForFlow(1, cellKm)) ** 2;
    for (const child of children.get(p.id) ?? []) if (child.at < at) q += discharge(child.path, 1, seen);
    return q;
  };
  return discharge;
}

/** The map supplies beds and inflows. No cell on the river line is a permanent source of water. */
export function placeWater(land: AreaLand, paths: Record<string, PathFeature>, sources: Record<string, WaterSource>): FlowGrid & { changedBed: boolean } {
  const { w, h, step, cellM } = waterSize(land);
  const { ground, water, unedited } = land.waterGround(w, h);
  const bed = ground.slice(), depth = new Float32Array(w * h), drains = new Uint8Array(w * h);
  const grid = { w, h, cellM, bed, depth, feeds: new Map<number, number>(), drains, lakes: water, changedBed: false };
  const rivers = land.channels.filter((r) => paths[r.id] && !paths[r.id].hidden).map((r) => ({
    id: r.id, along: r.along, cellM,
    points: r.points.map(([x, y]): [number, number] => [x * w / land.nx, y * h / land.ny]),
    widths: r.widths.map((width) => width / step),
  }));
  cutBeds(bed, w, h, rivers.flatMap(sections));
  for (let i = 0; i < bed.length; i++) {
    const x = i % w, y = Math.floor(i / w);
    const level = water[i];
    // Painting a distant pond or building a town must not resample a brook
    // onto the coarser flood grid. Only use that grid for a disturbed bed.
    if (ground[i] > bed[i] && Math.abs(ground[i] - unedited[i]) > 0.001) grid.changedBed = true;
    if (ground[i] < land.world.seaLevel && level !== DRY_LAND && !isLake(level)) {
      drains[i] = 2;
      bed[i] = land.world.seaLevel;
      continue;
    }
    // Seed the existing channels once. The next frame is driven by head differences alone.
    depth[i] = Math.max((ground[i] - bed[i]) * 0.9, isLake(level) ? level - bed[i] : 0);
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
      drains[i] = 1;
      if (isLake(level)) bed[i] = Math.max(bed[i], level);
    }
  }
  const discharge = upstream(paths, land.world.geo.kmPerCellY);
  const fed = new Set<string>();
  for (const p of Object.values(paths)) if (p.hidden && p.source) fed.add(p.source);
  for (const r of rivers) {
    const path = paths[r.id];
    if (path.oxbow) continue;
    const start = entry(r, w, h);
    if (!start) continue;
    const { x, y, width } = start;
    const fromOutside = x < 1 || y < 1 || x > w - 1 || y > h - 1;
    // A river leaving a lake inside the frame takes its water from the lake.
    if (!fromOutside && isLake(water[Math.floor(y) * w + Math.floor(x)])) continue;
    if (path.source) {
      if (!fromOutside && fed.has(path.source)) continue;
      fed.add(path.source);
    }
    inlet(grid, x, y, width, discharge(path, start.at));
  }
  // A spring may fill a hollow before the world grid resolves a first reach.
  for (const s of Object.values(sources)) if (!fed.has(s.id) && land.holds(...s.at)) {
    grid.changedBed = true;
    const [x, y] = land.toArea(...s.at);
    inlet(grid, x * w / land.nx, y * h / land.ny, 1, s.q);
  }
  return grid;
}
