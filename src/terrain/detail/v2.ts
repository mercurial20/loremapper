/**
 * The detail kernel, version 2: the relief of a detail area made from the world's as the map
 * draws it.
 *
 * Version 1 laid the area's ground through the world's cells' own heights (Catmull-Rom). The map
 * does not draw those: it draws a smoother surface laid by them, a cubic B-spline (see
 * drawnHeight.ts), on which a bay is shallower and a channel one cell wide is often not there at
 * all. So an area and the land about it told two shores: water stood in the area where the map
 * had shown dry land, and ended in a straight line at the area's edge. This version enlarges the
 * surface the map draws: an area's ground is the ground seen from afar, and its shores carry on
 * into the world's.
 *
 * The rivers' beds are cut as in version 1. As there, a function of the place on the map, with
 * +, −, × and ÷ alone where the result is decided; never change what this file computes.
 */
import { enlargeBy, type AreaFrame } from './v1';

export const KERNEL_V2 = 2;

/** The cubic B-spline's weights of the four cells around a point `f` of the way from the second's middle to the third's (as `bspline` in drawnHeight.ts and `hSmoothGrad` in the shader). */
function weights(f: number, out: Float64Array, o: number) {
  const f2 = f * f;
  const f3 = f2 * f;
  out[o] = (1 - 3 * f + 3 * f2 - f3) / 6;
  out[o + 1] = (4 - 6 * f2 + 3 * f3) / 6;
  out[o + 2] = (1 + 3 * f + 3 * f2 - 3 * f3) / 6;
  out[o + 3] = f3 / 6;
}

/**
 * The world's heights as the map draws them, enlarged onto an area's grid (see `enlarge` in v1.ts
 * for the grid and its windows): a cell of the area stands at the drawn height of its middle.
 */
export function enlargeDrawn(world: (ix: number, iy: number) => number, frame: AreaFrame, W: number, H: number, i0 = 0, j0 = 0): Float32Array {
  return enlargeBy(weights, world, frame, W, H, i0, j0);
}
