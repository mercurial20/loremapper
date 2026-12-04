/*
 * A picked land (or water) inside a detail area, as the area draws it. The map lights a picked
 * land's shore by a mask of the world's cells; a detail area draws its shore on a grid many times
 * as fine, with capes, islets and ponds of its own that no cell of the world tells apart, and by
 * the cells' mask scraps of their shores were lit with the land's. So for an area the mask is
 * made of what the area itself draws: the land (or water) that reaches the middle of one of the
 * picked one's cells, followed over a grid of points on the area, as a click follows the body it
 * falls on (see smallBody.ts): an islet that reaches the middle of none stays dark.
 */

/**
 * The mask of a picked land (or water) over a detail area: `size` × `size` points over the area's
 * frame, 255 on the picked body and a little round it (over what is not another body of its
 * kind: the drawn shore lies within), 0 elsewhere. `own`: for each point, 1 where the area draws
 * the picked one's kind there (land for a land), 0 where the other; `seeds`: the points of the
 * grid on which the middles of the picked one's cells lie. Null: it is nowhere in the area.
 */
export function areaPickedMask(size: number, own: Uint8Array, seeds: number[]): Uint8Array | null {
  const mask = new Uint8Array(size * size);
  const queue = new Int32Array(size * size);
  let tail = 0;
  for (const k of seeds)
    if (own[k] && !mask[k]) {
      mask[k] = 255;
      queue[tail++] = k;
    }
  if (!tail) return null;
  for (let head = 0; head < tail; head++) {
    const k = queue[head];
    const a = k % size;
    const b = (k / size) | 0;
    if (a > 0 && own[k - 1] && !mask[k - 1]) queue[tail++] = (mask[k - 1] = 255, k - 1);
    if (a < size - 1 && own[k + 1] && !mask[k + 1]) queue[tail++] = (mask[k + 1] = 255, k + 1);
    if (b > 0 && own[k - size] && !mask[k - size]) queue[tail++] = (mask[k - size] = 255, k - size);
    if (b < size - 1 && own[k + size] && !mask[k + size]) queue[tail++] = (mask[k + size] = 255, k + size);
  }
  // (two points out, over what is not its kind: a body of its kind beside it keeps its own shore dark)
  const wide = mask.slice();
  for (let i = 0; i < tail; i++) {
    const k = queue[i];
    const a = k % size;
    const b = (k / size) | 0;
    for (let db = -2; db <= 2; db++)
      for (let da = -2; da <= 2; da++) {
        const qa = a + da;
        const qb = b + db;
        if (qa < 0 || qb < 0 || qa >= size || qb >= size) continue;
        const q = qb * size + qa;
        if (!own[q]) wide[q] = 255;
      }
  }
  return wide;
}
