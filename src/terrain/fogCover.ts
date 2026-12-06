import type { TerrainModel, TileChange } from './TerrainModel';
import type { RasterArray } from './TileGrid';

/*
 * Fog laid over a thing of the map at once, as the fog brush would lay it by hand: over a realm
 * by its outline, along a line, about a spot. The fog already there stays (the denser of the
 * two is kept), and the change is one that can be undone.
 */

type P = [number, number];

/** What the fog is laid over, in world cells: an area with a margin about it, a line or a spot with a reach. */
export type FogShape = { kind: 'area'; outline: P[]; pad: number } | { kind: 'line'; points: P[]; reach: number } | { kind: 'spot'; x: number; y: number; reach: number };

/** The fog's edge is this many fog cells wide, from full to none. */
const SOFT = 1.5;

export interface FogMask {
  /** The mask's corner and size, in cells of the fog's grid. */
  x0: number;
  y0: number;
  w: number;
  h: number;
  /** Fog 0 … 255 for each of its cells, row by row. */
  data: Uint8Array;
}

/** The fog the shapes ask for, on a grid of `scale` world cells a cell. Null when they hold nothing. */
export function fogMask(shapes: FogShape[], scale: number): FogMask | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const grow = (x: number, y: number, r: number) => {
    x0 = Math.min(x0, x - r);
    y0 = Math.min(y0, y - r);
    x1 = Math.max(x1, x + r);
    y1 = Math.max(y1, y + r);
  };
  // (the shapes in the fog grid's own cells)
  const own = shapes.map((s): FogShape => (s.kind === 'area' ? { kind: 'area', outline: s.outline.map(([x, y]) => [x / scale, y / scale] as P), pad: s.pad / scale } : s.kind === 'line' ? { kind: 'line', points: s.points.map(([x, y]) => [x / scale, y / scale] as P), reach: s.reach / scale } : { kind: 'spot', x: s.x / scale, y: s.y / scale, reach: s.reach / scale }));
  for (const s of own) {
    if (s.kind === 'area') for (const [x, y] of s.outline) grow(x, y, s.pad + SOFT);
    else if (s.kind === 'line') for (const [x, y] of s.points) grow(x, y, s.reach + SOFT);
    else grow(s.x, s.y, s.reach + SOFT);
  }
  if (!(x1 > x0) || !(y1 > y0)) return null;
  const mx = Math.floor(x0);
  const my = Math.floor(y0);
  const w = Math.ceil(x1) - mx + 1;
  const h = Math.ceil(y1) - my + 1;
  const data = new Uint8Array(w * h);
  /** Fog about a stretch of line a → b: whole as far as `r`, fading out over the soft edge past it. */
  const along = (ax: number, ay: number, bx: number, by: number, r: number) => {
    const far = r + SOFT;
    const i0 = Math.max(0, Math.floor(Math.min(ax, bx) - far) - mx);
    const i1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx) + far) - mx);
    const j0 = Math.max(0, Math.floor(Math.min(ay, by) - far) - my);
    const j1 = Math.min(h - 1, Math.ceil(Math.max(ay, by) + far) - my);
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const cx = mx + i + 0.5;
        const cy = my + j + 0.5;
        const t = len2 ? Math.max(0, Math.min(1, ((cx - ax) * dx + (cy - ay) * dy) / len2)) : 0;
        const d = Math.hypot(cx - ax - dx * t, cy - ay - dy * t);
        const v = Math.round(255 * Math.max(0, Math.min(1, (far - d) / SOFT)));
        if (v > data[j * w + i]) data[j * w + i] = v;
      }
  };
  for (const s of own) {
    if (s.kind === 'spot') along(s.x, s.y, s.x, s.y, s.reach);
    else if (s.kind === 'line') {
      if (s.points.length === 1) along(s.points[0][0], s.points[0][1], s.points[0][0], s.points[0][1], s.reach);
      for (let k = 0; k + 1 < s.points.length; k++) along(s.points[k][0], s.points[k][1], s.points[k + 1][0], s.points[k + 1][1], s.reach);
    } else {
      const o = s.outline;
      // the inside, row by row: between each pair of crossings of the row's middle
      const xs: number[] = [];
      for (let j = 0; j < h; j++) {
        const y = my + j + 0.5;
        xs.length = 0;
        for (let k = 0, q = o.length - 1; k < o.length; q = k++) {
          const [xa, ya] = o[q];
          const [xb, yb] = o[k];
          if (ya > y !== yb > y) xs.push(xa + ((y - ya) * (xb - xa)) / (yb - ya));
        }
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const i0 = Math.max(0, Math.ceil(xs[k] - 0.5) - mx);
          const i1 = Math.min(w - 1, Math.floor(xs[k + 1] - 0.5) - mx);
          for (let i = i0; i <= i1; i++) data[j * w + i] = 255;
        }
      }
      // and the margin about it, with the soft edge
      for (let k = 0, q = o.length - 1; k < o.length; q = k++) along(o[q][0], o[q][1], o[k][0], o[k][1], s.pad);
    }
  }
  return { x0: mx, y0: my, w, h, data };
}

/**
 * Lay fog over the shapes on the map's fog layer. Returns the change, for the history, or null
 * when the fog there was already as dense.
 */
export function layFog(model: TerrainModel, shapes: FogShape[]): TileChange | null {
  const g = model.grid('fog');
  const mask = fogMask(shapes, g.scale);
  if (!mask) return null;
  const TS = g.TS;
  const before = new Map<number, RasterArray | null>();
  const touched = new Set<number>();
  let wx0 = Infinity, wy0 = Infinity, wx1 = -Infinity, wy1 = -Infinity;
  for (let j = 0; j < mask.h; j++) {
    const y = mask.y0 + j;
    if (y < 0 || y >= g.H) continue;
    for (let i = 0; i < mask.w; i++) {
      const v = mask.data[j * mask.w + i];
      if (!v) continue;
      let x = mask.x0 + i;
      if (g.wrap) x = ((x % g.W) + g.W) % g.W;
      else if (x < 0 || x >= g.W) continue;
      if (g.get(x, y) >= v) continue;
      const tx = (x / TS) | 0;
      const ty = (y / TS) | 0;
      const k = g.key(tx, ty);
      if (!before.has(k)) before.set(k, (g.getTile(tx, ty)?.slice() as RasterArray | undefined) ?? null);
      g.ensureTile(tx, ty)[(y - ty * TS) * TS + (x - tx * TS)] = v;
      touched.add(k);
      wx0 = Math.min(wx0, x);
      wy0 = Math.min(wy0, y);
      wx1 = Math.max(wx1, x);
      wy1 = Math.max(wy1, y);
    }
  }
  if (!touched.size) return null;
  const after = new Map<number, RasterArray | null>();
  for (const k of touched) {
    const [tx, ty] = g.tileXY(k);
    after.set(k, g.getTile(tx, ty)!.slice() as RasterArray);
  }
  model.changed('fog', { x0: wx0 * g.scale, y0: wy0 * g.scale, x1: (wx1 + 1) * g.scale - 1, y1: (wy1 + 1) * g.scale - 1 });
  return { layer: 'fog', before, after };
}
