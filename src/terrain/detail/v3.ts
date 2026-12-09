/**
 * The detail kernel, version 3: the relief of a place made as the land about it is shown close
 * up, the map's smooth ground and the shore's fretting over it (see terrain/pyramid/shore.ts).
 *
 * Version 2 enlarged the map's smooth ground alone. Close up the map shows its shores fretted, with
 * small capes and bays, and since the fine land became data (the pyramid) that fretting is where
 * the land is; a place laid on the smooth ground had a straight shore inside its frame and the
 * fretted one beyond it, and they did not meet at its edge (seen by the owner on a place by the
 * sea). This version lays a place's ground as the pyramid's level of the place's own cell: the
 * place is the land the map showed there, and its shore carries on into the world's.
 *
 * The rivers' beds are cut as in version 1. As there, a function of the place on the map, with
 * +, −, × and ÷ alone where the result is decided (and square roots, which every browser takes
 * alike); never change what this file computes.
 */
import { fineGrid, LEVEL_MAX } from '../pyramid/shore';
import type { AreaFrame } from './v1';

export const KERNEL_V3 = 3;

/** What the shore's fretting is laid by: the map's width (cells, its lattices go once round it), the sea's level (m), the map's pattern seed (the shader's `uSeed`) and how broad its cells are (m, north to south). */
export interface Fretting {
  W: number;
  sea: number;
  seed: number;
  cellM: number;
}

/** The pyramid's level whose cells are as fine as an area's, or the finest there is: 2^level cells of it to a cell of the map. */
export function levelOfFrame(frame: AreaFrame): number {
  let level = 0;
  while (level < LEVEL_MAX && 2 ** level < Math.max(frame.sx, frame.sy)) level++;
  return level;
}

/**
 * The world's heights as the map shows them close up, onto an area's grid (see `enlarge` in v1.ts
 * for the grid and its windows): a cell of the area stands at the height the pyramid's level of
 * its cell gives its middle.
 */
export function enlargeFretted(world: (ix: number, iy: number) => number, frame: AreaFrame, W: number, H: number, i0: number, j0: number, fret: Fretting): Float32Array {
  const xs = new Float64Array(W);
  const ys = new Float64Array(H);
  for (let i = 0; i < W; i++) xs[i] = frame.x + (i0 + i + 0.5) / frame.sx;
  for (let j = 0; j < H; j++) ys[j] = frame.y + (j0 + j + 0.5) / frame.sy;
  return fineGrid({ at: world, W: fret.W, sea: fret.sea, seed: fret.seed, cellM: fret.cellM }, levelOfFrame(frame), xs, ys);
}
