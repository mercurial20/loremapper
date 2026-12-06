import { N_ } from '../i18n/mark';
import type { AreaKind } from '../model/types';

/** What a place may be, as the interface names it. */
export const PLACE_KINDS: { value: AreaKind; label: string }[] = [
  { value: 'relief', label: N_('Place') },
  { value: 'city', label: N_('City') },
  { value: 'village', label: N_('Village') },
  { value: 'fort', label: N_('Fort') },
  { value: 'castle', label: N_('Castle') },
  { value: 'monastery', label: N_('Monastery') },
  { value: 'farm', label: N_('Farm') },
  { value: 'battle', label: N_('Battle site') },
];
