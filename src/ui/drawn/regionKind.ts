import type { RegionKind as DrawnKind } from '../../model/drawn/regions';
import type { DrawnDoc } from '../../model/drawn/types';
import { landKind, type RegionKind } from '../../terrain/geography';

/**
 * What a drawn land or water is called, in the words of a world's map: a land by its size beside
 * the map (a continent, an island, an islet), the open sea an ocean, an enclosed water a lake.
 */
export function regionKind(doc: DrawnDoc, r: { kind: DrawnKind; area: number }): RegionKind {
  if (r.kind === 'sea') return 'ocean';
  if (r.kind === 'lake') return 'lake';
  const mapKm2 = (doc.kind === 'planet' ? (doc.w * doc.w) / Math.PI : doc.w * doc.h) / 1e6;
  return landKind(r.area / 1e6, mapKm2, 0);
}
