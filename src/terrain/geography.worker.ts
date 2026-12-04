import { drawnAt, drawnRows } from './drawnHeight';
import { analyzeGeography, NO_LAKE, type DrawnLand, type Surface } from './geography';

export interface GeographyRequest {
  /** the height raster as tiles (copied, so the editor can keep painting) */
  tiles: { tx: number; ty: number; data: Float32Array }[];
  tileSize: number;
  defaultHeight: number;
  W: number;
  H: number;
  surface: Surface;
  seaLevel: number;
  /** the lake layer's tiles (lake levels), when there are any */
  lakeTiles: { tx: number; ty: number; data: Float32Array }[];
}

/** Whole metres; anything above sea level stays at least one metre above it. */
function toInt16(req: GeographyRequest): { height: Int16Array; sea: number } {
  const { W, H, tileSize: TS, seaLevel } = req;
  const sea = Math.floor(seaLevel);
  const q = (v: number) => {
    let r = Math.round(v);
    if (v > seaLevel && r <= sea) r = sea + 1;
    else if (v <= seaLevel && r > sea) r = sea;
    return r < -32768 ? -32768 : r > 32767 ? 32767 : r;
  };
  const height = new Int16Array(W * H).fill(q(req.defaultHeight));
  for (const { tx, ty, data } of req.tiles)
    for (let j = 0; j < TS; j++) {
      const y = ty * TS + j;
      if (y >= H) break;
      for (let i = 0; i < TS; i++) {
        const x = tx * TS + i;
        if (x >= W) break;
        height[y * W + x] = q(data[j * TS + i]);
      }
    }
  return { height, sea };
}

/** The mark of dry land in the lakes' layer (DRY_LAND in TerrainModel.ts: the worker does not load the model). */
const DRY_MARK = 28000;

/** Maps of more cells than this keep to the cells' own heights for their shores: every cell's height as it is, unrounded, is twice the memory of the whole metres counted on. */
const DRAWN_CELLS = 40_000_000;

/**
 * The land as the map draws it (see drawnHeight.ts): the shore on the screen is the drawn
 * ground's, not the cells' own. Which cells the map shows as land, and the drawn height anywhere.
 */
function drawnLand(req: GeographyRequest): DrawnLand | null {
  const { W, H, tileSize: TS, seaLevel } = req;
  if (W * H > DRAWN_CELLS) return null;
  const wrap = req.surface.kind === 'planet';
  const ground = new Float32Array(W * H).fill(req.defaultHeight);
  for (const { tx, ty, data } of req.tiles)
    for (let j = 0; j < TS; j++) {
      const y = ty * TS + j;
      if (y >= H) break;
      const n = Math.min(TS, W - tx * TS);
      if (n > 0) ground.set(data.subarray(j * TS, j * TS + n), y * W + tx * TS);
    }
  const land = new Uint8Array(W * H);
  drawnRows(W, H, wrap, (y, into) => into.set(ground.subarray(y * W, y * W + W)), (y, row) => {
    for (let x = 0; x < W; x++) if (row[x] > seaLevel) land[y * W + x] = 1;
  });
  // (dry lowland is land where the map draws it so, whatever the ground smoothed about it comes to:
  // beside a deep lake's bed the smoothed ground of a dry cell lies under the sea's level)
  for (const { tx, ty, data } of req.lakeTiles)
    for (let j = 0; j < TS; j++) {
      const y = ty * TS + j;
      if (y >= H) break;
      for (let i = 0; i < TS; i++) if (data[j * TS + i] === DRY_MARK && tx * TS + i < W) land[y * W + tx * TS + i] = 1;
    }
  const at = (i: number, j: number) => ground[(j < 0 ? 0 : j >= H ? H - 1 : j) * W + (wrap ? ((i % W) + W) % W : i < 0 ? 0 : i >= W ? W - 1 : i)];
  return { land, height: (x, y) => drawnAt(at, x, y) };
}

/**
 * Per cell, the level of the lake standing above the ground there (whole metres), or NO_LAKE.
 * Read before the heights are rounded, so water just above the ground still counts.
 */
function lakeLevels(req: GeographyRequest): Int16Array | null {
  const { W, H, tileSize: TS } = req;
  if (!req.lakeTiles.length) return null;
  const heights = new Map(req.tiles.map((t) => [t.ty * 1e6 + t.tx, t.data]));
  const out = new Int16Array(W * H).fill(NO_LAKE);
  let any = false;
  for (const { tx, ty, data } of req.lakeTiles) {
    const hd = heights.get(ty * 1e6 + tx);
    for (let j = 0; j < TS; j++) {
      const y = ty * TS + j;
      if (y >= H) break;
      for (let i = 0; i < TS; i++) {
        const x = tx * TS + i;
        if (x >= W) break;
        const v = data[j * TS + i];
        // lake levels; early versions also marked dry shores, far above any level
        if (!(v > -20000 && v < 25000)) continue;
        const g = hd ? hd[j * TS + i] : req.defaultHeight;
        // (a lake's bed may lie under the sea's level, in a pit or a dry lowland: it is the lake's water all the same)
        if (g >= v) continue;
        out[y * W + x] = Math.max(-32767, Math.min(32767, Math.round(v)));
        any = true;
      }
    }
  }
  return any ? out : null;
}

/**
 * Dry lowland is land (ground marked dry in the lakes' layer, under the sea's level: see DRY_LAND
 * in the model): its cells are told to the measuring as standing just over the sea's level, so
 * they are a land's, with its shore where the lowland ends. (Their own heights, under the sea's
 * level, are not told: a land's mean height is a little high for them.)
 */
function liftDryLand(req: GeographyRequest) {
  const TS = req.tileSize;
  const heights = new Map(req.tiles.map((t) => [t.ty * 1e6 + t.tx, t.data]));
  for (const { tx, ty, data } of req.lakeTiles) {
    const hd = heights.get(ty * 1e6 + tx);
    if (!hd) continue;
    for (let i = 0; i < TS * TS; i++) if (data[i] === DRY_MARK && hd[i] <= req.seaLevel) hd[i] = req.seaLevel + 1;
  }
}

self.onmessage = (e: MessageEvent<GeographyRequest>) => {
  const req = e.data;
  liftDryLand(req);
  const lake = lakeLevels(req);
  const drawn = drawnLand(req);
  const { height, sea } = toInt16(req);
  req.tiles.length = 0;
  req.lakeTiles.length = 0;
  // (the drawn ground against the sea's own level, not the whole metre the heights are rounded to)
  const g = analyzeGeography(height, req.W, req.H, req.surface, drawn ? req.seaLevel : sea, lake, drawn);
  const transfer: Transferable[] = [g.labels.buffer as ArrayBuffer, ...g.outlines.map((o) => o.pts.buffer as ArrayBuffer)];
  (self as unknown as Worker).postMessage(g, transfer);
};
