import type { DrawnTool } from '../store/drawn';
import type { HeldKey } from '../store/held';
import type { ToolId } from '../store/tools';
import { N_ } from '../i18n/mark';

/*
 * The keys each tool asks to be held, as a touch screen offers them: a button on the map for each,
 * named by what the key does with that tool in hand (ui/MapKeys.tsx). Only what has no other way
 * on the screen is here: where a switch in the panel does the same (snapping), the key is left out.
 */

export interface TouchKey {
  key: HeldKey;
  /** What the tool does with the key held. */
  name: string;
}

const INVERT = (name: string): TouchKey[] => [{ key: 'shift', name }];

/** A world's map. */
export const WORLD_TOUCH_KEYS: Partial<Record<ToolId, TouchKey[]>> = {
  select: [
    { key: 'shift', name: N_('Add to selection') },
    { key: 'ctrl', name: N_('Select by frame') },
    { key: 'alt', name: N_('Remove a point') },
  ],
  raise: INVERT(N_('Lower instead')),
  lower: INVERT(N_('Raise instead')),
  paint: INVERT(N_('Erase instead')),
  fog: INVERT(N_('The other way')),
  lake: INVERT(N_('Remove water')),
  peak: [{ key: 'alt', name: N_('Remove a peak') }],
  building: [
    { key: 'shift', name: N_('A row along the road') },
    { key: 'ctrl', name: N_('Select by frame') },
  ],
};

/** A drawn map. */
export const DRAWN_TOUCH_KEYS: Partial<Record<DrawnTool, TouchKey[]>> = {
  select: [
    { key: 'shift', name: N_('Add to selection') },
    { key: 'ctrl', name: N_('Select by frame') },
    { key: 'alt', name: N_('Remove a point') },
  ],
  land: INVERT(N_('Sea instead')),
  water: INVERT(N_('Land instead')),
  biome: INVERT(N_('Erase instead')),
  fog: INVERT(N_('The other way')),
  build: [
    { key: 'shift', name: N_('A row along the road') },
    { key: 'ctrl', name: N_('Select by frame') },
  ],
};
