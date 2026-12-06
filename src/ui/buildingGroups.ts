import { N_ } from '../i18n/mark';

/*
 * The pack of buildings as the Building tool shows it: in groups, each kind a picture of itself
 * (see buildingThumb.ts), so that what is looked for is found by its look.
 */
export const BUILDING_GROUPS: { title: string; kinds: string[] }[] = [
  { title: N_('Houses'), kinds: ['house', 'house-wing', 'house-outshot', 'house-porch', 'house-two', 'house-cross', 'cottage', 'farmhouse', 'longhouse'] },
  { title: N_('Farm'), kinds: ['barn', 'shed', 'byre', 'granary', 'stable', 'well'] },
  { title: N_('Forest and water'), kinds: ['lodge', 'smokehouse', 'kiln', 'boathouse', 'mill', 'windmill'] },
  { title: N_('Trades'), kinds: ['smithy', 'inn', 'bakery', 'brewery', 'tannery', 'warehouse', 'bathhouse', 'stalls', 'markethall'] },
  { title: N_('Town'), kinds: ['townhouse', 'townhouse-wing', 'townhouse-shop', 'tenement', 'merchant', 'hall', 'townhall', 'guildhall', 'hospital', 'fountain'] },
  { title: N_('Church'), kinds: ['church', 'chapel', 'monastery'] },
  { title: N_('Defence'), kinds: ['wall', 'tower', 'roundtower', 'watchtower', 'gatehouse', 'castle', 'barracks', 'manor'] },
  { title: N_('Camp'), kinds: ['tent', 'tent-ridge', 'pavilion'] },
];
