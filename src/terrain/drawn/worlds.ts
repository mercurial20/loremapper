import { W_ } from '../../i18n/drawn';
import type { ClimateId, ShapeId, WorldId } from './wish';

/*
 * The worlds a map can be generated of. Each is told by tables alone: what lies where it is so
 * warm and so wet, what its shores are of, what is scattered over it. A new world is a new entry.
 */

/** What lies on ground so wet, from the driest up: up to what wetness each does. null: the bare sheet. */
type Row = [upTo: number, biome: string | null][];

export interface World {
  id: WorldId;
  name: string;
  about: string;
  /** The drawings its card shows. */
  art: string[];
  texture: string;
  /** The shape, climate and amounts it is best begun with. */
  best: { shape: ShapeId; climate: ClimateId; sea?: number; mountains?: number; rivers?: number; towns?: number };
  /** By warmth, from the coldest up. */
  ground: [upTo: number, row: Row][];
  shores: {
    /** Where the land comes down steeply. */
    cliff: string;
    /** Where it is low: in warm parts, and in cool ones; null: the land goes to the water as it is. */
    beach: string | null;
    cool: string | null;
  };
  /** High ground that is no mountain yet. */
  rock: string | null;
  /** Mountains where it is cold, and elsewhere. */
  mountains: [cold: string, warm: string];
  /** How many volcanoes, and what lies about each, from within. */
  volcanoes?: { count: number; about: [biome: string, steps: number][] };
  /** How many craters, the largest as a share of the map; some hold water, or a biome. */
  craters?: { count: number; largest: number; water: number; holds: string | null };
  /** Blobs of some biome laid over all the rest. */
  spots?: { biome: string; count: number; size: number; near?: 'water' }[];
  /** Drawings set down here and there on land, how many of each. */
  strewn?: { art: string; count: number; size: number }[];
  /** Every part of it has a biome of its own, whatever the climate. */
  patches?: string[];
  /** Not offered for now. */
  putBy?: boolean;
}

const EARTH: World['ground'] = [
  [0.1, [[1, 'snow']]],
  [0.2, [[0.42, 'snow'], [1, 'taiga']]],
  [0.36, [[0.3, 'steppe'], [0.5, null], [0.74, 'spruce'], [1, 'mixed']]],
  [0.54, [[0.26, 'steppe'], [0.4, null], [0.52, 'meadow'], [0.62, 'birch'], [0.8, 'wood'], [0.9, 'mixed'], [1, 'swamp']]],
  [0.68, [[0.24, 'steppe'], [0.38, null], [0.48, 'fertile'], [0.62, 'meadow'], [0.84, 'wood'], [1, 'swamp']]],
  [0.8, [[0.26, 'desert'], [0.42, 'steppe'], [0.54, null], [0.74, 'olive'], [1, 'pine']]],
  [2, [[0.2, 'dunes'], [0.36, 'desert'], [0.58, 'savanna'], [0.68, null], [1, 'jungle']]],
];
const EARTHEN: Pick<World, 'shores' | 'rock' | 'mountains'> = { shores: { cliff: 'cliffs', beach: 'beach', cool: 'shingle' }, rock: 'rocky', mountains: ['peak', 'mountain'] };

export const WORLDS: World[] = [
  { id: 'earth', name: W_('Like the Earth'), about: W_('Woods, steppes, deserts and ice, each in its own climate.'), art: ['broadleaf', 'mountain', 'conifer'], texture: 'grass', best: { shape: 'part', climate: 'belts' }, ground: EARTH, ...EARTHEN },
  {
    id: 'islands',
    name: W_('Southern seas'),
    about: W_('Palm beaches, jungle and lagoons, a smoking mountain here and there.'),
    art: ['palm', 'ship', 'volcano'],
    texture: 'beach',
    best: { shape: 'archipelago', climate: 'hot', mountains: 0.4 },
    ground: [[2, [[0.3, 'savanna'], [0.46, 'meadow'], [0.56, null], [0.9, 'jungle'], [1, 'mangrove']]]],
    ...EARTHEN,
    shores: { cliff: 'cliffs', beach: 'palmbeach', cool: 'beach' },
    volcanoes: { count: 5, about: [['rocky', 2]] },
  },
  {
    id: 'volcanoes',
    name: W_('World of volcanoes'),
    about: W_('Fields of lava, black cliffs and burnt forests. People keep to the green edges.'),
    art: ['volcano', 'charred', 'crag-basalt'],
    texture: 'lava',
    best: { shape: 'continent', climate: 'hot', mountains: 0.6, rivers: 0.35 },
    ground: [[0.4, [[0.5, 'ash'], [1, 'geysers']]], [2, [[0.26, 'ash'], [0.4, 'waste'], [0.52, 'burnt'], [0.66, null], [0.82, 'savanna'], [1, 'jungle']]]],
    shores: { cliff: 'basalt', beach: 'ash', cool: 'ash' },
    rock: 'basalt',
    mountains: ['mountain', 'mountain'],
    volcanoes: { count: 16, about: [['ash', 22], ['burnt', 17], ['lava', 11]] },
    spots: [{ biome: 'geysers', count: 4, size: 8 }],
  },
  {
    id: 'meteors',
    putBy: true,
    name: W_('Planet of meteors'),
    about: W_('Dust beaten by stones from the sky: craters of every size, some of them lakes, some full of crystals.'),
    art: ['crater', 'rock', 'crystal'],
    texture: 'dust',
    best: { shape: 'land', climate: 'mild', sea: 0.5, mountains: 0.3, rivers: 0.2, towns: 0.25 },
    ground: [[2, [[0.5, 'dust'], [0.62, 'waste'], [0.8, 'dust'], [0.92, 'rocky'], [1, 'steppe']]]],
    shores: { cliff: 'rocky', beach: null, cool: null },
    rock: 'rocky',
    mountains: ['mountain', 'mountain'],
    craters: { count: 70, largest: 0.11, water: 0.3, holds: 'crystal' },
  },
  {
    id: 'frozen',
    name: W_('Frozen world'),
    about: W_('Ice and snow, winter forests, hot springs where people gather.'),
    art: ['conifer-snow', 'peak', 'geyser'],
    texture: 'ice',
    best: { shape: 'continents', climate: 'cold', mountains: 0.6, rivers: 0.3, towns: 0.35 },
    ground: [[0.25, [[0.55, 'ice'], [1, 'snow']]], [0.55, [[0.4, 'snow'], [0.5, 'ice'], [1, 'taiga']]], [2, [[0.4, 'snow'], [0.8, 'taiga'], [1, 'spruce']]]],
    shores: { cliff: 'rocky', beach: 'ice', cool: 'ice' },
    rock: 'snow',
    mountains: ['peak', 'peak'],
    spots: [{ biome: 'geysers', count: 6, size: 5 }, { biome: 'crystal', count: 3, size: 6 }],
  },
  {
    id: 'desert',
    name: W_('Desert planet'),
    about: W_('A sea of dunes, dried-up salt seas, and life about the oases.'),
    art: ['dune', 'cactus', 'palm'],
    texture: 'sand',
    best: { shape: 'land', climate: 'hot', sea: 0.5, mountains: 0.45, rivers: 0.15, towns: 0.35 },
    ground: [[2, [[0.36, 'dunes'], [0.6, 'desert'], [0.7, 'steppe'], [0.82, 'waste'], [1, 'savanna']]]],
    shores: { cliff: 'cliffs', beach: 'beach', cool: 'beach' },
    rock: 'cliffs',
    mountains: ['mountain', 'mountain'],
    spots: [{ biome: 'salt', count: 5, size: 13 }, { biome: 'palmbeach', count: 16, size: 2.6, near: 'water' }],
    strewn: [{ art: 'ruins', count: 7, size: 1 }],
  },
  {
    id: 'jungle',
    name: W_('Green hell'),
    about: W_('Jungle from shore to shore, with swamps and mangroves along a hundred rivers.'),
    art: ['jungle', 'mangrove', 'serpent'],
    texture: 'jungle',
    best: { shape: 'continent', climate: 'hot', mountains: 0.35, rivers: 0.9, towns: 0.3 },
    ground: [[2, [[0.2, 'savanna'], [0.28, null], [0.72, 'jungle'], [0.86, 'swamp'], [1, 'mangrove']]]],
    ...EARTHEN,
    shores: { cliff: 'cliffs', beach: 'mangrove', cool: 'beach' },
    strewn: [{ art: 'ruins', count: 9, size: 1 }, { art: 'stones', count: 5, size: 0.8 }],
  },
  {
    id: 'mushrooms',
    name: W_('World of mushrooms'),
    about: W_('Mushrooms as tall as towers, mosses and bogs in a constant dusk.'),
    art: ['toadstool', 'fern', 'mushroom'],
    texture: 'moss',
    best: { shape: 'continents', climate: 'mild', mountains: 0.4, rivers: 0.6, towns: 0.4 },
    ground: [[0.3, [[0.5, 'rocky'], [1, 'fungus']]], [2, [[0.3, 'waste'], [0.42, null], [0.5, 'blossom'], [0.86, 'fungus'], [1, 'swamp']]]],
    shores: { cliff: 'basalt', beach: 'shingle', cool: 'shingle' },
    rock: 'rocky',
    mountains: ['mountain', 'hill'],
    spots: [{ biome: 'crystal', count: 4, size: 5 }],
  },
  {
    id: 'crystal',
    name: W_('Crystal world'),
    about: W_('Fields of crystals on lilac ice, salt seas and blossoming valleys.'),
    art: ['crystal', 'crystal-rose', 'blossom'],
    texture: 'ice',
    best: { shape: 'shards', climate: 'mild', mountains: 0.45, rivers: 0.35, towns: 0.4 },
    ground: [[2, [[0.28, 'salt'], [0.56, 'crystal'], [0.64, null], [0.86, 'blossom'], [1, 'ice']]]],
    shores: { cliff: 'cliffs', beach: 'salt', cool: 'ice' },
    rock: 'crystal',
    mountains: ['peak', 'peak'],
  },
  {
    id: 'ashes',
    name: W_('After the end'),
    about: W_('Burnt forests, wastes and ruins; green is left in a few valleys only.'),
    art: ['ruins', 'charred', 'dead'],
    texture: 'wasteland',
    best: { shape: 'continent', climate: 'mild', mountains: 0.5, rivers: 0.35, towns: 0.2 },
    ground: [[2, [[0.3, 'salt'], [0.5, 'waste'], [0.68, 'ash'], [0.84, 'burnt'], [0.93, null], [1, 'swamp']]]],
    shores: { cliff: 'basalt', beach: 'shingle', cool: 'shingle' },
    rock: 'rocky',
    mountains: ['mountain', 'mountain'],
    spots: [{ biome: 'meadow', count: 5, size: 5, near: 'water' }],
    strewn: [{ art: 'ruins', count: 34, size: 1 }, { art: 'battle', count: 6, size: 0.7 }],
  },
  {
    id: 'patchwork',
    name: W_('Patchwork world'),
    about: W_('Snow beside jungle, lava beside meadows: each part has a nature of its own.'),
    art: ['cactus', 'conifer-snow', 'toadstool'],
    texture: 'steppe',
    best: { shape: 'continent', climate: 'mild' },
    ground: EARTH,
    ...EARTHEN,
    patches: ['jungle', 'snow', 'lava', 'meadow', 'fungus', 'dunes', 'crystal', 'spruce', 'autumn', 'blossom', 'swamp', 'savanna', 'ice', 'birch', 'salt', 'burnt', 'olive', 'taiga', 'dust', 'wood'],
  },
];

/** The worlds a new map may be of. */
export const OFFERED = WORLDS.filter((w) => !w.putBy);

export const worldOf = (id: WorldId): World => WORLDS.find((w) => w.id === id) ?? WORLDS[0];
