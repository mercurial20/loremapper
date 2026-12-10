import type { TileGrid } from '../terrain/TileGrid';

/**
 * Whether a tile needs river textures of its own: a river's field is in it, or in the strip of a
 * neighbour its textures hold about it (`apron` cells: see RasterTileLayer.fill). A neighbour
 * whose rivers lie farther off gives it none: the shader reads the field only a cell about each
 * pixel (shaders.ts, "rivers"), and an empty cell there draws nothing. Counting every tile next to
 * one with rivers had a 4096 map keep twice the river textures it drew (90 tiles of 42, some
 * 200 MB on the GPU).
 */
export function riverReaches(grid: TileGrid<Float32Array>, tx: number, ty: number, apron: number): boolean {
  if (grid.tileAt(grid.wrapTileX(tx), ty)) return true;
  const { TS, channels: C } = grid;
  for (let oy = -1; oy <= 1; oy++) {
    const ny = ty + oy;
    if (ny < 0 || ny >= grid.NY) continue;
    // (the neighbour's rows and columns facing this tile)
    const y0 = oy < 0 ? TS - apron : 0;
    const y1 = oy > 0 ? apron : TS;
    for (let ox = -1; ox <= 1; ox++) {
      if (!ox && !oy) continue;
      if (!grid.wrap && (tx + ox < 0 || tx + ox >= grid.NX)) continue;
      const t = grid.tileAt(grid.wrapTileX(tx + ox), ny);
      if (!t) continue;
      const x0 = ox < 0 ? TS - apron : 0;
      const x1 = ox > 0 ? apron : TS;
      for (let y = y0; y < y1; y++)
        for (let i = (y * TS + x0) * C, end = (y * TS + x1) * C; i < end; i++) if (t[i] !== 0) return true;
    }
  }
  return false;
}
