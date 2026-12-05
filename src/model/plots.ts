import { PLACE_FORMAT, type Building } from './buildings';
import type { DetailArea } from './types';

/*
 * The plots of a place: ground that is someone's, with a bound about it. In a village every
 * house has its own behind it (its croft: a kitchen garden, an orchard, or a pen for its
 * beasts), fenced, at right angles to the street; the village's common fields lie beyond them.
 * A plot is a turned rectangle, told as a building's plan is, and kept with its place.
 */

export type PlotUse = 'garden' | 'orchard' | 'pen';

export interface Plot {
  id: string;
  /** Its middle, in the world's cells; its sides, metres (along the street, and back from it); its turn, as a building's. */
  x: number;
  y: number;
  w: number;
  d: number;
  rot: number;
  use: PlotUse;
  /** The house it belongs to. */
  house?: string;
}

/** A plot as a plan, for what asks of plans (whether one holds a point, whether two overlap). */
export const planOf = (p: Plot): Building => ({ id: p.id, x: p.x, y: p.y, w: p.w, d: p.d, rot: p.rot, storeys: 1, roof: 'flat', cover: 'turf' });

/** The plots of a place, by id. */
export function plotsOf(area: DetailArea | undefined): Record<string, Plot> {
  const c = area?.content;
  if (!c || c.format !== PLACE_FORMAT) return {};
  return (c.data as { plots?: Record<string, Plot> }).plots ?? {};
}

/** A place with these plots for its own. */
export function withPlots(area: DetailArea, plots: Record<string, Plot>): DetailArea {
  const data = area.content?.format === PLACE_FORMAT ? (area.content.data as object) : {};
  return { ...area, content: { format: PLACE_FORMAT, data: { ...data, plots } } };
}
