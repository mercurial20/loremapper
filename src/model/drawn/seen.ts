import type { BiomeStroke, DrawnDoc, DrawnView, Kept, PickKind } from './types';

/*
 * The map as it is shown: without what is hidden, what is kept from the players while their view
 * is looked at, and the layers that are put out. It is the map itself where nothing is; and a
 * table nothing is taken from stays the same one, so that what is drawn of it stays drawn.
 */

const NONE: BiomeStroke[] = [];

/** Whether a thing is shown. */
export const isSeen = (v: Kept, view: DrawnView): boolean => !v.hidden && !(v.secret && view.players);

const kept = new WeakMap<object, Map<string, object>>();
/** The rows of a table that are shown; told once for a table and a way of looking. */
function sifted<T>(table: Record<string, T>, way: string, shown: (v: T) => boolean): Record<string, T> {
  let of = kept.get(table);
  if (!of) kept.set(table, (of = new Map()));
  const had = of.get(way);
  if (had) return had as Record<string, T>;
  const list = Object.entries(table);
  const left = list.filter(([, v]) => shown(v));
  const out = left.length === list.length ? table : Object.fromEntries(left);
  of.set(way, out);
  return out;
}

const made = new WeakMap<DrawnDoc, DrawnDoc>();
export function seenDoc(d: DrawnDoc): DrawnDoc {
  const had = made.get(d);
  if (had) return had;
  const { view } = d;
  const p = view.players ? 'players' : 'all';
  const stamps = sifted(d.stamps, `${p}/${view.drawings}`, (v) => view.drawings && isSeen(v, view));
  const places = sifted(d.places, `${p}/${view.places}`, (v) => view.places && isSeen(v, view));
  const labels = sifted(d.labels, p, (v) => isSeen(v, view));
  const gone = places === d.places ? '' : Object.keys(d.places).filter((id) => !places[id]).join();
  const lines = sifted(d.lines, `${p}/${view.rivers}/${view.roads}/${gone}`, (l) => {
    if (l.place && !places[l.place]) return false;
    if (l.kind === 'river' ? !view.rivers : (l.kind === 'road' || l.kind === 'route') && !view.roads) return false;
    return isSeen(l, view);
  });
  const cover = view.biomes ? d.cover : NONE;
  const same = stamps === d.stamps && places === d.places && labels === d.labels && lines === d.lines && cover === d.cover;
  const out = same ? d : { ...d, stamps, places, labels, lines, cover };
  made.set(d, out);
  return out;
}

const TABLES = [['place', 'places'], ['line', 'lines'], ['stamp', 'stamps'], ['label', 'labels']] as const;

/** All things of the map that are such. */
export function thingsThat(d: DrawnDoc, such: (v: Kept) => boolean | undefined): { kind: PickKind; id: string }[] {
  return TABLES.flatMap(([kind, table]) => Object.values(d[table]).flatMap((v) => (such(v) ? [{ kind, id: v.id }] : [])));
}
