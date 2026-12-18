import type { AreaKind, DetailArea } from './types';

/*
 * The list of a map's places as the Places panel shows it: found by name, of one kind or of
 * all, in the order of their names, a portion at a time. A map may have hundreds of places (a
 * settled land makes one for every village), so the list is never shown whole.
 */

/** How many places the list shows at first, and how many more each time more are asked for. */
export const PLACE_PORTION = 50;

/** What the list is narrowed to: the words every name shown must have, and a kind (null: all kinds). */
export interface PlaceFilter {
  query: string;
  kind: AreaKind | null;
}

/** Names in their order: letters by the alphabet whatever their case, and numbers by their value («Place 2» before «Place 10»). */
export const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** The words of a search: lower case, parted by spaces. */
const words = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean);

/** The places that pass a filter, in the order of their names (places of one name: the older first). */
export function listPlaces(areas: Record<string, DetailArea>, filter: PlaceFilter): DetailArea[] {
  const want = words(filter.query);
  return Object.values(areas)
    .filter((a) => {
      if (filter.kind && a.kind !== filter.kind) return false;
      const name = a.name.toLowerCase();
      return want.every((w) => name.includes(w));
    })
    .sort((a, b) => byName.compare(a.name, b.name) || a.createdAt - b.createdAt);
}

/** How many places there are of each kind (kinds with none are not told). */
export function placeKinds(areas: Record<string, DetailArea>): Map<AreaKind, number> {
  const n = new Map<AreaKind, number>();
  for (const a of Object.values(areas)) n.set(a.kind, (n.get(a.kind) ?? 0) + 1);
  return n;
}

/**
 * How many of a list are shown: the portions asked for, and never fewer than it takes to show
 * the place that must be in sight (`keep`: the picked one), if it is in the list.
 */
export function shownCount(list: DetailArea[], portions: number, keep: string | null): number {
  const asked = Math.max(1, portions) * PLACE_PORTION;
  const at = keep ? list.findIndex((a) => a.id === keep) : -1;
  const need = at < 0 ? 0 : Math.ceil((at + 1) / PLACE_PORTION) * PLACE_PORTION;
  return Math.min(list.length, Math.max(asked, need));
}
