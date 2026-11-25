import type { Climate } from '../../../../gen/climate';
import { dyKm, type Grid } from '../../../../gen/grid';
import { accumulate, drain, lakeEnds, openHollows, steepest, traceRivers, type Drainage, type Lakes } from '../../../../gen/hydrology';
import type { GenRiver } from '../../../contract';
import { LAID_GAP_KM, LAID_GAP_M, LAID_GORGE_KM, LAID_GORGE_M, LAID_GORGE_SIDE, LAID_LAKE_DEEP, LAID_LAKE_KM2, LAID_LAKE_RAIN } from '../constants';
import type { Relief } from './firstRelief';
import type { Shaped } from './landAndSea';
import type { Making } from './making';

/** Where the water runs on the working grid: each cell's way down, where water ends, what each cell's river carries, and the most of it on land. */
export interface Water {
  drained: Drainage;
  ends: Uint8Array | null;
  flow: Float32Array;
  maxFlow: number;
}

/**
 * The water's way down over a grid. A lake keeps its level: the way is found over it as over any
 * hollow, filled to its rim; a lake without an outflow is where its water ends (`ends`).
 */
export const drainOver = (g: Grid, hh: Float32Array, lk: Lakes | null, shut?: Uint8Array | null, sinks?: Uint8Array | null) => {
  const kept = lk ? hh.slice() : null;
  const d = steepest(g, hh, drain(g, hh, 'winding', undefined, shut, sinks));
  if (lk && kept) for (let k = 0; k < kept.length; k++) if (lk.id[k] >= 0) hh[k] = kept[k];
  return { d, ends: lk ? lakeEnds(d, lk) : null };
};

/**
 * The water on land laid from the Earth. Real land has hollows no water runs out of: the
 * data's own small pits; valleys shut where two pieces meet; and whole basins without an
 * outlet (a fifth of the Earth's land drains to no sea). The water opens what it can, as rivers
 * do (see `openHollows`), and fills the small ones level. A hollow it cannot open, deep and
 * broad enough for a lake (LAID_LAKE_KM2, LAID_LAKE_DEEP), is a lake in a wet land (`lakesToo`:
 * on the map's own cells); in a dry one it is left as the Earth has it, and its streams end on
 * its floor. Changes `hh`; the lakes with the new ones, and the cells where water ends.
 */
export function settleWater(m: Making, shaped: Shaped, clim: Climate, g: Grid, hh: Float32Array, lk: Lakes | null, levels: Float32Array, shut: Uint8Array | null, lakesToo: boolean): { lakes: Lakes | null; levels: Float32Array; sinks: Uint8Array | null } {
  const { mid } = m;
  const gw = g.w;
  const gh = g.h;
  const cells = gw * gh;
  const km = dyKm(g);
  const was = openHollows(g, hh, { most: LAID_GAP_M, far: Math.max(2, Math.round(LAID_GAP_KM / km)), deep: LAID_GORGE_M, near: Math.max(2, Math.round(LAID_GORGE_KM / km)), side: LAID_GORGE_SIDE, shut, keep: lk?.id });
  const seen = new Uint8Array(cells);
  const stack = new Int32Array(cells);
  const found: { cells: Int32Array; level: number }[] = [];
  let sinks: Uint8Array | null = null;
  const filled = (k: number) => hh[k] > 0 && hh[k] - was[k] >= 1 && !(lk && lk.id[k] >= 0);
  for (let k0 = 0; k0 < cells; k0++) {
    if (seen[k0] || !filled(k0)) continue;
    let top = 0;
    let count = 0;
    let deep = 0;
    let level = Infinity;
    let bottom = k0;
    stack[top++] = k0;
    seen[k0] = 1;
    while (top > count) {
      const c = stack[count++];
      deep += hh[c] - was[c];
      if (hh[c] < level) level = hh[c];
      if (was[c] < was[bottom]) bottom = c;
      const ci = c % gw;
      const cj = (c / gw) | 0;
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          const i = ci + di;
          const j = cj + dj;
          if (i < 0 || j < 0 || i >= gw || j >= gh) continue;
          const q = j * gw + i;
          if (seen[q] || !filled(q)) continue;
          seen[q] = 1;
          stack[top++] = q;
        }
    }
    if (count * km * km < LAID_LAKE_KM2 || deep / count < LAID_LAKE_DEEP) continue;
    // (how wet the land is there, as the working grid has it)
    const mk = Math.min(mid.h - 1, Math.max(0, Math.floor((g.y0 + (((bottom / gw) | 0) + 0.5) * g.step - mid.y0) / mid.step))) * mid.w + Math.min(mid.w - 1, Math.max(0, Math.floor((g.x0 + ((bottom % gw) + 0.5) * g.step - mid.x0) / mid.step)));
    if (clim.rain[mk] >= LAID_LAKE_RAIN) {
      if (lakesToo) found.push({ cells: stack.slice(0, count), level });
      continue;
    }
    for (let q = 0; q < count; q++) hh[stack[q]] = was[stack[q]];
    (sinks ??= new Uint8Array(cells))[bottom] = 1;
  }
  if (!found.length) return { lakes: lk, levels, sinks };
  const before = levels.length;
  const all = new Float32Array(before + found.length);
  all.set(levels);
  const closed = new Uint8Array(before + found.length);
  const drop = new Float32Array(before + found.length);
  if (lk) {
    closed.set(lk.closed);
    drop.set(lk.drop);
  }
  const id = lk ? lk.id : new Int32Array(cells).fill(-1);
  found.forEach((lake, n) => {
    all[before + n] = lake.level;
    shaped.lakeKind.push('basin');
    shaped.lakeDeep.push(undefined);
    for (const c of lake.cells) {
      // (the water stands level: ground a little above it at the hollow's edge is its shore)
      if (was[c] >= lake.level) hh[c] = was[c];
      else {
        id[c] = before + n;
        hh[c] = lake.level;
      }
    }
  });
  return { lakes: { id, closed, drop }, levels: all, sinks };
}

/** The rivers of a grid, the greatest first: no more than were asked for, none draining less than a river of the working grid may. */
export function riversOn(m: Making, g: Grid, d: Drainage, A: Float32Array, hh: Float32Array, maxA: number, lk: Lakes | null): GenRiver[] {
  const { p, mid } = m;
  const midCellKm = dyKm(mid);
  const minRiverArea = 24 * midCellKm * midCellKm;
  return traceRivers(g, d, A, hh, p.rivers, Math.max(minRiverArea, maxA * 0.004), undefined, lk?.id).map((r) => {
    // as wide as it truly is (about 4.5·√Q metres; Q from its basin, 300 mm a year of runoff), but
    // drawn as a map draws rivers on cells of km: a fine line, a little wider the more it carries
    // (true widths, under a km, would vanish; a width scaled to the cell made 15 km wedges)
    const widthKm = 0.0045 * Math.sqrt(0.01 * r.area);
    return { points: r.points, widthKm, widthCells: 0.5 + 1.6 * Math.sqrt(r.area / maxA) };
  });
}

/**
 * Drainage on the working grid: closed basins fill into flat alluvial plains; upstream area feeds
 * rivers, swamps and farmland (`real`: the land is laid from the Earth, and its hollows are
 * settled first: see `settleWater`).
 */
export function waterOn(m: Making, shaped: Shaped, relief: Relief, real: boolean): Water {
  const { progress, mid, N } = m;
  const { h, clim, edge, lakes, lakeLevel } = relief;
  progress('Tracing rivers', 0);
  const sinksM = real ? settleWater(m, shaped, clim, mid, h, lakes, lakeLevel, null, false).sinks : null;
  const { d: drained, ends } = drainOver(mid, h, lakes, edge?.shut, sinksM);
  const flow = accumulate(mid, drained, clim.rain, undefined, edge?.inflows[1], ends);
  let maxFlow = 1;
  for (let k = 0; k < N; k++) if (h[k] > 0 && flow[k] > maxFlow) maxFlow = flow[k];
  return { drained, ends, flow, maxFlow };
}
