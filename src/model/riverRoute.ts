import { simplifyPath } from '../core/math';
import { CostHeap } from '../core/heap';
import type { RouteLand } from './borderRoute';
import type { Vec2 } from './types';

/*
 * The way a river drawn from point to point takes between the points: down the land, as water
 * would. Drawn by clicks, a river ran straight from one to the next, over a hill as readily as down
 * a valley, and its valley was then cut through the hill (seen by the users: «самому рисовать
 * реки... муторно, и они часто портят рельеф»). Between two points the river now keeps to the low
 * ground and pays dearly for every metre it climbs: it finds the valley between them, as a river
 * does, and where the land gives it no way down it climbs the least it can. It keeps near the line
 * between the points, so the river still goes where it was drawn.
 */

/** How much climbing the whole of the relief about the stretch costs, beside a step of a cell, which costs 1: so much that a river climbs only where the land gives it no way round. */
const CLIMB = 1000;
/** How much low ground is preferred: a cell at the top of the stretch's relief costs this much more than one at its bottom. */
const LOW = 1.2;

/**
 * The way from `a` down to `b`: the cheapest over a grid laid on the land about the two points, a
 * step costing its length, more on higher ground and far more for each metre it climbs; off the
 * straight line it costs more. Both ends as given; the grid's steps smoothed away.
 */
export function routeRiver(land: RouteLand, a: Vec2, b: Vec2): Vec2[] {
  const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (dist < 4) return [a, b];
  const reach = Math.max(6, 0.5 * dist);
  const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) - reach));
  const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - reach));
  const x1 = Math.min(land.w - 1, Math.ceil(Math.max(a[0], b[0]) + reach));
  const y1 = Math.min(land.h - 1, Math.ceil(Math.max(a[1], b[1]) + reach));
  // a grid of at most some 60 thousand points, whatever the distance
  const step = Math.max(1, Math.ceil(Math.sqrt(((x1 - x0 + 1) * (y1 - y0 + 1)) / 60000)));
  const gw = Math.floor((x1 - x0) / step) + 1;
  const gh = Math.floor((y1 - y0) / step) + 1;
  const n = gw * gh;
  const hgt = new Float32Array(n);
  let top = -Infinity;
  let low = Infinity;
  for (let j = 0; j < gh; j++)
    for (let i = 0; i < gw; i++) {
      const v = Math.max(land.seaLevel, land.heightAt(x0 + i * step + 0.5, y0 + j * step + 0.5));
      hgt[j * gw + i] = v;
      if (v > top) top = v;
      if (v < low) low = v;
    }
  const span = Math.max(1, top - low);
  const ux = (b[0] - a[0]) / dist;
  const uy = (b[1] - a[1]) / dist;
  const cost = new Float32Array(n);
  for (let j = 0; j < gh; j++)
    for (let i = 0; i < gw; i++) {
      const k = j * gw + i;
      const wx = x0 + i * step - a[0];
      const wy = y0 + j * step - a[1];
      const off = Math.abs(wx * uy - wy * ux) / reach;
      cost[k] = (1 + (LOW * (hgt[k] - low)) / span) * (1 + 2 * off * off);
    }
  const node = (p: Vec2) => Math.min(gh - 1, Math.max(0, Math.round((p[1] - y0) / step))) * gw + Math.min(gw - 1, Math.max(0, Math.round((p[0] - x0) / step)));
  const from = node(a);
  const to = node(b);
  const best = new Float32Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const done = new Uint8Array(n);
  const heap = new CostHeap();
  best[from] = 0;
  heap.push(0, from);
  while (heap.size) {
    const k = heap.pop();
    if (done[k]) continue;
    done[k] = 1;
    if (k === to) break;
    const i = k % gw;
    const j = (k - i) / gw;
    for (let oy = -1; oy <= 1; oy++)
      for (let ox = -1; ox <= 1; ox++) {
        if (!ox && !oy) continue;
        const ni = i + ox;
        const nj = j + oy;
        if (ni < 0 || nj < 0 || ni >= gw || nj >= gh) continue;
        const m = nj * gw + ni;
        if (done[m]) continue;
        const climb = Math.max(0, hgt[m] - hgt[k]);
        const d = best[k] + ((cost[k] + cost[m]) / 2) * (ox && oy ? Math.SQRT2 : 1) + (CLIMB * climb) / span;
        if (d < best[m]) {
          best[m] = d;
          prev[m] = k;
          heap.push(d, m);
        }
      }
  }
  if (prev[to] < 0 && to !== from) return [a, b];
  const way: Vec2[] = [];
  for (let k = to; k >= 0; k = prev[k]) way.push([x0 + (k % gw) * step + 0.5, y0 + Math.floor(k / gw) * step + 0.5]);
  way.reverse();
  const mid = simplifyPath(way, step * 0.7).slice(1, -1);
  return [a, ...mid, b];
}

/**
 * A river through `points`, each stretch between two of them routed down the land. Drawn from the
 * mouth upstream (its first point lower than its last), it is routed the way it will flow and
 * given back as drawn: turning it is for the river's snapping to do.
 */
export function routeRiverThrough(land: RouteLand, points: Vec2[], resolution = 1): Vec2[] {
  if (points.length < 2) return points;
  const h = (p: Vec2) => land.heightAt(p[0], p[1]);
  const up = h(points[0]) < h(points[points.length - 1]);
  const pts = up ? points.slice().reverse() : points;
  const out: Vec2[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const distance = Math.hypot(b[0] - a[0], b[1] - a[1]);
    // Sample a short reach in local units. Whole-cell routing would miss
    // a ridge in the middle of a single world cell on a planet.
    const scale = Math.max(1, Math.min(resolution, 40 / distance));
    if (scale === 1 || !distance) {
      out.push(...routeRiver(land, a, b).slice(1));
      continue;
    }
    const fine = { w: land.w * scale, h: land.h * scale, seaLevel: land.seaLevel, heightAt: (x: number, y: number) => land.heightAt(x / scale, y / scale) };
    const route = routeRiver(fine, [a[0] * scale, a[1] * scale], [b[0] * scale, b[1] * scale]);
    for (const [x, y] of route.slice(1, -1)) out.push([x / scale, y / scale]);
    out.push(b);
  }
  return up ? out.reverse() : out;
}
