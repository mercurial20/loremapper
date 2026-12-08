import { PLACE_FORMAT, type Building } from './buildings';
import type { DetailArea } from './types';

/*
 * The plots of a place: ground that is someone's, with a bound about it. In a village every
 * house has its own behind it (its croft: a kitchen garden, an orchard, or a pen for its
 * beasts), fenced, at right angles to the street; the village's common fields lie beyond them.
 * A plot is a turned rectangle, told as a building's plan is, and kept with its place.
 */

/**
 * A house's own (a kitchen garden, an orchard, a pen; a woodyard with its stacks, an apiary with
 * its hives, racks where fish, hides or nets dry), or the village's: a strip of the common
 * fields, the green, a paddock for its herds, a jetty out over the water; and a town's: its
 * market square, paved, and the yard behind a town house; the churchyard about a church, where
 * the parish is buried; a cloister's garden of herbs; a great house's garden, of walks, lawns and
 * flowers (a castle's, a nobleman's town house's); a vineyard; the fairground before a gate,
 * where the beasts are sold; the paved court behind a merchant's great house or an inn.
 */
export type PlotUse = 'garden' | 'orchard' | 'pen' | 'strip' | 'green' | 'woodyard' | 'apiary' | 'racks' | 'paddock' | 'jetty' | 'square' | 'yard' | 'churchyard' | 'cloister' | 'pleasance' | 'vineyard' | 'fair' | 'court';

export interface Plot {
  id: string;
  /** Its middle, in the world's cells; its sides, metres (along the street, and back from it); its turn, as a building's. */
  x: number;
  y: number;
  w: number;
  d: number;
  rot: number;
  use: PlotUse;
  /** A strip of the common fields: what stands on it this year (0 ripe grain, 1 ploughland, 2 fallow under weeds, 3 young green corn, 4 stubble, 5 a meadow mown for hay); the strips of a furlong bear the same. */
  crop?: number;
  /** The house it belongs to. */
  house?: string;
  /** Which generated settlement it is of (see Building.set). */
  set?: string;
}

/** A plot as a plan, for what asks of plans (whether one holds a point, whether two overlap). */
export const planOf = (p: Plot): Building => ({ id: p.id, x: p.x, y: p.y, w: p.w, d: p.d, rot: p.rot, storeys: 1, roof: 'flat', cover: 'turf' });

/** The plots of a place, by id. */
export function plotsOf(area: DetailArea | undefined): Record<string, Plot> {
  const c = area?.content;
  if (!c || c.format !== PLACE_FORMAT) return {};
  return (c.data as { plots?: Record<string, Plot> }).plots ?? {};
}

/** What a building or a plot holds in memory, about (its outline, its kind, its links): for bounding the history (see docStore). */
const THING_BYTES = 800;

/** About how many bytes what stands in a place holds in memory. */
export function contentBytes(area: DetailArea | undefined): number {
  const c = area?.content;
  if (!c || c.format !== PLACE_FORMAT) return 0;
  const d = c.data as { buildings?: object; plots?: object };
  return (Object.keys(d.buildings ?? {}).length + Object.keys(d.plots ?? {}).length) * THING_BYTES;
}

/** Whether anything stands in a place: a building or a plot. */
export function builtOn(area: DetailArea | undefined): boolean {
  const c = area?.content;
  if (!c || c.format !== PLACE_FORMAT) return false;
  const d = c.data as { buildings?: object; plots?: object };
  for (const _ in d.buildings ?? {}) return true;
  for (const _ in d.plots ?? {}) return true;
  return false;
}

/** A place with these plots for its own. */
export function withPlots(area: DetailArea, plots: Record<string, Plot>): DetailArea {
  const data = area.content?.format === PLACE_FORMAT ? (area.content.data as object) : {};
  return { ...area, content: { format: PLACE_FORMAT, data: { ...data, plots } } };
}
