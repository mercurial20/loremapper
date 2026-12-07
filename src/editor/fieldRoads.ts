import { uid } from '../core/math';
import { partStrips } from '../model/fieldRoads';
import type { RoadLine } from '../model/buildingRules';
import { plotsOf, withPlots, type Plot } from '../model/plots';
import type { MapDocument, PathFeature } from '../model/types';
import { useDoc } from '../store/docStore';
import { roadLineOf, scaleAt } from './buildings';

/*
 * Roads and the fields that are there: a road made after a field parts it (see
 * model/fieldRoads.ts), whether led to a settlement by the generator or drawn by hand.
 */

let stripsOf: { areas: MapDocument['areas']; strips: Plot[] } | null = null;

/** Every field strip of the map. */
export function fieldStrips(): Plot[] {
  const areas = useDoc.getState().doc.areas;
  if (stripsOf?.areas === areas) return stripsOf.strips;
  const strips: Plot[] = [];
  for (const a of Object.values(areas)) for (const p of Object.values(plotsOf(a))) if (p.use === 'strip') strips.push(p);
  stripsOf = { areas, strips };
  return strips;
}

/**
 * The map's places with their field strips parted for roads led over them: the places the
 * roads pass, each one's strips cut back from the roads' verges. The same places as given,
 * where no road crosses a strip.
 */
export function partFields(areas: MapDocument['areas'], roads: RoadLine[]): MapDocument['areas'] {
  if (!roads.length) return areas;
  // (the box about the roads: a place it does not touch is not looked into)
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of roads)
    for (const [x, y] of r.pts) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  let next = areas;
  for (const a of Object.values(areas)) {
    if (a.x > x1 || a.x + a.w < x0 || a.y > y1 || a.y + a.h < y0) continue;
    const plots = plotsOf(a);
    const strips = Object.values(plots).filter((p) => p.use === 'strip');
    const parted = partStrips(strips, roads, scaleAt(a.y + a.h / 2), () => uid('plot-'));
    if (!parted.size) continue;
    const all: Record<string, Plot> = {};
    for (const p of Object.values(plots)) for (const q of parted.get(p.id) ?? [p]) all[q.id] = q;
    next = { ...next, [a.id]: withPlots(a, all) };
  }
  return next;
}

/** A road drawn by hand, put on the map: the field strips it was drawn over are parted for it, as one step of the history with the road. */
export function addRoad(road: PathFeature, label: string) {
  useDoc.getState().commit(label, (d) => {
    const areas = partFields(d.areas, [roadLineOf(road)]);
    return { paths: { ...d.paths, [road.id]: road }, ...(areas === d.areas ? {} : { areas }) };
  });
}
