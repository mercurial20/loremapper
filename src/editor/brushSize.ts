import { clamp } from '../core/math';
import { type BrushGroup } from '../store/tools';
import { brushGroupOf, brushWanted, useEditor } from '../store/editorStore';
import { latticeAt, worldCellKm } from '../model/areas';
import { brushLeast, brushRange } from '../terrain/brushes';
import { areaLands } from './areaLands';
import { editor } from './Editor';

/*
 * A brush's size, as the view allows it. A brush is sized in kilometres of the ground, and the
 * map is looked at from a thousand scales: a brush of 9 km over a view of 2 km has its ring far
 * off the screen and changes all that is seen at a touch, and one of 200 m over a continent is a
 * dot. So the ring is kept on the screen: no larger than a fifth of the view's shorter side,
 * no smaller than a couple of pixels (a ring that small can still be seen, and from the whole of
 * a detail area a brush can still be made small enough for its fine grid). The size asked for by hand is kept (see brushWanted), and the
 * brush comes back to it when the view has room for it again.
 */

/** The ring's radius on the screen: the greatest, as a share of the view's shorter side; the least, pixels. */
const RING_MOST = 0.2;
const RING_LEAST_PX = 2;

/** The sizes a brush may have now, km: what suits the open map, and of those what the view shows whole. */
export function brushLimits(group: BrushGroup): { min: number; max: number } {
  const world = editor.model?.geo;
  // (inside a detail area the relief brushes, the Lake tool's and the biome brushes work on the area's own grid)
  const own = group === 'terrain' || group === 'paint' || group === 'erase' || (group === 'water' && useEditor.getState().tool === 'lake');
  const geo = (own && areaLands.inside?.model.geo) || world;
  const r = geo ? brushRange(geo, group) : { min: 5, max: 6000 };
  // (a relief or biome brush finer than the world's grid holds is painted in a detail place, made
  // by itself under the stroke where there is none: so close up the brush may be as fine as such
  // a place's grid holds)
  // (such a place lies on the world's lattice, a cell of about a metre: see model/areas.ts)
  if (world && geo === world && placeBrush(group)) {
    const y = editor.renderer?.camera.y ?? editor.model!.H / 2;
    r.min = Math.min(r.min, brushLeast(worldCellKm(world, y) / latticeAt(world, y), group === 'water' ? 'terrain' : group));
  }
  const cam = editor.renderer?.camera;
  if (!world || !cam || cam.viewW <= 1) return r;
  const kmPerPx = world.kmPerCellY / cam.zoom;
  const max = Math.max(r.min, Math.min(r.max, RING_MOST * Math.min(cam.viewW, cam.viewH) * kmPerPx));
  // (the water brush draws rivers: thin on purpose, from however far)
  const min = group === 'water' ? r.min : Math.min(max, Math.max(r.min, RING_LEAST_PX * kmPerPx));
  return { min, max };
}

/** The brushes that paint in a detail place when they are finer than the world's grid holds: relief, biomes, the Eraser. */
export const placeBrush = (group: BrushGroup | null): boolean => group === 'terrain' || group === 'paint' || group === 'erase' || (group === 'water' && useEditor.getState().tool === 'lake');

/** Whether a brush of this size is finer than the world's own grid holds: its stroke is a detail place's. */
export function finerThanWorld(group: BrushGroup, radiusKm: number): boolean {
  const world = editor.model?.geo;
  return !!world && placeBrush(group) && radiusKm < brushRange(world, group === 'water' ? 'terrain' : group).min * (1 - 1e-9);
}

/** A brush size kept within what may be had now. */
export const clampRadius = (km: number, group: BrushGroup): number => {
  const r = brushLimits(group);
  return clamp(km, r.min, r.max);
};

/** The brush in the hand sized to the view: the size asked for, or the nearest to it the view shows whole. */
export function fitBrushToView() {
  const st = useEditor.getState();
  const g = brushGroupOf(st.tool);
  if (!g || !editor.model) return;
  const fit = clampRadius(brushWanted(g), g);
  if (Math.abs(fit - st.brushes[g].radiusKm) > 1e-9 * fit) st.fitBrush(g, fit);
}
