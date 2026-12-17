import { N_ } from '../i18n/mark';
import { COVER_TONES, isWall, isWallJoint, kindOf, type Building, type BuildingShape, type RoofCover } from './buildings';
import type { Surroundings } from './site';

/*
 * Whose settlement it is: the people who built it and the faith they keep. The two are chosen
 * apart, and neither is bound to the land: a town of clay in the desert may keep churches (the
 * Copts' Egypt, Syria's Maaloula), a herding people may hold forest and mountain it has taken.
 * The land only says what is likeliest where no one has chosen (see cultureOf).
 *
 * A culture is how a people builds:
 *
 *  - west: the timber and thatch, tile and slate of a temperate country, pitched roofs, the
 *    market square. What the planners lay out of themselves (see village.ts, town.ts).
 *  - desert: the town of a dry land, Fes and Bukhara, Shibam and Ghadames. Houses of beaten clay
 *    with flat roofs, turned inward about a court; the covered market with its domes, the
 *    caravanserai, the bath; walls and towers of clay.
 *  - highland: a mountain people's. Stone under slate, two storeys with the byre below, and the
 *    tower of refuge by the house (Svaneti, the Mani, the Caucasus).
 *  - coast: a warm sea's. Whitewashed cubes under flat roofs among roofs of red tile, the domed
 *    chapel, white windmills (the Cyclades, Dubrovnik, Amalfi).
 *  - nomad: steppe towns of pakhsa, trading courts and kilns. The mobile aul and
 *    court are separate settlement kinds (nomads.ts).
 *  - north, slavic and east: turf and timber, log compounds, and tiled courtyard houses.
 *
 * A faith is which house of prayer a settlement has, which way it is turned, and what stands for
 * a parish's chapel:
 *
 *  - church: the nave lies east and west, the altar to the east.
 *  - mosque: the prayer hall's end wall faces the holy city, one way for the whole map (here the
 *    south-west, as from Bukhara to Mecca); a court before it, a minaret by its gate; the
 *    schools of the faith (madrasa) where another town has its guildhall.
 *  - temple: the old gods' house on its platform, its door to the sunrise.
 *  - sky: no house at all. The sky and the ancestors are prayed to in the open, at a cairn on
 *    the height (the ovoo of the steppe).
 *
 * A plan is laid out by its planner and then dressed (see dress): the common pack's kinds give
 * way to the people's own, their roofs and roofings to what that people builds with. A kind that
 * stands for another keeps its place and its turn and is fitted into the other's plan, so what
 * stood clear still stands clear.
 */

export type Culture = 'west' | 'desert' | 'highland' | 'coast' | 'nomad' | 'north' | 'slavic' | 'east';
export type Faith = 'church' | 'mosque' | 'temple' | 'sky';
export const CULTURES: readonly Culture[] = ['west', 'desert', 'highland', 'coast', 'nomad', 'north', 'slavic', 'east'];
export const FAITHS: readonly Faith[] = ['church', 'mosque', 'temple', 'sky'];

export interface Style {
  culture: Culture;
  faith: Faith;
}

export const CULTURE_NAMES: Record<Culture, string> = { west: N_('Temperate lands'), desert: N_('Desert people'), highland: N_('Highlanders'), coast: N_('Warm coast'), nomad: N_('Steppe peoples'), north: N_('Northern lands'), slavic: N_('Slavic lands'), east: N_('East Asia') };
export const FAITH_NAMES: Record<Faith, string> = { church: N_('Church'), mosque: N_('Mosque'), temple: N_('Temple of the old gods'), sky: N_('The open sky') };

/** The style of a settlement: the people and the faith chosen for it, or, of either left open, what its land makes likeliest. */
export function styleOf(about: Surroundings | undefined, culture?: Culture, faith?: Faith): Style {
  const whose = culture ?? cultureOf(about);
  return { culture: whose, faith: faith ?? FAITH_OF[whose] };
}

/** The faith a people keeps where no one has said otherwise. */
export const FAITH_OF: Record<Culture, Faith> = { west: 'church', desert: 'mosque', highland: 'church', coast: 'church', nomad: 'sky', north: 'temple', slavic: 'church', east: 'temple' };

/**
 * The people likeliest to have built on a site, by the land about it: where sand holds the land,
 * a desert people; on the steppe, herders; where the ground is rock or stands hundreds of metres
 * high within a walk, a mountain people; by still water in a dry country (some of the land
 * about it steppe, sand or rock, little of it forest), a warm coast's. Else the temperate
 * country's. How warm a place is the map does not tell, so a coast is told by its dryness.
 */
export function cultureOf(about: Surroundings | undefined): Culture {
  if (!about) return 'west';
  const land = about.land;
  if ((land.desert ?? 0) >= 0.3) return 'desert';
  if ((land.steppe ?? 0) >= 0.5) return 'nomad';
  if ((land.rock ?? 0) + (land.snow ?? 0) >= 0.3 || about.reliefM >= 220) return 'highland';
  if (about.stillM < 600 && (land.steppe ?? 0) + (land.desert ?? 0) + (land.rock ?? 0) >= 0.15 && (land.forest ?? 0) < 0.2) return 'coast';
  return 'west';
}

/** The house of prayer of each faith: the great one a settlement has, the small one of a parish or by the way, and which way its head lies (radians from east, turning towards south; none: any way). */
const TEMPLES: Record<Faith, { great: string; small: string; head: number | null }> = {
  church: { great: 'church', small: 'chapel', head: 0 },
  mosque: { great: 'mosque', small: 'masjid', head: (3 * Math.PI) / 4 },
  temple: { great: 'temple', small: 'shrine', head: 0 },
  sky: { great: 'ovoo', small: 'ovoo', head: null },
};

/** The kind that stands, among this people of this faith, for a kind of the common pack; the same kind where it has none of its own. */
export function kindIn(style: Style | undefined, id: string): string {
  if (!style) return id;
  if (id === 'church') return TEMPLES[style.faith].great;
  if (id === 'chapel') return style.culture === 'coast' && style.faith === 'church' ? 'chapel-dome' : TEMPLES[style.faith].small;
  if (style.culture === 'desert') {
    if (id === 'inn') return 'caravanserai';
    if (id === 'markethall') return 'bazaar';
    if (id === 'bathhouse') return 'hammam';
    if (id === 'merchant') return 'riad';
  }
  if (id === 'guildhall' && style.faith === 'mosque') return 'madrasa';
  return id;
}

/** The house of prayer a village has, as a building of the pack: a small one where the faith's great one is a town's. */
export function hallOf(style: Style | undefined): BuildingShape {
  const id = !style ? 'church' : style.faith === 'mosque' ? 'masjid' : TEMPLES[style.faith].great;
  return { ...kindOf(id)!.shape, kind: id };
}

/** Which way the head of a faith's house of prayer lies (its altar, its prayer wall): radians, east 0, turning to the south; null: any way, and where no style is given. */
export const headOf = (style: Style | undefined): number | null => (style ? TEMPLES[style.faith].head : null);

/** Whether a building is a house of prayer of any faith. */
export const isTemple = (kind: string | undefined): boolean => !!kind && Object.values(TEMPLES).some((t) => t.great === kind || t.small === kind || kind === 'chapel-dome');

const fortified = (b: Building) => isWall(b) || isWallJoint(b) || b.kind === 'castle';
const isHouse = (b: Building): boolean => !b.kind || b.kind.startsWith('house') || b.kind.startsWith('townhouse') || b.kind === 'cottage' || b.kind === 'farmhouse' || b.kind === 'longhouse' || b.kind === 'tenement';
/** The houses a farm is told by (see steads.ts, steadOf): they keep their name whoever builds them. */
const FARM: ReadonlySet<string> = new Set(['farmhouse', 'longhouse']);
/** Roofings of cloth and felt, and of glazed tile: a tent stays a tent whoever pitches it. */
const KEPT: ReadonlySet<RoofCover> = new Set<RoofCover>(['canvas', 'felt', 'glaze']);

/** A building given another kind in its place: fitted, in the other kind's own proportions, into the plan it had. */
export function become(b: Building, kind: string): void {
  const to = kindOf(kind);
  if (!to || b.kind === kind) return;
  const k = Math.min(b.w / to.shape.w, b.d / to.shape.d, 1);
  // (a plan that lay across its ridge keeps lying so: the longer side stays the longer)
  const across = b.w < b.d && to.shape.w > to.shape.d;
  const fit = across ? Math.min(b.d / to.shape.w, b.w / to.shape.d, 1) : k;
  // (a house that only bore another's name, an inn among a village's houses, has not the room to be built as the other is: it stays what it was)
  if (fit < 0.55 && to.parts) return;
  b.kind = kind;
  b.w = to.shape.w * fit;
  b.d = to.shape.d * fit;
  if (across) b.rot += Math.PI / 2;
  b.storeys = to.shape.storeys;
  b.roof = to.shape.roof;
  b.cover = to.shape.cover;
  if (to.shape.figure) b.figure = to.shape.figure;
  else delete b.figure;
  delete b.flat;
}

/**
 * A plan's buildings dressed as a people of a faith builds (see the file's head): done in place.
 * The same buildings for the same run of chances. The common style changes nothing but the way
 * a church lies.
 */
export function dress(buildings: Building[], style: Style | undefined, rnd: () => number): void {
  if (!style) return;
  const { culture, faith } = style;
  const tones = [0, 1, 2].map(() => Math.floor(rnd() * COVER_TONES));
  const tone = () => {
    const r = rnd();
    return tones[r < 0.6 ? 0 : r < 0.85 ? 1 : 2];
  };
  for (const b of buildings) {
    // ---- what stands for what
    const to = kindIn(style, b.kind ?? '');
    if (b.kind && to !== b.kind) become(b, to);
    // ---- a house of prayer lies as its faith asks: its head as near the holy way as its plot lets it, turned about and not across
    const head = TEMPLES[faith].head;
    if (head !== null && isTemple(b.kind) && Math.cos(b.rot - head) < 0) b.rot += Math.PI;
    // (a faith's own house is roofed as that faith builds it, whatever the town roofs its great buildings with)
    if (isTemple(b.kind) && b.kind !== 'church' && b.kind !== 'chapel') b.cover = kindOf(b.kind)!.shape.cover;
    if (isTemple(b.kind) && culture !== 'desert' && culture !== 'coast') continue;

    if (culture === 'desert') {
      // (beaten clay throughout, flat roofs; the houses of some size turned inward about a court)
      if (KEPT.has(b.cover)) continue;
      if (b.kind === 'stalls') {
        b.cover = 'canvas';
        b.tone = Math.floor(rnd() * 4);
        continue;
      }
      if (isHouse(b)) {
        // (a house about its court takes the plot the house had, whatever its shape: the pack's parts are shares of it)
        const court = Math.min(b.w, b.d) >= 6.4 && rnd() < 0.7;
        const tall = b.kind?.startsWith('townhouse') || b.kind === 'tenement';
        if (FARM.has(b.kind ?? '')) b.roof = 'flat';
        else if (court) Object.assign(b, { kind: 'courthouse', storeys: 1, roof: 'flat' });
        else {
          delete b.kind;
          b.roof = 'flat';
          b.storeys = Math.min(3, tall ? 2 + Math.floor(rnd() * 2) : 1 + Math.floor(rnd() * 2));
        }
      } else if (kindOf(b.kind)?.parts) b.flat = true;
      else if (b.kind !== 'well' && b.kind !== 'fountain' && b.kind !== 'kiln') b.roof = 'flat';
      b.cover = 'clay';
      b.tone = fortified(b) ? tones[1] : tone();
    } else if (culture === 'coast') {
      // (whitewashed cubes among red roofs; walls and towers of pale stone)
      if (KEPT.has(b.cover)) continue;
      if (fortified(b) || b.kind === 'windmill' || b.kind === 'lighthouse') {
        b.cover = 'plaster';
        b.tone = 1;
      } else if (isHouse(b) && rnd() < 0.62) {
        if (!FARM.has(b.kind ?? '')) delete b.kind;
        b.roof = 'flat';
        b.storeys = Math.min(3, Math.max(1, b.storeys));
        b.cover = 'plaster';
        b.tone = Math.floor(rnd() * 4) + (rnd() < 0.12 ? 2 : 0);
      } else if (!isTemple(b.kind) || b.kind === 'church') {
        if (b.kind === 'cottage' || b.kind === 'longhouse') b.roof = 'hip';
        b.cover = 'tile';
        b.tone = tone();
      }
    } else if (culture === 'highland') {
      // (stone under slate, the byre below and the room above; here and there the tower of refuge by the house)
      if (KEPT.has(b.cover) || fortified(b)) continue;
      if (isHouse(b)) {
        if (b.w >= 9 && b.w >= b.d && rnd() < 0.16) become(b, 'towerhouse');
        else b.storeys = Math.max(2, b.storeys);
        b.cover = rnd() < 0.75 ? 'slate' : 'shingle';
        b.tone = tone();
      } else if (b.cover === 'thatch' || b.cover === 'tile') {
        b.cover = 'slate';
        b.tone = tone();
      }
    } else if (culture === 'nomad' && !KEPT.has(b.cover)) {
      b.cover = 'clay';
      b.tone = tone();
      if (b.roof !== 'dome') b.roof = 'flat';
      if (kindOf(b.kind)?.parts) b.flat = true;
    } else if ((culture === 'north' || culture === 'slavic' || culture === 'east') && !KEPT.has(b.cover)) {
      b.cover = culture === 'east' ? (rnd() < 0.22 ? 'tile' : 'slate')
        : culture === 'north' && isHouse(b) && rnd() < 0.52 ? 'turf' : 'shingle';
      b.tone = tone();
    }
  }
}

interface Tradition {
  homes: string[];
  urban: string[];
  replace: Record<string, string[]>;
  wall?: string;
  gate?: string;
  tower?: string;
}

const LOCAL: Record<Culture, Tradition> = {
  west: {
    homes: ['house-lobby', 'house-gallery', 'house-cellar', 'west-timber'],
    urban: ['townhouse-bay', 'townhouse-arch', 'house-jettied', 'west-gable', 'west-timber'],
    replace: { guildhall: ['west-guild'], warehouse: ['west-dyer', 'west-cloth'] }, gate: 'gate-clock',
  },
  highland: {
    homes: ['house-chalet', 'house-cellar', 'ridge-byre', 'ridge-terrace'],
    urban: ['ridge-yard', 'ridge-terrace', 'ridge-byre'],
    replace: { granary: ['ridge-grain'], shed: ['ridge-dairy'], barracks: ['ridge-post'] }, wall: 'wall-buttress',
  },
  coast: {
    homes: ['house-stairs', 'coast-loggia', 'coast-terrace'], urban: ['coast-terrace', 'coast-loggia'],
    replace: { boathouse: ['coast-slip'], merchant: ['coast-villa'], brewery: ['coast-wine'], shed: ['coast-press'], warehouse: ['coast-arcade'], castle: ['coast-fort'] },
  },
  desert: {
    homes: ['windcatcher', 'oasis-screen', 'oasis-courts'], urban: ['oasis-high', 'oasis-screen'],
    replace: { 'townhouse-shop': ['oasis-vault'], stalls: ['oasis-vault'], warehouse: ['oasis-weavers'], fountain: ['oasis-water'], townhall: ['oasis-palace'] },
    wall: 'wall-adobe', gate: 'gate-niches',
  },
  nomad: {
    homes: ['steppe-yard', 'steppe-iwan', 'steppe-kiln'], urban: ['steppe-merchant', 'steppe-iwan', 'steppe-yard'],
    replace: { 'townhouse-shop': ['steppe-merchant'], inn: ['steppe-caravan'], markethall: ['steppe-stalls'], stalls: ['steppe-stalls'], smithy: ['steppe-copper'], townhall: ['steppe-palace'], castle: ['steppe-citadel'] },
    wall: 'wall-pakhsa', gate: 'steppe-gate', tower: 'steppe-tower',
  },
  north: {
    homes: ['north-turf', 'north-hut', 'north-hall'], urban: ['north-stone', 'north-hall'],
    replace: { boathouse: ['north-shed'], smokehouse: ['north-rack'], granary: ['north-store'], townhall: ['north-feast'], hall: ['north-feast'] },
    wall: 'wall-timber', gate: 'gate-turf', tower: 'north-tower',
  },
  slavic: {
    homes: ['slav-five', 'slav-cell', 'slav-walk'], urban: ['slav-walk', 'slav-terem'],
    replace: { bathhouse: ['slav-bath'], granary: ['slav-kiln'], smithy: ['slav-forge'], markethall: ['slav-market'], townhall: ['slav-terem'] },
    wall: 'wall-timber', gate: 'gate-log', tower: 'slav-tower',
  },
  east: {
    homes: ['east-court', 'east-shop'], urban: ['east-shop', 'east-court'],
    replace: { boathouse: ['east-water'], 'townhouse-shop': ['east-shop'], inn: ['east-tea'], granary: ['east-grain'], warehouse: ['east-silk'], fountain: ['east-garden'], townhall: ['east-palace'] },
    wall: 'wall-brick', gate: 'gate-east', tower: 'east-tower',
  },
};

/** A separate stream after layout keeps streets, site clearances and the openings at gates. */
export function localBuildings(buildings: Building[], culture: Culture, rnd: () => number) {
  const local = LOCAL[culture];
  const pick = (kinds: string[]) => kinds[Math.floor(rnd() * kinds.length)];
  const farms = ['henhouse', 'pigsty', 'dovecote', 'sheepfold'];
  const shops = ['weaving', 'dyehouse', 'pottery', 'glassworks'];
  for (const b of buildings) {
    if (b.state) continue;
    const kind = b.kind ?? 'house';
    const joint = kind === 'gatehouse' ? local.gate : kind === 'tower' || kind === 'roundtower' ? local.tower : undefined;
    if (kind === 'wall' || joint) {
      const next = joint ?? local.wall;
      if (next) {
        const shape = kindOf(next)!.shape;
        b.kind = next;
        if (joint || culture === 'north' || culture === 'slavic' || culture === 'east' || culture === 'nomad') {
          b.cover = shape.cover;
          b.roof = shape.roof;
          delete b.figure;
          delete b.flat;
        }
      }
      continue;
    }
    const choices = local.replace[kind];
    if (choices) become(b, pick(choices));
    else if (kind === 'shed' && rnd() < 0.38) become(b, pick(farms));
    else if (kind === 'warehouse' && rnd() < 0.18) become(b, pick(shops));
    else if (kind === 'boathouse' && rnd() < 0.22) become(b, 'net-rack');
    else if ((isHouse(b) || kind === 'courthouse') && !FARM.has(kind) && kind !== 'townhouse-shop' && rnd() < (culture === 'west' ? 0.36 : 0.68)) {
      become(b, pick(b.storeys > 1 ? local.urban : local.homes));
    } else continue;
    if (culture === 'desert' || culture === 'nomad') {
      b.flat = true;
      b.roof = 'flat';
      b.cover = 'clay';
    }
  }
}
