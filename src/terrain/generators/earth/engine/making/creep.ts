import { smoothstep } from '../../../../../core/math';
import { blurKm, dyKm, type Grid } from '../../../../gen/grid';
import { CREEP_HILL_KM, CREEP_PLAIN_KM } from '../constants';

/**
 * Low, gently uplifted land is shaped more by soil creep than by rivers (a low Péclet number,
 * Perron et al. 2009): plains come out smooth, a hill's top rounded, ranges stay sharp. Over a
 * length on the ground: nothing on a grid whose cells are greater than it.
 */
export const creepOver = (g: Grid, hh: Float32Array, isLand: Uint8Array, u: Float32Array) => {
  const cell = dyKm(g);
  if (cell < CREEP_PLAIN_KM) {
    const far = blurKm(hh, g, CREEP_PLAIN_KM, 2);
    for (let k = 0; k < hh.length; k++) if (isLand[k]) hh[k] = Math.max(2, hh[k] + (1 - smoothstep(10, 70, u[k])) * 0.7 * (far[k] - hh[k]));
  }
  if (cell < CREEP_HILL_KM) {
    const near = blurKm(hh, g, CREEP_HILL_KM, 2);
    for (let k = 0; k < hh.length; k++) if (isLand[k]) hh[k] = Math.max(2, hh[k] + 0.6 * (near[k] - hh[k]));
  }
};
