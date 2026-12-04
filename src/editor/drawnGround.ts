import { areaLands } from './areaLands';
import { editor } from './Editor';
import { fineLand } from './fineLand';

/**
 * How high the ground the map draws at a place stands over the sea, metres (under it: below
 * zero): what the status bar tells under the pointer. Inside a detail area that is shown the
 * ground is the area's own, sculpted on its fine grid; elsewhere the fine tiles' where there are
 * any, else the map's shader is asked. Null where none of them can tell.
 */
/**
 * Whether the ground at a place is dry lowland: under the sea's level and marked dry (see
 * DRY_LAND), there or in a cell beside it (the map draws the mark a little past the marked cells,
 * to where the ground crosses the sea's level). Inside a detail area that is shown, by the area's
 * own marks.
 */
export function dryLowlandAt(x: number, y: number): boolean {
  const world = editor.model;
  if (!world) return false;
  const area = areaLands.shownAt(x, y);
  const model = area?.model ?? world;
  const [mx, my] = area ? area.toArea(x, y) : [world.geo.wrapX(x), y];
  const cx = Math.floor(mx);
  const cy = Math.floor(my);
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (cy + dy >= 0 && cy + dy < model.H && model.dryAt(cx + dx, cy + dy)) return true;
  return false;
}

export function drawnOverSea(x: number, y: number): number | null {
  const area = areaLands.shownAt(x, y);
  if (area) {
    const [ax, ay] = area.toArea(x, y);
    return area.model.drawnHeightAt(ax, ay) - area.model.seaLevel;
  }
  return fineLand.overSea(x, y) ?? editor.renderer?.drawnHeightAt(x, y) ?? null;
}
