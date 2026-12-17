import { kindsFor, localKind } from '../model/architecture';
import type { Culture } from '../model/styles';
import { GATE_KINDS, TOWER_KINDS, WALL_KINDS } from '../model/buildings';
import { N_ } from '../i18n/mark';

/*
 * The pack of buildings as the Building tool shows it: in groups, each kind a picture of itself
 * (see buildingThumb.ts), so that what is looked for is found by its look.
 */
const DEFENCE = [
  { title: N_('Walls'), kinds: WALL_KINDS },
  { title: N_('Towers'), kinds: TOWER_KINDS },
  { title: N_('Gates'), kinds: GATE_KINDS },
  { title: N_('Other buildings'), kinds: ['castle', 'barracks', 'manor', 'towerhouse', 'lighthouse', ...kindsFor('keep')] },
];

export const BUILDING_GROUPS: { title: string; kinds: string[]; sections?: typeof DEFENCE }[] = [
  { title: N_('Houses'), kinds: ['house', 'house-wing', 'house-outshot', 'house-porch', 'house-two', 'house-cross', 'cottage', 'farmhouse', 'longhouse', 'house-lobby', 'house-cellar', 'house-jettied', 'house-chalet', 'house-stilts', 'house-stairs', 'house-gallery', 'house-dugout', ...kindsFor('home')] },
  { title: N_('Fences'), kinds: ['fence-rail', 'fence-wattle', 'fence-picket', 'fence-palisade', 'fence-stone', 'fence-hedge', 'fence-gate', 'fence-iron', 'fence-cart'] },
  { title: N_('Farm'), kinds: ['barn', 'shed', 'byre', 'granary', 'stable', 'well', 'henhouse', 'dovecote', 'sheepfold', 'pigsty', ...kindsFor('farm')] },
  { title: N_('Forest and water'), kinds: ['lodge', 'smokehouse', 'kiln', 'boathouse', 'shipyard', 'crane', 'mill', 'windmill', 'sawmill', 'ferry', 'net-rack', 'saltworks', ...kindsFor('water')] },
  { title: N_('Trades'), kinds: ['smithy', 'inn', 'bakery', 'brewery', 'tannery', 'warehouse', 'customs', 'bathhouse', 'stalls', 'markethall', 'pottery', 'dyehouse', 'glassworks', 'weaving', ...kindsFor('trade')] },
  { title: N_('Town'), kinds: ['townhouse', 'townhouse-wing', 'townhouse-shop', 'tenement', 'merchant', 'hall', 'townhall', 'guildhall', 'hospital', 'fountain', 'townhouse-bay', 'townhouse-arch', 'school', 'theatre', 'belfry-clock', ...kindsFor('town')] },
  { title: N_('Church'), kinds: ['church', 'chapel', 'chapel-dome', 'monastery', 'cathedral', 'campanile'] },
  { title: N_('Other faiths'), kinds: ['mosque', 'masjid', 'madrasa', 'temple', 'shrine', 'ovoo', 'pagoda', 'stupa'] },
  { title: N_('Desert town'), kinds: ['courthouse', 'riad', 'caravanserai', 'bazaar', 'hammam', 'windcatcher', 'cistern', 'iwan'] },
  { title: N_('Steppe camp'), kinds: ['yurt', 'yurt-great', 'cart', 'yurt-workshop', 'council-tent', ...kindsFor('camp')] },
  { title: N_('Defence'), kinds: DEFENCE.flatMap((s) => s.kinds), sections: DEFENCE },
  { title: N_('Camp'), kinds: ['tent', 'tent-ridge', 'pavilion', 'field-kitchen', 'infirmary'] },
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

/** Specialised older plans stay with their regions. Common utilities and places
 * of worship are available everywhere, independently of the chosen faith. */
const REGIONAL: Partial<Record<Culture, string[]>> = {
  west: ['house-jettied', 'townhouse-bay', 'townhouse-arch'],
  highland: ['house-chalet', 'towerhouse', 'wall-buttress'],
  coast: ['house-stairs'],
  desert: ['riad', 'windcatcher', 'iwan', 'wall-adobe'],
  nomad: ['yurt', 'yurt-great', 'cart', 'council-tent', 'yurt-workshop'],
};
const older = new Map(Object.entries(REGIONAL).flatMap(([culture, kinds]) => kinds.map((id) => [id, culture] as const)));
const dryLands = new Set(['courthouse', 'caravanserai', 'hammam', 'bazaar', 'cistern']);

export function groupsFor(culture: Culture | 'all') {
  if (culture === 'all') return BUILDING_GROUPS;
  const matches = (id: string) => {
    if (dryLands.has(id)) return culture === 'desert' || culture === 'nomad';
    const own = localKind.get(id)?.culture ?? older.get(id);
    return !own || own === culture;
  };
  const region = (id: string) => localKind.has(id) || older.has(id) || dryLands.has(id);
  const listed = (ids: string[]) => ids.filter(matches).sort((a, b) => Number(region(b)) - Number(region(a)));
  return BUILDING_GROUPS.map((g) => ({
    ...g,
    kinds: listed(g.kinds),
    sections: g.sections?.map((s) => ({ ...s, kinds: listed(s.kinds) })).filter((s) => s.kinds.length),
  }));
}
