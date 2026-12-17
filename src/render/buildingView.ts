import type { Building, RoofCover } from '../model/buildings';

/** The materials used to draw standing buildings in either editor. */
export interface BuildingPalette {
  id: string;
  ink: string;
  walls: { light: string; shade: string };
  roofs: Record<RoofCover, string[]>;
}

/** Sort towards the front of the footprint, so that a tower stands in
 * front of the wall behind it, regardless of how tall the tower is. */
export const frontM = (b: Building) => (Math.abs(Math.sin(b.rot)) * b.w + Math.abs(Math.cos(b.rot)) * b.d) / 4;
