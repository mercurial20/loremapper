import { N_ } from '../i18n/mark';

/*
 * The pack of buildings as the Building tool shows it: in groups, each kind a picture of itself
 * (see buildingThumb.ts), so that what is looked for is found by its look.
 */
export const BUILDING_GROUPS: { title: string; kinds: string[] }[] = [
  { title: N_('Houses'), kinds: ['house', 'house-wing', 'house-outshot', 'house-porch', 'house-two', 'house-cross', 'cottage', 'farmhouse', 'longhouse'] },
  { title: N_('Fences'), kinds: ['fence-rail', 'fence-wattle', 'fence-picket', 'fence-palisade', 'fence-stone', 'fence-hedge', 'fence-gate'] },
  { title: N_('Farm'), kinds: ['barn', 'shed', 'byre', 'granary', 'stable', 'well'] },
  { title: N_('Forest and water'), kinds: ['lodge', 'smokehouse', 'kiln', 'boathouse', 'shipyard', 'crane', 'mill', 'windmill'] },
  { title: N_('Trades'), kinds: ['smithy', 'inn', 'bakery', 'brewery', 'tannery', 'warehouse', 'customs', 'bathhouse', 'stalls', 'markethall'] },
  { title: N_('Town'), kinds: ['townhouse', 'townhouse-wing', 'townhouse-shop', 'tenement', 'merchant', 'hall', 'townhall', 'guildhall', 'hospital', 'fountain'] },
  { title: N_('Church'), kinds: ['church', 'chapel', 'chapel-dome', 'monastery'] },
  { title: N_('Other faiths'), kinds: ['mosque', 'masjid', 'madrasa', 'temple', 'shrine', 'ovoo'] },
  { title: N_('Desert town'), kinds: ['courthouse', 'riad', 'caravanserai', 'bazaar', 'hammam'] },
  { title: N_('Nomads'), kinds: ['yurt', 'yurt-great', 'cart'] },
  { title: N_('Defence'), kinds: ['wall', 'tower', 'roundtower', 'watchtower', 'gatehouse', 'castle', 'barracks', 'manor', 'towerhouse', 'lighthouse'] },
  { title: N_('Camp'), kinds: ['tent', 'tent-ridge', 'pavilion'] },
];

/** The group a kind is shown in (its place in BUILDING_GROUPS); a plain house, which has no kind of its own, is of the first. */
export function groupOf(kind: string | undefined): number {
  const at = BUILDING_GROUPS.findIndex((g) => g.kinds.includes(kind ?? 'house'));
  return at < 0 ? 0 : at;
}

/** How many kinds the tool keeps at hand as lately used. */
export const RECENT_KINDS = 4;

/** The kinds lately used with one more used: that one first, each once, no more than are kept. */
export function withRecent(recent: readonly string[], kind: string): string[] {
  return [kind, ...recent.filter((k) => k !== kind)].slice(0, RECENT_KINDS);
}

/**
 * The kinds found by a search, in the pack's order: those whose name (as `nameOf` tells it, in
 * the user's language) has every word of the search, in any case.
 */
export function findKinds(query: string, nameOf: (kind: string) => string): string[] {
  const want = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!want.length) return [];
  return BUILDING_GROUPS.flatMap((g) => g.kinds).filter((kind) => {
    const name = nameOf(kind).toLowerCase();
    return want.every((w) => name.includes(w));
  });
}
