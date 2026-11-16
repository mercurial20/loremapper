import type { Vec2 } from '../model/types';
import type { TerrainModel } from './TerrainModel';
import { lakeDepthAt } from './lakes';

/**
 * Channels between the visible pools of one raster lake. Smoothing can dry a shallow,
 * one-cell saddle even though water crossed it to fill the hollow beyond. Join those
 * pools along the flooded cells, unless a river already supplies that connection.
 */
export function lakeChannels(model: TerrainModel, cells: number[], courses: Vec2[][]): Vec2[][] {
  const { W, H, geo } = model;
  const inside = new Set(cells);
  const centre = (k: number): Vec2 => [k % W + 0.5, Math.floor(k / W) + 0.5];
  const depth = new Map(cells.map((k) => [k, lakeDepthAt(model, ...centre(k)).depth]));
  const neighbours = (k: number) => {
    const x = k % W, y = Math.floor(k / W), out: number[] = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if ((!dx && !dy) || y + dy < 0 || y + dy >= H) continue;
      const nx = geo.wrapX(x + dx);
      if (nx < 0 || nx >= W) continue;
      const n = (y + dy) * W + nx;
      if (inside.has(n)) out.push(n);
    }
    return out;
  };
  const wetEdge = (a: number, b: number) => {
    const [x, y] = centre(a), [bx, by] = centre(b), dx = geo.deltaX(x, bx);
    for (const t of [0.25, 0.5, 0.75]) if (lakeDepthAt(model, geo.wrapX(x + t * dx), y + t * (by - y)).depth <= 0) return false;
    return true;
  };
  const pool = new Map<number, number>(), pools: number[][] = [];
  for (const k of cells) {
    if (pool.has(k) || depth.get(k)! <= 0) continue;
    const id = pools.length, todo = [k];
    pool.set(k, id);
    for (let i = 0; i < todo.length; i++) for (const n of neighbours(todo[i])) {
      if (pool.has(n) || depth.get(n)! <= 0 || !wetEdge(todo[i], n)) continue;
      pool.set(n, id); todo.push(n);
    }
    pools.push(todo);
  }
  if (pools.length < 2) return [];

  const parent = pools.map((_, i) => i);
  const root = (id: number): number => {
    while (id !== parent[id]) { parent[id] = parent[parent[id]]; id = parent[id]; }
    return id;
  };
  // A lake outlet may already cross several pools. Do not draw a second course beside it.
  for (const course of courses) {
    let last: number | undefined;
    for (const [x, y] of course) {
      const k = Math.floor(y) * W + geo.wrapX(Math.floor(x));
      const id = pool.get(k);
      if (id === undefined || lakeDepthAt(model, geo.wrapX(x), y).depth <= 0) continue;
      if (last !== undefined) parent[root(id)] = root(last);
      last = id;
    }
  }
  // Grow from one connected pool group through the flooded cells. Each newly reached
  // group supplies its whole shore, producing a tree rather than redundant loops.
  const groups = new Map<number, number[]>();
  pools.forEach((ks, id) => { const r = root(id); groups.set(r, (groups.get(r) ?? []).concat(ks)); });
  if (groups.size < 2) return [];
  const first = root(0), reached = new Set([first]);
  const todo = [...groups.get(first)!], prev = new Map(todo.map((k) => [k, -1]));
  const links: Vec2[][] = [];
  const deeper = (k: number) => neighbours(k).filter((n) => pool.get(n) === pool.get(k) && wetEdge(k, n)).reduce((best, n) => depth.get(n)! > depth.get(best)! ? n : best, k);
  for (let i = 0; i < todo.length && reached.size < groups.size; i++) for (const n of neighbours(todo[i])) {
    if (prev.has(n)) continue;
    prev.set(n, todo[i]);
    const id = pool.get(n), r = id === undefined ? undefined : root(id);
    if (r === undefined || reached.has(r)) { todo.push(n); continue; }
    const path = [n];
    for (let k = todo[i]; k >= 0; k = prev.get(k)!) { path.push(k); if (pool.has(k)) break; }
    path.reverse();
    const a = deeper(path[0]), b = deeper(n);
    if (a !== path[0]) path.unshift(a);
    if (b !== n) path.push(b);
    // Keep a wrapping lake's channel in one continuous copy of the world.
    const line = [centre(path[0])];
    for (const k of path.slice(1)) { const [x, y] = centre(k), px = line.at(-1)![0]; line.push([px + geo.deltaX(px, x), y]); }
    links.push(line);
    reached.add(r);
    for (const k of groups.get(r)!) { if (!prev.has(k) || k === n) todo.push(k); prev.set(k, -1); }
  }
  return links;
}
