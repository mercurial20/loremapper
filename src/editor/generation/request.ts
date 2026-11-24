import type { CellRect, GeneratorId, WorldChoices, WorldRequest } from '../../terrain/generators/contract';
import { editor } from '../Editor';

/** What the Generate dialog (or a built-in world) asks for: the map maker's choices for the world, and what the editor does about it. */
export interface GenerateOptions extends WorldChoices {
  /** The generator that makes the world (the default one if unset). */
  generator?: GeneratorId;
  settlements: boolean;
  /** island / archipelago: generate into the visible area */
  region: 'view' | 'world';
}

/** Flat maps smaller than this (km) are a region of a land: they have presets of their own; a greater flat map is a world. */
export const SMALL_MAP_KM = 3000;

/**
 * A world asked of a generator: the map maker's choices, and the map as it is (`preview`: asked for
 * as a small picture of that many cells). The same request for every generator: each turns it into
 * its own settings.
 */
export function worldRequest(o: GenerateOptions, preview: { W: number; H: number } | null = null): WorldRequest {
  const model = editor.model!;
  const p = model.planet;
  const geo = model.geo;
  const { generator: _generator, settlements: _settlements, region: scope, ...choices } = o;
  let view: CellRect | null = null;
  if (scope === 'view' && !preview) {
    const v = editor.renderer!.camera.visible;
    // flat maps end at their edges; planets wrap east–west
    view = geo.flat
      ? { x0: Math.max(0, v.x0), y0: Math.max(0, v.y0), x1: Math.min(model.W, v.x1), y1: Math.min(model.H, v.y1) }
      : { x0: v.x0, y0: Math.max(0, v.y0), x1: v.x1, y1: Math.min(model.H, v.y1) };
  }
  const map = { W: model.W, H: model.H, flat: geo.flat, cellKm: geo.cellKm, radiusKm: p.radiusKm, seaLevel: p.seaLevel, maxElevation: p.maxElevation, minElevation: p.minElevation, oceanFloor: p.oceanFloor };
  return { choices, map, scope, view, preview };
}
