import { N_ } from '../i18n/mark';
import type { BuildingKind, BuildingPart, RoofCover, RoofKind } from './buildings';
import type { Culture } from './styles';

/** Static plans in the shared catalogue. Only the kind id is needed on a placed building. */
export type Use = 'home' | 'town' | 'farm' | 'water' | 'trade' | 'camp' | 'wall' | 'gate' | 'tower' | 'keep';
interface LocalKind extends BuildingKind {
  culture: Culture;
  use: Use;
}

const part = (u: number, v: number, w: number, d: number, storeys: number, roof: RoofKind = 'gable', across = false, cover?: RoofCover): BuildingPart =>
  ({ u, v, w, d, storeys, roof, across, cover });
const dome = (u: number, v: number, w: number, d: number, floors: number, cover: RoofCover): BuildingPart =>
  ({ ...part(u, v, w, d, floors, 'dome', false, cover), figure: 'round' });

/** House with an outbuilding to one side, or a gable breaking the front. */
const wing = (floors: number, side: number, roof: RoofKind = 'gable', x = -0.3): BuildingPart[] =>
  [part(0, -0.16, 1, 0.68, floors, roof), part(x, 0.31, 0.4, 0.38, side, roof, true)];
const porch = (floors: number, roof: RoofKind, span: number, cover?: RoofCover): BuildingPart[] =>
  [part(0, -0.1, 1, 0.8, floors, roof), part(0, 0.4, span, 0.2, 1, 'flat', false, cover)];
const court = (floors: number, roof: RoofKind, closed = false): BuildingPart[] => [
  part(0, -0.35, 1, 0.3, floors, roof),
  ...[-1, 1].map((s) => part(0.38 * s, 0.15, 0.24, 0.7, Math.max(1, floors - 1), roof, true)),
  ...(closed ? [part(0, 0.4, 0.52, 0.2, 1, roof)] : []),
];
const gate = (roof: RoofKind, floors: number, middle: number): BuildingPart[] =>
  [part(-0.35, 0, 0.3, 1, floors, roof), part(0, 0, 0.4, 0.72, middle, roof), part(0.35, 0, 0.3, 1, floors, roof)];
const fort = (roof: RoofKind, floors: number): BuildingPart[] => [
  ...[-1, 1].flatMap((s) => [part(s * 0.43, 0, 0.14, 1, 2, 'flat'), part(0, s * 0.43, 0.72, 0.14, 2, 'flat'),
    ...[-1, 1].map((t) => part(0.39 * s, 0.39 * t, 0.22, 0.22, floors, roof))]),
  part(0, -0.06, 0.4, 0.32, floors - 1, roof),
];
const stepped = (roof: RoofKind, high: number): BuildingPart[] =>
  [part(0, -0.29, 1, 0.42, high, roof), part(0, 0.08, 0.82, 0.32, high - 1, roof), part(0, 0.37, 0.6, 0.26, 1, 'flat')];
const terrace = (floors: number, width: number, cover?: RoofCover): BuildingPart[] =>
  [part(0, 0, 1, 1, floors - 1, 'flat'), part(-0.5 + width / 2, -0.12, width, 0.76, floors, 'flat', false, cover)];

const tradition = (culture: Culture) =>
  (id: string, name: string, use: Use, w: number, d: number, storeys: number, roof: RoofKind, cover: RoofCover, parts?: BuildingPart[]): LocalKind =>
    ({ culture, id, name, use, shape: { w, d, rot: 0, storeys, roof, cover,
      ...(id === 'yurt-small' || id === 'yurt-guest' || id === 'camp-hearth' ? { figure: 'round' } : {}),
    }, parts });

const steppe = tradition('nomad');
const west = tradition('west');
const mountain = tradition('highland');
const coast = tradition('coast');
const oasis = tradition('desert');
const north = tradition('north');
const slavic = tradition('slavic');
const east = tradition('east');

export const LOCAL_KINDS: LocalKind[] = [

  steppe('steppe-yard', N_('Mud brick homestead'), 'home', 10, 9, 1, 'flat', 'clay', court(1, 'flat')),
  steppe('steppe-iwan', N_('House with an iwan'), 'home', 9, 7, 2, 'flat', 'clay', porch(2, 'flat', 0.85, 'shingle')),
  steppe('steppe-merchant', N_('Merchant’s shop house'), 'town', 8, 10, 2, 'flat', 'plaster', wing(2, 1, 'flat', 0.3)),
  steppe('steppe-kiln', N_('Artisan’s house with a kiln'), 'home', 9, 7, 1, 'flat', 'clay', [part(-0.14, 0, 0.72, 1, 1, 'flat'), dome(0.36, 0.28, 0.28, 0.36, 0.78, 'tile')]),
  steppe('steppe-stalls', N_('Shaded trading row'), 'trade', 16, 5, 1, 'flat', 'clay', porch(1, 'flat', 1, 'canvas')),
  steppe('steppe-caravan', N_('Caravan court with stables'), 'trade', 24, 19, 2, 'flat', 'clay', [...court(2, 'flat', true), part(0, 0.39, 0.22, 0.22, 2, 'flat', false, 'plaster')]),
  steppe('steppe-copper', N_('Coppersmith’s yard'), 'trade', 10, 8, 1, 'flat', 'clay', [...wing(1, 1, 'flat'), dome(0.3, 0.3, 0.28, 0.35, 1, 'tile')]),
  steppe('steppe-palace', N_('Palace of the steppe'), 'town', 26, 20, 3, 'flat', 'plaster', [...court(3, 'flat'), dome(0, -0.28, 0.32, 0.4, 3, 'glaze')]),
  steppe('wall-pakhsa', N_('Pakhsa rampart'), 'wall', 36, 4, 3, 'flat', 'clay'),
  steppe('steppe-tower', N_('Battered corner tower'), 'tower', 8, 8, 4, 'flat', 'clay'),
  steppe('steppe-gate', N_('Bent entrance gate'), 'gate', 15, 9, 3, 'flat', 'clay', gate('flat', 4, 2)),
  steppe('steppe-citadel', N_('Steppe citadel'), 'keep', 30, 26, 5, 'flat', 'clay', fort('flat', 5)),
  steppe('yurt-small', N_('Herder’s yurt'), 'camp', 4, 4, 1, 'dome', 'felt'),
  steppe('yurt-guest', N_('Guest yurt with a vestibule'), 'camp', 7, 8, 1, 'dome', 'felt'),
  steppe('yurt-pair', N_('Linked yurts'), 'camp', 13, 6, 1, 'dome', 'felt',
    [-1, 1].map((s) => dome(s * 0.275, 0, 0.436, 0.92, 1, 'felt'))),
  steppe('tent-audience', N_('Winged audience pavilion'), 'camp', 16, 9, 2, 'hip', 'canvas', [part(0, 0, 0.5, 1, 2, 'hip'), ...[-1, 1].map((s) => part(s * 0.375, 0.1, 0.25, 0.7, 1, 'hip'))]),
  steppe('tent-guard', N_('Guard tent'), 'camp', 6, 5, 1, 'gable', 'canvas'),
  steppe('camp-hearth', N_('Cooking tripod'), 'camp', 3, 3, 1, 'flat', 'slate'),
  steppe('camp-kumys', N_('Kumys canopy'), 'camp', 6, 4, 1, 'hip', 'felt'),
  steppe('camp-kurt', N_('Kurt drying racks'), 'camp', 4, 2.5, 1, 'flat', 'shingle'),
  steppe('camp-saddler', N_('Saddler’s shelter'), 'camp', 6, 5, 1, 'gable', 'felt'),
  steppe('horse-line', N_('Hitching line'), 'camp', 8, 2, 1, 'flat', 'shingle', [part(0, 0, 0.92, 0.09, 0.45, 'flat')]),
  steppe('fold-rails', N_('Portable livestock pen'), 'camp', 11, 9, 1, 'flat', 'shingle',
    [-1, 1].flatMap((s) => [part(0, s * 0.46, 0.92, 0.02, 0.45, 'flat'), part(s * 0.46, 0, 0.02, 0.92, 0.45, 'flat')])),
  steppe('yurt-wagon', N_('Yurt on wheels'), 'camp', 7, 6, 1, 'dome', 'felt'),

  west('west-timber', N_('Half-timbered house with a side yard'), 'home', 10, 8, 2, 'gable', 'tile', wing(2, 1)),
  west('west-gable', N_('Narrow gabled house'), 'town', 5, 10, 3, 'gable', 'tile', [part(0, 0, 1, 1, 3, 'gable', true)]),
  west('west-dyer', N_('Dyer’s loft'), 'trade', 10, 7, 2, 'gable', 'shingle', [part(0, 0, 1, 1, 2), part(0.13, 0.22, 0.36, 0.56, 3, 'gable', true)]),
  west('west-cloth', N_('Covered cloth arcade'), 'trade', 19, 6, 2, 'hip', 'tile', porch(2, 'hip', 1, 'shingle')),
  west('west-guild', N_('Guild courtyard'), 'town', 20, 16, 3, 'gable', 'slate', court(3, 'gable')),
  west('gate-clock', N_('Clock gate'), 'gate', 15, 7, 4, 'hip', 'slate', gate('hip', 2, 4)),

  mountain('ridge-terrace', N_('Terraced stone house'), 'home', 10, 9, 3, 'flat', 'slate', stepped('flat', 3)),
  mountain('ridge-byre', N_('House over a byre'), 'home', 11, 7, 2, 'hip', 'slate', porch(2, 'hip', 0.56, 'shingle')),
  mountain('ridge-yard', N_('Hillside courtyard'), 'home', 15, 13, 3, 'flat', 'slate', court(3, 'flat')),
  mountain('ridge-grain', N_('Granary on stone piers'), 'farm', 6, 5, 2, 'hip', 'shingle'),
  mountain('ridge-dairy', N_('Mountain dairy'), 'farm', 10, 7, 1, 'gable', 'slate', wing(1, 1, 'gable', 0.3)),
  mountain('ridge-post', N_('Mountain pass outpost'), 'keep', 14, 9, 4, 'hip', 'slate', [part(-0.25, 0, 0.5, 1, 4, 'hip'), part(0.25, 0.15, 0.5, 0.7, 2)]),

  coast('coast-loggia', N_('Loggia house'), 'home', 10, 7, 2, 'hip', 'tile', porch(2, 'hip', 1, 'plaster')),
  coast('coast-terrace', N_('Roof terrace house'), 'home', 8, 8, 2, 'flat', 'plaster', terrace(2, 0.52)),
  coast('coast-slip', N_('Fisher’s house with a slipway'), 'water', 9, 10, 2, 'gable', 'tile', [part(0, -0.19, 1, 0.62, 2), part(0.17, 0.31, 0.48, 0.38, 0.3, 'flat', false, 'shingle')]),
  coast('coast-villa', N_('Peristyle villa'), 'town', 22, 17, 2, 'hip', 'tile', court(2, 'hip', true)),
  coast('coast-press', N_('Olive press'), 'farm', 10, 8, 1, 'hip', 'tile', [part(-0.16, 0, 0.68, 1, 1, 'hip'), dome(0.34, 0.1, 0.32, 0.4, 0.8, 'plaster')]),
  coast('coast-wine', N_('Winery'), 'trade', 16, 11, 2, 'gable', 'tile', wing(1, 2)),
  coast('coast-arcade', N_('Harbour arcade'), 'water', 20, 6, 2, 'flat', 'plaster', porch(2, 'flat', 1, 'tile')),
  coast('coast-fort', N_('Sea fort'), 'keep', 25, 20, 4, 'flat', 'plaster', fort('flat', 4)),

  oasis('oasis-screen', N_('Mashrabiya house'), 'home', 8, 7, 2, 'flat', 'clay'),
  oasis('oasis-courts', N_('Twin courtyard house'), 'home', 15, 10, 2, 'flat', 'clay', [...court(2, 'flat', true), part(0, 0, 0.14, 0.4, 1, 'flat')]),
  oasis('oasis-high', N_('Tall earthen house'), 'town', 7, 7, 4, 'flat', 'clay', [part(0, -0.1, 1, 0.8, 4, 'flat'), part(0.1, 0.4, 0.8, 0.2, 1, 'flat', false, 'plaster')]),
  oasis('oasis-vault', N_('Vaulted shop'), 'trade', 6, 8, 1, 'flat', 'clay', [part(0, 0, 1, 1, 1, 'flat'), dome(0, 0, 0.85, 0.85, 1, 'clay')]),
  oasis('oasis-weavers', N_('Weavers’ court'), 'trade', 12, 11, 2, 'flat', 'clay', court(2, 'flat')),
  oasis('oasis-water', N_('Covered water stand'), 'town', 6, 6, 1, 'flat', 'clay', [part(0, 0, 1, 1, 1, 'flat'), dome(0, 0, 0.72, 0.72, 1, 'glaze')]),
  oasis('oasis-palace', N_('Garden palace'), 'town', 27, 20, 3, 'flat', 'clay', [...court(3, 'flat'), ...[-1, 1].map((s) => dome(s * 0.38, 0.38, 0.24, 0.24, 2, 'glaze'))]),
  oasis('gate-niches', N_('Recessed fortress gate'), 'gate', 14, 7, 4, 'flat', 'clay', gate('flat', 4, 3)),

  north('north-turf', N_('Turf dwelling'), 'home', 9, 6, 1, 'gable', 'turf', porch(1, 'gable', 0.29, 'shingle')),
  north('north-hall', N_('Bow-sided longhouse'), 'home', 17, 6, 1, 'hip', 'turf'),
  north('north-stone', N_('Log house on a stone base'), 'home', 9, 7, 2, 'gable', 'shingle'),
  north('north-hut', N_('Northern fisher’s hut'), 'home', 6, 5, 1, 'gable', 'shingle', wing(1, 1)),
  north('north-shed', N_('Boat shed with a slipway'), 'water', 12, 6, 1, 'gable', 'shingle', [part(-0.14, 0, 0.72, 1, 1), part(0.36, 0, 0.28, 0.76, 0.3, 'flat')]),
  north('north-rack', N_('Stockfish rack'), 'water', 9, 4, 1, 'gable', 'shingle'),
  north('north-store', N_('Raised storehouse'), 'farm', 7, 5, 2, 'gable', 'turf'),
  north('north-feast', N_('Feasting hall'), 'town', 19, 10, 2, 'gable', 'shingle', [...porch(2, 'gable', 0.28), part(0, 0, 0.38, 0.9, 3, 'gable', true)]),
  north('north-tower', N_('Palisade tower'), 'tower', 6, 6, 4, 'hip', 'shingle'),
  north('gate-turf', N_('Turf-roofed gate'), 'gate', 13, 6, 3, 'gable', 'turf', gate('gable', 3, 2)),

  slavic('slav-five', N_('Five-wall log house'), 'home', 10, 6, 1, 'gable', 'shingle', [part(-0.2, 0, 0.6, 1, 1), part(0.3, 0, 0.4, 1, 1)]),
  slavic('slav-cell', N_('Log house with a storeroom'), 'home', 11, 6, 1, 'gable', 'thatch', [part(-0.16, 0, 0.68, 1, 1), part(0.34, 0, 0.32, 0.84, 1, 'gable', true, 'shingle')]),
  slavic('slav-walk', N_('Log house with a raised gallery'), 'home', 11, 8, 2, 'gable', 'shingle', porch(2, 'gable', 1)),
  slavic('slav-terem', N_('Terem'), 'town', 14, 12, 4, 'hip', 'shingle', [...wing(2, 3, 'hip'), part(0.24, -0.08, 0.41, 0.5, 4, 'hip', false, 'glaze')]),
  slavic('slav-bath', N_('Log bathhouse'), 'farm', 6, 5, 1, 'gable', 'turf', porch(1, 'gable', 0.5, 'shingle')),
  slavic('slav-kiln', N_('Grain drying barn'), 'farm', 8, 6, 2, 'gable', 'thatch', wing(2, 1)),
  slavic('slav-forge', N_('Smith’s compound'), 'trade', 11, 9, 1, 'gable', 'shingle', [...wing(1, 1), part(0.27, -0.25, 0.14, 0.17, 2, 'flat', false, 'slate')]),
  slavic('slav-market', N_('Merchants’ court'), 'trade', 22, 17, 2, 'gable', 'shingle', court(2, 'gable', true)),
  slavic('slav-tower', N_('Log fort tower'), 'tower', 7, 7, 5, 'hip', 'shingle'),
  slavic('gate-log', N_('Timber passage gate'), 'gate', 15, 7, 4, 'hip', 'shingle', gate('hip', 3, 4)),

  east('east-court', N_('Four-wing courtyard house'), 'home', 13, 11, 2, 'hip', 'slate', court(2, 'hip', true)),
  east('east-shop', N_('Narrow shop house'), 'town', 6, 10, 2, 'hip', 'slate', porch(2, 'hip', 1, 'tile')),
  east('east-water', N_('Waterside gallery house'), 'water', 11, 8, 2, 'hip', 'glaze', porch(2, 'hip', 1, 'shingle')),
  east('east-tea', N_('Tea house'), 'trade', 11, 9, 2, 'hip', 'tile', wing(2, 1, 'hip')),
  east('east-grain', N_('Rice storehouse'), 'farm', 8, 6, 2, 'hip', 'shingle'),
  east('east-silk', N_('Silk workshop'), 'trade', 14, 9, 2, 'hip', 'slate', [part(-0.25, 0, 0.5, 1, 2, 'hip', true), part(0.25, 0, 0.5, 1, 1, 'hip', true)]),
  east('east-garden', N_('Garden pavilion'), 'town', 7, 7, 1, 'hip', 'glaze'),
  east('east-palace', N_('Ruler’s hall'), 'town', 23, 15, 3, 'hip', 'glaze', stepped('hip', 3)),
  east('east-tower', N_('Corner watchtower'), 'tower', 8, 8, 4, 'hip', 'glaze'),
  east('gate-east', N_('Two-tiered gate'), 'gate', 16, 8, 4, 'hip', 'tile', gate('hip', 2, 4)),
];

export const localKind = new Map(LOCAL_KINDS.map((k) => [k.id, k]));
export const kindsFor = (use: Use) => LOCAL_KINDS.filter((k) => k.use === use).map((k) => k.id);
