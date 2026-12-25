import { t } from '../i18n';
import { buildingsOf, type Building } from '../model/buildings';
import { dressable, outwards, wallAbout } from '../model/holidayDress';
import { useDoc } from '../store/docStore';
import { patchBuildings, scaleAt } from './buildings';
import type { Picked } from './buildingPick';

/*
 * The holiday dress put on what is picked, or on the whole wall it is of, and taken off: one step
 * of the history (see model/holidayDress.ts).
 */

/** The wall a picked building is of, as the place has it now. */
export function wallOf(p: Picked): Building[] {
  return wallAbout(p.b, Object.values(buildingsOf(useDoc.getState().doc.areas[p.area])), scaleAt(p.b.y));
}

/** What is picked and can be dressed is dressed, or undressed; `whole`: the whole wall with it. */
export function dress(picked: Picked[], on: boolean, whole: boolean) {
  const patches = new Map<string, { area: string; id: string; patch: Pick<Building, 'dress'> }>();
  for (const p of picked) {
    if (!dressable(p.b) || patches.has(p.b.id)) continue;
    const wall = wallOf(p);
    for (const b of whole ? wall : [p.b]) patches.set(b.id, { area: p.area, id: b.id, patch: { dress: on ? outwards(b, wall, scaleAt(b.y)) : undefined } });
  }
  patchBuildings(on ? t('Holiday dress on') : t('Holiday dress off'), [...patches.values()]);
}
