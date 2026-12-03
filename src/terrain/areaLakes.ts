import { NO_WATER } from './TerrainModel';

/*
 * Lakes on a detail area's fine grid. A lake of the world is told cell by cell of the world, and
 * the world's map draws its shore where its smoothed ground meets the lake's level. An area has
 * ground of its own, many cells to one of the world's: laid over it cell for cell, the world's
 * lake would have a shore of steps, a cell of the world each, with the area's ground standing out
 * of the water here and lying dry under its level there. So in an area a lake's water stands
 * where the area's own ground lies under the lake's level, and is joined to the lake.
 */

/**
 * The world's lakes over an area: `put` is called for every cell of the area's grid (`W` × `H`)
 * that holds a lake's water, with the lake's level. A cell holds water if the area's `ground`
 * there lies under the level of a lake of the world at that place or close beside it, and water
 * reaches it from a cell under the lake itself. (Close beside it: where the lake's cells, blended
 * between their middles as the world's map blends them, still count for a quarter. The shore the
 * world draws lies no farther out; and a lake that stands above the land beside it, as a painted
 * one may, ends there in a rounded line and does not run off downhill.) `frame`: the area's corner in the world's cells, and the
 * area's cells to one of the world's; `worldLake`: the level of the lake at a cell of the world,
 * or NO_WATER. Returns how many cells hold water.
 */
/** How much of a lake's cells, blended between their middles, a place beside the lake must still have for the lake's water to stand there. */
const BESIDE = 0.25;

export function lakesOverArea(
  frame: { x: number; y: number; sx: number; sy: number },
  W: number,
  H: number,
  ground: (i: number, j: number) => number,
  worldLake: (cx: number, cy: number) => number,
  put: (i: number, j: number, level: number) => void,
): number {
  // the world's cells under the area, and one more on every side
  const cx0 = Math.floor(frame.x) - 1;
  const cy0 = Math.floor(frame.y) - 1;
  const ww = Math.floor(frame.x + W / frame.sx) + 1 - cx0 + 1;
  const wh = Math.floor(frame.y + H / frame.sy) + 1 - cy0 + 1;
  const own = new Float32Array(ww * wh);
  let any = false;
  for (let y = 0; y < wh; y++)
    for (let x = 0; x < ww; x++) {
      const v = worldLake(cx0 + x, cy0 + y);
      own[y * ww + x] = v;
      if (v !== NO_WATER) any = true;
    }
  if (!any) return 0;
  // (the highest level of a lake at a cell of the world or beside it)
  const near = new Float32Array(ww * wh).fill(NO_WATER);
  for (let y = 0; y < wh; y++)
    for (let x = 0; x < ww; x++) {
      let best = NO_WATER;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < ww && yy < wh && own[yy * ww + xx] > best) best = own[yy * ww + xx];
        }
      near[y * ww + x] = best;
    }
  // the cell of the world each column and row of the area lies in
  const col = new Int32Array(W);
  const row = new Int32Array(H);
  for (let i = 0; i < W; i++) col[i] = Math.min(ww - 1, Math.max(0, Math.floor(frame.x + (i + 0.5) / frame.sx) - cx0));
  for (let j = 0; j < H; j++) row[j] = Math.min(wh - 1, Math.max(0, Math.floor(frame.y + (j + 0.5) / frame.sy) - cy0));
  // how much of a lake there is at a cell of the area: the lake's cells (1, others 0) blended between their middles
  const wet = (x: number, y: number) => (x >= 0 && y >= 0 && x < ww && y < wh && own[y * ww + x] !== NO_WATER ? 1 : 0);
  const beside = (i: number, j: number) => {
    const fx = frame.x + (i + 0.5) / frame.sx - 0.5 - cx0;
    const fy = frame.y + (j + 0.5) / frame.sy - 0.5 - cy0;
    const x = Math.floor(fx);
    const y = Math.floor(fy);
    const u = fx - x;
    const v = fy - y;
    return (wet(x, y) * (1 - u) + wet(x + 1, y) * u) * (1 - v) + (wet(x, y + 1) * (1 - u) + wet(x + 1, y + 1) * u) * v;
  };
  // of each cell of the area: 1 its ground lies under a lake's level, 2 water has reached it
  const state = new Uint8Array(W * H);
  const stack: number[] = [];
  for (let j = 0; j < H; j++) {
    const r = row[j] * ww;
    for (let i = 0; i < W; i++) {
      const level = near[r + col[i]];
      if (level === NO_WATER) continue;
      const lake = own[r + col[i]];
      if (ground(i, j) >= (lake !== NO_WATER ? lake : level)) continue;
      if (lake === NO_WATER && beside(i, j) < BESIDE) continue;
      const k = j * W + i;
      if (lake !== NO_WATER) {
        state[k] = 2;
        stack.push(k);
      } else state[k] = 1;
    }
  }
  while (stack.length) {
    const k = stack.pop()!;
    const i = k % W;
    if (i > 0 && state[k - 1] === 1) stack.push(k - 1), (state[k - 1] = 2);
    if (i < W - 1 && state[k + 1] === 1) stack.push(k + 1), (state[k + 1] = 2);
    if (k >= W && state[k - W] === 1) stack.push(k - W), (state[k - W] = 2);
    if (k < W * (H - 1) && state[k + W] === 1) stack.push(k + W), (state[k + W] = 2);
  }
  let n = 0;
  for (let j = 0; j < H; j++) {
    const r = row[j] * ww;
    for (let i = 0; i < W; i++) {
      if (state[j * W + i] !== 2) continue;
      const lake = own[r + col[i]];
      put(i, j, lake !== NO_WATER ? lake : near[r + col[i]]);
      n++;
    }
  }
  return n;
}
