import type { SystemLayerId } from '../../../model/types';
import { N_ } from '../../../i18n';

/** The map's own layers, as the panels list them. */
export const SYSTEM: { id: SystemLayerId; name: string; lockable: boolean; note: string }[] = [
  { id: 'fog', name: N_('Fog of war'), lockable: true, note: N_('Paintable mask; never deletes what is beneath') },
  { id: 'peaks', name: N_('Peak markers'), lockable: false, note: N_('Detected summits with elevations') },
  { id: 'labels', name: N_('Labels'), lockable: false, note: N_('Map text') },
  { id: 'objects', name: N_('Objects'), lockable: false, note: N_('All placed assets') },
  { id: 'roads', name: N_('Roads'), lockable: true, note: N_('Roads, drawn as lines') },
  { id: 'paths', name: N_('Rivers'), lockable: true, note: N_('Rivers and lakes, drawn and painted') },
  { id: 'territories', name: N_('Territories'), lockable: false, note: N_('Realms and their borders') },
  { id: 'biomes', name: N_('Biomes'), lockable: true, note: N_('Painted forests, deserts…') },
  { id: 'terrain', name: N_('Elevation'), lockable: true, note: N_('Heightmap in metres') },
];
