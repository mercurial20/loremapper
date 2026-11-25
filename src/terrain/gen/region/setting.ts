import { clamp, mulberry32 } from '../../../core/math';
import { Simplex3, subSeed } from '../../../core/noise3';
import type { Grid } from '../grid';
import type { RegionPlan, RegionalOptions } from '../region';

/** What every stage of a region's making knows: the grid, the settings asked for, the region's size, its chance and its noise. */
export interface Setting {
  g: Grid;
  o: RegionalOptions;
  /** The grid's cells, across, down and in all. */
  w: number;
  h: number;
  N: number;
  /** A cell's side, km; and the map's greater side, km. */
  kmCell: number;
  mapKm: number;
  /** The size of the land's forms, km: the map's own up to 3000 km, no more beyond (`big`: a map of 3000 km and more). */
  fk: number;
  big: boolean;
  /** The region's chance: one stream, drawn from by the stages in their order. */
  rnd: () => number;
  noise: Simplex3;
  /** Noise at a place given in km, of a wavelength in km (`z`: which field). */
  n2: (xKm: number, yKm: number, lambdaKm: number, octaves: number, z: number, gain?: number) => number;
  /** A cell's middle, km from the map's corner. */
  xKm: (i: number) => number;
  yKm: (j: number) => number;
  mountains: number;
  rough: number;
  /** A layout the map maker drew, where there is one. */
  plan: RegionPlan | undefined;
}

export function settingOf(g: Grid, o: RegionalOptions): Setting {
  const { w, h } = g;
  const N = w * h;
  const kmCell = o.cellKm * g.step;
  const mapKm = Math.max(g.W, g.H) * o.cellKm;
  // The size of the land's forms, km: the map's own size up to 3000 km (a region's continent,
  // its bays and islands scale with it), no more beyond: a bigger map shows more continents, each
  // of its true size, not one continent blown up.
  const fk = Math.min(mapKm, 3000);
  const big = mapKm >= 3000;
  const rnd = mulberry32(subSeed(o.seed, 400));
  const noise = new Simplex3(subSeed(o.seed, 401));
  const n2 = (xKm: number, yKm: number, lambdaKm: number, octaves: number, z: number, gain = 0.5) => noise.fbm(xKm / lambdaKm, yKm / lambdaKm, z, 1, octaves, gain);
  const xKm = (i: number) => (g.x0 + (i + 0.5) * g.step) * o.cellKm;
  const yKm = (j: number) => (g.y0 + (j + 0.5) * g.step) * o.cellKm;
  const mountains = clamp(o.mountains, 0, 1);
  const rough = clamp(o.roughness, 0, 1);
  const plan = o.plan;
  return { g, o, w, h, N, kmCell, mapKm, fk, big, rnd, noise, n2, xKm, yKm, mountains, rough, plan };
}
