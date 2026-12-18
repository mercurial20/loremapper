import { aroundDoc, onSheet } from './around';
import { biomeOf, SOFTNESS } from './biomes';
import { coverField, groundField, type Lattice } from './fields';
import type { DrawnDoc } from './types';

/*
 * What the map has at a point, as the status bar tells it under the pointer: land or water, and
 * the biome painted there; and how much of the whole map is land. Told from the strokes as the
 * picture is painted from them, about as finely as the map is seen.
 */

export interface Here {
  land: boolean;
  /** The biome that has most of the point; null: none is painted there. */
  biome: string | null;
}

const softOf = (doc: DrawnDoc) => (id: string) => SOFTNESS[biomeOf(doc, id)?.edge ?? 'soft'];

/** What lies at a point, told `step` metres finely (a river broader than two steps is water). */
export function hereOf(doc: DrawnDoc, x: number, y: number, step: number): Here {
  const d = doc.kind === 'planet' ? aroundDoc(doc) : doc;
  const g: Lattice = { x0: onSheet(doc, x), y0: y, step, nx: 2, ny: 2 };
  const land = groundField(d, g, { reach: step * 4, riverFrom: step * 2 })[0] > 0;
  if (!land) return { land, biome: null };
  const cover = coverField(d, g, softOf(doc));
  let biome: string | null = null;
  let most = 0.4;
  cover.ids.forEach((id, k) => {
    if (cover.share[k][0] > most) {
      most = cover.share[k][0];
      biome = id;
    }
  });
  return { land, biome };
}

/** Points across the whole map when its land is measured. */
const ACROSS = 360;

/** How much of the map is land: its share and its area in square metres (a planet's measured on the sphere, each row by its true breadth). */
export function landShare(doc: DrawnDoc): { share: number; area: number } {
  const step = Math.max(doc.w, doc.h) / ACROSS;
  const g: Lattice = { x0: step / 2, y0: step / 2, step, nx: Math.max(1, Math.round(doc.w / step)), ny: Math.max(1, Math.round(doc.h / step)) };
  const f = groundField(doc.kind === 'planet' ? aroundDoc(doc) : doc, g, { reach: step * 2, riverFrom: Infinity });
  let land = 0;
  let all = 0;
  for (let j = 0; j < g.ny; j++) {
    const k = doc.kind === 'planet' ? Math.cos(((g.y0 + j * step) / doc.h - 0.5) * Math.PI) : 1;
    for (let i = 0; i < g.nx; i++) {
      all += k;
      if (f[j * g.nx + i] > 0) land += k;
    }
  }
  const share = all ? land / all : 0;
  // (a planet's whole surface, four pi r squared, its radius its breadth over two pi)
  const whole = doc.kind === 'planet' ? (doc.w * doc.w) / Math.PI : doc.w * doc.h;
  return { share, area: share * whole };
}
