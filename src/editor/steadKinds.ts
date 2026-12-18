import { N_ } from '../i18n/mark';
import { CAMP_NEED, CASTLE_NEED, FARM_NEED, FORT_NEED, MONASTERY_NEED, type SiteNeed } from '../model/site';
import type { SteadKind } from '../model/steads';
import type { AreaKind } from '../model/types';
import type { Links } from '../model/leadRoads';

/*
 * What stands alone, as the editor generates it (see model/steads.ts for the plans): for each
 * kind what its site needs, how it is joined by road to its neighbours, what its place is then
 * called, and what the interface says of it.
 */
export interface SteadOf {
  need: SiteNeed;
  links: Links;
  /** What a place of no kind becomes when one is made in it. */
  place: AreaKind;
  /** The button that makes one (and the step of the history), and what the button tells of. */
  button: string;
  title: string;
  /** Said while it is planned; where there is no room for one; when it is made (`{n}`: its buildings). */
  planning: string;
  none: string;
  made: string;
  /** Asked while its site is chosen; said of its plan as shown (`{n}`: its buildings). */
  where: string;
  planned: string;
}

/** A road to the nearest neighbour or two, and to the market town if one is within a morning's walk. */
const one: Links = { most: 1, farKm: 20, gatherKm: 0, gatherMost: 0, townKm: 0 };
const two: Links = { most: 2, farKm: 30, gatherKm: 0, gatherMost: 0, townKm: 12 };

export const STEADS: Record<SteadKind, SteadOf> = {
  farm: {
    need: FARM_NEED,
    links: { ...one, farKm: 8 },
    place: 'farm',
    button: N_('Generate a farm'),
    title: N_('A farm is made where the lie of the place suits one: a house with its barn and byre about a yard, a garden, an orchard, a paddock, a track out to the road and its own fields about it. One step to undo; everything can then be changed by hand.'),
    planning: N_('Planning the farm…'),
    none: N_('No room for a farm here: it needs level dry ground some 150 m across, apart from the settlements that are there.'),
    made: N_('A farm of {n} buildings was made: all of it can be changed by hand'),
    where: N_('Where is the farm to stand?'),
    planned: N_('The farm as planned: {n} buildings'),
  },
  fort: {
    need: FORT_NEED,
    links: two,
    place: 'fort',
    button: N_('Generate a fort'),
    title: N_('A fort is made where the lie of the place suits one: a walled rectangle with towers at its corners, a gate in each short side and a street through, barracks, a hall, stables, granaries and a smithy within, and a few houses with an inn outside the front gate. One step to undo; everything can then be changed by hand.'),
    planning: N_('Planning the fort…'),
    none: N_('No room for a fort here: it needs level dry ground some 250 m across, apart from the settlements that are there.'),
    made: N_('A fort of {n} buildings was made: all of it can be changed by hand'),
    where: N_('Where is the fort to stand?'),
    planned: N_('The fort as planned: {n} buildings'),
  },
  castle: {
    need: CASTLE_NEED,
    links: two,
    place: 'castle',
    button: N_('Generate a castle'),
    title: N_('A castle is made on the height the place has: the castle at the back of its ward, a curtain wall with towers and a gatehouse about it, a stable, barracks, a smithy and a chapel within; a road down from the gate, and a hamlet with its fields at the foot. One step to undo; everything can then be changed by hand.'),
    planning: N_('Planning the castle…'),
    none: N_('No room for a castle here: it needs dry ground some 150 m across with a way down from it, apart from the settlements that are there.'),
    made: N_('A castle with its hamlet was made, {n} buildings: all of it can be changed by hand'),
    where: N_('Where is the castle to stand?'),
    planned: N_('The castle as planned: {n} buildings'),
  },
  monastery: {
    need: MONASTERY_NEED,
    links: { ...two, most: 1 },
    place: 'monastery',
    button: N_('Generate a monastery'),
    title: N_('A monastery is made apart from the settlements, with water at hand: the church lying east and west with the cloister south of it, the infirmary, the guest house, the bakehouse, the brewhouse, barns, gardens and an orchard within a precinct wall, a mill on the water, and the fields of its home farm about the wall. One step to undo; everything can then be changed by hand.'),
    planning: N_('Planning the monastery…'),
    none: N_('No room for a monastery here: it needs level dry ground some 300 m across, well apart from the settlements that are there.'),
    made: N_('A monastery of {n} buildings was made: all of it can be changed by hand'),
    where: N_('Where is the monastery to stand?'),
    planned: N_('The monastery as planned: {n} buildings'),
  },
  camp: {
    need: CAMP_NEED,
    // (no road is led to a camp: an army comes by the roads that are there, and is gone in a week)
    links: { ...one, most: 0 },
    place: 'battle',
    button: N_('Generate two camps'),
    title: N_('The camps of two armies are made on open ground, a field of some 600 m between them: each its tents in rows, the pavilion of its commander, horse lines and wagons at the back, a line of stakes before it. One step to undo; everything can then be changed by hand.'),
    planning: N_('Planning the camps…'),
    none: N_('No room for two camps here: they need open dry ground some 800 m across, apart from the settlements that are there.'),
    made: N_('The camps of two armies were made, {n} tents, pavilions and stakes: all of it can be changed by hand'),
    where: N_('Where is the battle to be?'),
    planned: N_('The camps as planned: {n} tents, pavilions and stakes'),
  },
};
