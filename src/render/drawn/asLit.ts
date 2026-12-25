import type { Building } from '../../model/buildings';
import { FLAT } from '../../model/drawn/places';
import type { DrawnDoc, DrawnPlace } from '../../model/drawn/types';
import { lightsUp } from '../../store/holiday';
import { festiveList } from '../festive';

/*
 * A drawn map as it is on the screen: while the New Year lights are up its walls, towers and gates
 * are dressed. The map itself knows nothing of it. A settlement that was not changed since is the
 * same again, so nothing of it is told to the painters or painted anew.
 */

type Places = DrawnDoc['places'];

const dressed = new WeakMap<DrawnPlace, DrawnPlace>();
const tables = new WeakMap<Places, Places>();
const maps = new WeakMap<DrawnDoc, DrawnDoc>();

function placeOf(p: DrawnPlace): DrawnPlace {
  let out = dressed.get(p);
  if (!out) {
    const buildings = festiveList(p.buildings, FLAT) as Building[];
    dressed.set(p, (out = buildings === p.buildings ? p : { ...p, buildings }));
  }
  return out;
}

function placesOf(all: Places): Places {
  let out = tables.get(all);
  if (!out) {
    const list = Object.values(all).map(placeOf);
    tables.set(all, (out = list.some((p) => p !== all[p.id]) ? Object.fromEntries(list.map((p) => [p.id, p])) : all));
  }
  return out;
}

export function asLit(d: DrawnDoc): DrawnDoc {
  if (!lightsUp()) return d;
  let out = maps.get(d);
  if (!out) {
    const places = placesOf(d.places);
    maps.set(d, (out = places === d.places ? d : { ...d, places }));
  }
  return out;
}
