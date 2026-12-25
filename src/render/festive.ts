import type { Building, Scale } from '../model/buildings';
import { dressable, outwards, wallsOf } from '../model/holidayDress';

/*
 * While the New Year's lights are up, every wall, tower and gate is drawn in its holiday dress. It is
 * put on what is drawn alone: the map's own buildings are not changed, so nothing of it is saved,
 * and it is gone with the lights. What has a dress of its own (Building.dress) keeps that one.
 */

const copies = new WeakMap<Building, { front?: Building; back?: Building }>();

/** These buildings as they are drawn while the lights are up; a building that was not changed since keeps the same copy, so it is not drawn again. */
export function festiveList(list: readonly Building[], s: Scale): readonly Building[] {
  const bare = new Map<string, Building>();
  for (const wall of wallsOf(list, s)) {
    for (const b of wall) {
      if (b.dress) continue;
      const side = outwards(b, wall, s);
      let copy = copies.get(b);
      if (!copy) copies.set(b, (copy = {}));
      bare.set(b.id, (copy[side] ??= { ...b, dress: side }));
    }
  }
  return bare.size ? list.map((b) => bare.get(b.id) ?? b) : list;
}

const places = new WeakMap<Record<string, Building>, Record<string, Building>>();

/** The same of a place's buildings, by their ids. */
export function festivePlace(buildings: Record<string, Building>, scaleAt: (y: number) => Scale): Record<string, Building> {
  let out = places.get(buildings);
  if (!out) {
    const list = Object.values(buildings);
    const first = list.find(dressable);
    out = first ? Object.fromEntries(festiveList(list, scaleAt(first.y)).map((b) => [b.id, b])) : buildings;
    places.set(buildings, out);
  }
  return out;
}
