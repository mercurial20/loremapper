import { areaLands } from './areaLands';
import { editor } from './Editor';
import { fineLand } from './fineLand';

/**
 * How high the ground the map draws at a place stands over the sea, metres (under it: below
 * zero): what the status bar tells under the pointer. Inside a detail area that is shown the
 * ground is the area's own, sculpted on its fine grid; elsewhere the fine tiles' where there are
 * any, else the map's shader is asked. Null where none of them can tell.
 */
export function drawnOverSea(x: number, y: number): number | null {
  const area = areaLands.shownAt(x, y);
  if (area) {
    const [ax, ay] = area.toArea(x, y);
    return area.model.drawnHeightAt(ax, ay) - area.model.seaLevel;
  }
  return fineLand.overSea(x, y) ?? editor.renderer?.drawnHeightAt(x, y) ?? null;
}
