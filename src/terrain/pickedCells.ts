import type { Geography } from './geography';

/**
 * The cells that are a picked land's (or water's) own, for the map to light its shore by: its
 * cells, and the cells of the other kind beside them, as far as `reach` cells off, that lie nearer
 * to it than to any other land (or water). `ids`: the lands (or waters) of the cells that make it
 * up: one, or several the map draws as one (joined by a neck that passes no cell's middle). The map draws a shore between the middles of a land
 * cell and a water cell, and a cape of the drawn land may reach a cell and more past the land's
 * own cells; so the land is given the water about it too, but none of what is nearer a neighbour:
 * an islet a cell away keeps its own shore dark. 255 in its cells, 0 elsewhere.
 */
export function pickedCells(g: Geography, land: boolean, ids: number[], wrap: boolean, reach = 2): Uint8Array {
  const { W, H, labels } = g;
  const mine = new Set(ids.map((id) => (land ? id : -(id + 1))));
  const own = new Uint8Array(W * H);
  /** The same kind as the picked one (a land for a land), but another. */
  const rival = (v: number) => !mine.has(v) && v >= 0 === land;
  const cell = (i: number, j: number) => {
    if (j < 0 || j >= H) return -1;
    if (i < 0 || i >= W) {
      if (!wrap) return -1;
      i = ((i % W) + W) % W;
    }
    return j * W + i;
  };
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const k = j * W + i;
      if (!mine.has(labels[k])) continue;
      own[k] = 255;
      // (only from its edge: a cell with a neighbour that is not its own)
      const l = cell(i - 1, j);
      const r = cell(i + 1, j);
      const u = cell(i, j - 1);
      const d = cell(i, j + 1);
      if ((l < 0 || mine.has(labels[l])) && (r < 0 || mine.has(labels[r])) && (u < 0 || mine.has(labels[u])) && (d < 0 || mine.has(labels[d]))) continue;
      for (let dj = -reach; dj <= reach; dj++)
        for (let di = -reach; di <= reach; di++) {
          const n = cell(i + di, j + dj);
          // (a cell of the other kind, not yet settled: 1 marks one that is a neighbour's)
          if (n < 0 || own[n] || mine.has(labels[n]) || rival(labels[n])) continue;
          let near = Infinity;
          let theirs = Infinity;
          for (let bj = -reach; bj <= reach; bj++)
            for (let bi = -reach; bi <= reach; bi++) {
              const q = cell(i + di + bi, j + dj + bj);
              if (q < 0) continue;
              const far = bi * bi + bj * bj;
              if (mine.has(labels[q])) near = Math.min(near, far);
              else if (rival(labels[q])) theirs = Math.min(theirs, far);
            }
          own[n] = near <= theirs ? 255 : 1;
        }
    }
  for (let k = 0; k < own.length; k++) if (own[k] === 1) own[k] = 0;
  return own;
}
