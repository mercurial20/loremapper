import { W_ } from '../../i18n/drawn';
import type { BiomePlant, DrawnBiome, DrawnDoc } from './types';

/*
 * The biomes a drawn map begins with. Each is told by the very same things a user's own is (a
 * texture, a tint, an edge, what grows on it and how thickly), so a user's can be as good as
 * these, and these can be bettered by data alone.
 */

const made = (id: string, name: string, texture: string, o: Partial<DrawnBiome>): DrawnBiome => ({
  id,
  name,
  texture,
  tint: '#ffffff',
  tintAmount: 0,
  light: 1,
  scale: 1,
  strength: 0.75,
  edge: 'soft',
  density: 0.5,
  plants: [],
  ...o,
});

/** The plants of a biome: [a drawing, its share, its height in metres]. */
const grow = (...things: [art: string, share: number, heightM: number][]): BiomePlant[] => things.map(([art, share, heightM]) => ({ art, share, heightM }));

const WOODS: DrawnBiome[] = [
  made('wood', W_('Broadleaf forest'), 'forest', { strength: 0.6, density: 0.8, plants: grow(['broadleaf', 6, 15], ['broadleaf-dark', 4, 16]) }),
  made('pine', W_('Pine forest'), 'forest', { tint: '#d8b06a', tintAmount: 0.34, strength: 0.6, density: 0.62, plants: grow(['pine', 9, 21], ['bush', 1.2, 1.8], ['birch', 0.6, 15]) }),
  made('spruce', W_('Spruce forest'), 'forest', { tint: '#5f7350', tintAmount: 0.42, strength: 0.68, density: 0.92, plants: grow(['conifer', 1, 19]) }),
  made('birch', W_('Birch grove'), 'grass', { strength: 0.65, density: 0.6, plants: grow(['birch', 9, 16], ['bush', 1, 1.8], ['grass', 1.5, 0.9]) }),
  made('mixed', W_('Mixed forest'), 'forest', { strength: 0.62, density: 0.8, plants: grow(['conifer', 4, 18], ['birch', 3, 15], ['broadleaf', 2, 14], ['pine', 2, 20]) }),
  made('autumn', W_('Autumn forest'), 'forest', { tint: '#c98a4a', tintAmount: 0.4, strength: 0.6, density: 0.75, plants: grow(['broadleaf-autumn', 5, 14], ['birch-autumn', 4, 15], ['conifer-autumn', 2, 17]) }),
  made('taiga', W_('Winter forest'), 'snow', { strength: 0.95, density: 0.74, plants: grow(['conifer-snow', 1, 17]) }),
  made('jungle', W_('Jungle'), 'jungle', { strength: 0.85, density: 0.95, plants: grow(['jungle', 7, 30], ['palm', 2, 13], ['broadleaf-dark', 2, 16]) }),
  made('mangrove', W_('Mangroves'), 'swamp', { tint: '#6f8f78', tintAmount: 0.35, strength: 0.85, density: 0.72, plants: grow(['mangrove', 9, 10], ['reed', 1, 2.2]) }),
  made('olive', W_('Olive and cypress country'), 'steppe', { tint: '#c7bb84', tintAmount: 0.35, strength: 0.7, density: 0.3, plants: grow(['olive', 6, 7], ['cypress', 4, 15], ['bush-dry', 2, 1.5]) }),
  made('blossom', W_('Blossoming woods'), 'grass', { strength: 0.65, density: 0.5, plants: grow(['blossom', 8, 9], ['willow', 1, 12], ['grass', 1.5, 0.9]) }),
];

const OPEN: DrawnBiome[] = [
  made('meadow', W_('Meadow'), 'grass', { strength: 0.7, density: 0.08, plants: grow(['grass', 5, 0.9], ['bush', 1, 2], ['broadleaf', 1, 13]) }),
  made('steppe', W_('Steppe'), 'steppe', { strength: 0.8, density: 0.12, plants: grow(['grass-dry', 6, 0.9], ['bush-dry', 1, 1.6]) }),
  made('savanna', W_('Savanna'), 'steppe', { tint: '#d9a94e', tintAmount: 0.3, strength: 0.85, density: 0.16, plants: grow(['acacia', 5, 11], ['baobab', 0.7, 18], ['grass-dry', 6, 1.1], ['bush-dry', 1, 1.6]) }),
  made('fertile', W_('Fertile land'), 'soil', { strength: 0.55, density: 0.03, plants: grow(['bush', 1, 2]) }),
  made('desert', W_('Desert'), 'sand', { strength: 0.95, density: 0.05, plants: grow(['cactus', 2, 4], ['bush-dry', 3, 1.4], ['palm', 1, 11]) }),
  made('dunes', W_('Dunes'), 'sand', { strength: 1, density: 0.09, plants: grow(['dune', 1, 9]) }),
  made('swamp', W_('Swamp'), 'swamp', { strength: 0.85, density: 0.28, plants: grow(['reed', 5, 2.2], ['dead', 2, 9], ['willow', 1.2, 11], ['bush', 1, 2]) }),
  made('snow', W_('Snow'), 'snow', { strength: 0.95, density: 0.1, plants: grow(['conifer-snow', 1, 15]) }),
  made('waste', W_('Wasteland'), 'wasteland', { strength: 0.85, density: 0.12, edge: 'ragged', plants: grow(['dead', 3, 8], ['rock', 1, 3]) }),
];

const SHORES: DrawnBiome[] = [
  made('beach', W_('Beach'), 'beach', { tint: '#f0c77c', tintAmount: 0.4, strength: 1, density: 0.03, plants: grow(['grass-dry', 5, 0.8], ['rock', 1, 1.6]) }),
  made('palmbeach', W_('Palm beach'), 'beach', { tint: '#f0c77c', tintAmount: 0.4, strength: 1, density: 0.16, plants: grow(['palm', 6, 12], ['grass', 3, 0.8], ['bush', 1, 1.6]) }),
  made('shingle', W_('Pebble beach'), 'shingle', { strength: 1, density: 0.08, plants: grow(['rock', 1, 1.8]) }),
  made('cliffs', W_('Cliffs'), 'cliff', { strength: 0.95, density: 0.075, edge: 'ragged', plants: grow(['crag', 5, 24], ['rock', 2, 5]) }),
  made('basalt', W_('Black cliffs'), 'ash', { light: 0.86, strength: 0.95, density: 0.075, edge: 'ragged', plants: grow(['crag-basalt', 5, 24], ['rock-dark', 2, 5]) }),
  made('rocky', W_('Rocky ground'), 'rock', { strength: 0.85, density: 0.16, edge: 'ragged', plants: grow(['rock', 1, 3.5]) }),
];

const STRANGE: DrawnBiome[] = [
  made('lava', W_('Lava field'), 'lava', { strength: 1, density: 0.05, edge: 'ragged', plants: grow(['crag-basalt', 1, 16], ['rock-dark', 3, 4]) }),
  made('ash', W_('Ash plain'), 'ash', { strength: 0.95, density: 0.1, plants: grow(['charred', 5, 10], ['rock-dark', 1, 3]) }),
  made('burnt', W_('Burnt forest'), 'ash', { tint: '#8a5a3c', tintAmount: 0.25, strength: 0.9, density: 0.62, plants: grow(['charred', 1, 13]) }),
  made('geysers', W_('Geyser valley'), 'salt', { tint: '#c9b06a', tintAmount: 0.4, strength: 0.95, density: 0.09, plants: grow(['geyser', 3, 12], ['rock', 2, 3]) }),
  made('dust', W_('Dust'), 'dust', { strength: 1, density: 0.07, plants: grow(['rock', 2, 3.5], ['rock-dark', 1, 2]) }),
  made('crystal', W_('Crystal fields'), 'ice', { tint: '#b7a3c8', tintAmount: 0.45, strength: 0.95, density: 0.3, plants: grow(['crystal', 5, 12], ['crystal-rose', 4, 11]) }),
  made('fungus', W_('Mushroom forest'), 'moss', { strength: 0.95, density: 0.5, plants: grow(['toadstool', 1, 15]) }),
  made('ice', W_('Ice'), 'ice', { strength: 1, density: 0.02, plants: grow(['crystal', 1, 5]) }),
  made('salt', W_('Salt flat'), 'salt', { strength: 1, density: 0 }),
];

/** The biomes as the panel shows them, a shelf to a kind. */
export const BIOME_SHELVES: { title: string; biomes: DrawnBiome[] }[] = [
  { title: W_('Forests'), biomes: WOODS },
  { title: W_('Open land'), biomes: OPEN },
  { title: W_('Shores and rock'), biomes: SHORES },
  { title: W_('Strange worlds'), biomes: STRANGE },
];

export const BIOME_PACK: DrawnBiome[] = BIOME_SHELVES.flatMap((s) => s.biomes);

/** How tall what may grow on a biome is by nature, metres. */
export const PLANT_M: Record<string, number> = {
  ...Object.fromEntries(BIOME_PACK.flatMap((b) => b.plants).map((p) => [p.art, p.heightM])),
  stack: 20,
};

/**
 * What lies and grows about on a ground, seen from near: told by the ground's texture, so a
 * biome of the user's own has it too. `density`: the share of places, about one to a square metre.
 */
export interface Underfoot {
  density: number;
  things: BiomePlant[];
}

const of = (density: number, ...things: [art: string, share: number, heightM: number][]): Underfoot => ({ density, things: things.map(([art, share, heightM]) => ({ art, share, heightM })) });

const UNDERFOOT: Record<string, Underfoot> = {
  grass: of(0.5, ['tuft', 12, 0.38], ['flower', 4, 0.42], ['pebble', 1, 0.2]),
  forest: of(0.5, ['fern', 6, 0.65], ['tuft', 5, 0.35], ['leaves', 6, 0.6], ['mushroom', 1.4, 0.24], ['pebble', 1, 0.22], ['stump', 0.25, 0.5], ['log', 0.2, 0.45]),
  sand: of(0.2, ['ripple', 6, 0.9], ['pebble', 4, 0.2], ['tuft-dry', 1, 0.4], ['bone', 0.12, 0.4]),
  steppe: of(0.45, ['tuft-dry', 14, 0.45], ['flower', 1.5, 0.4], ['pebble', 1.5, 0.2]),
  swamp: of(0.5, ['tuft', 8, 0.45], ['puddle', 2, 0.9], ['fern', 1.5, 0.6], ['log', 0.25, 0.4], ['mushroom', 0.6, 0.22]),
  rock: of(0.4, ['pebble', 10, 0.3], ['crack', 4, 1], ['tuft-dry', 2, 0.35]),
  snow: of(0.14, ['drift', 8, 0.9], ['pebble', 1, 0.22], ['tuft-dry', 1, 0.3]),
  soil: of(0.28, ['tuft', 6, 0.32], ['pebble', 3, 0.16], ['flower', 1, 0.35]),
  beach: of(0.3, ['shell', 5, 0.14], ['pebble', 4, 0.14], ['ripple', 5, 0.8], ['tuft-dry', 0.6, 0.4]),
  shingle: of(0.7, ['pebble', 14, 0.26], ['shell', 0.6, 0.12]),
  cliff: of(0.42, ['crack', 5, 1], ['pebble', 9, 0.34], ['tuft', 3, 0.35]),
  jungle: of(0.7, ['fern', 12, 0.95], ['leaves', 4, 0.6], ['flower', 2.5, 0.5], ['mushroom', 1.5, 0.25], ['log', 0.3, 0.5]),
  lava: of(0.12, ['pebble', 1, 0.35]),
  ash: of(0.3, ['pebble', 6, 0.25], ['crack', 3, 1], ['stump', 0.3, 0.5], ['bone', 0.2, 0.4]),
  ice: of(0.1, ['drift', 5, 0.9], ['crack', 2, 1]),
  dust: of(0.22, ['pebble', 10, 0.3], ['crack', 1, 1]),
  moss: of(0.6, ['mushroom', 10, 0.34], ['fern', 2, 0.6], ['tuft', 3, 0.35]),
  salt: of(0.05, ['crack', 3, 1], ['pebble', 1, 0.2]),
  wasteland: of(0.32, ['crack', 6, 1], ['pebble', 5, 0.3], ['tuft-dry', 1, 0.35], ['bone', 0.3, 0.4]),
};

/** Land with no biome on it: what it bears from any distance, and what lies on it from near. */
export const BARE: { density: number; plants: BiomePlant[]; underfoot: Underfoot } = {
  density: 0.02,
  plants: [{ art: 'grass-dry', share: 6, heightM: 0.8 }, { art: 'bush-dry', share: 1, heightM: 1.5 }],
  underfoot: of(0.26, ['tuft-dry', 7, 0.4], ['tuft', 3, 0.35], ['pebble', 3, 0.2], ['flower', 0.8, 0.4]),
};

/** A strip of the land by the water. */
export const STRAND: Underfoot = of(0.75, ['pebble', 9, 0.24], ['tuft', 3, 0.4], ['shell', 0.8, 0.14]);

export const underfoot = (b: DrawnBiome | undefined): Underfoot => (b ? (UNDERFOOT[b.texture] ?? BARE.underfoot) : BARE.underfoot);

const BY_ID = new Map(BIOME_PACK.map((b) => [b.id, b]));

export const biomeOf = (doc: Pick<DrawnDoc, 'biomes'>, id: string): DrawnBiome | undefined => doc.biomes[id] ?? BY_ID.get(id);

/** How broad a biome's edge is, as a share of its brush. */
export const SOFTNESS: Record<DrawnBiome['edge'], number> = { soft: 0.42, ragged: 0.2, crisp: 0.04 };

/** What stands on a ground and is no plant. */
const ROCKS = new Set(['rock', 'rock-dark', 'crag', 'crag-basalt', 'stack', 'dune', 'geyser', 'crystal', 'crystal-rose', 'mesa', 'rock-arch', 'glacier', 'cave', 'canyon', 'sinkhole', 'ice-spire', 'floating-island']);

/** Which biome of a world's map (core/planet.ts) a drawn one is nearest to: what the planner of settlements asks. */
export function worldBiome(b: DrawnBiome | undefined): string {
  if (!b) return 'grass';
  // (a birch grove stands on grass, yet is a wood)
  if (b.density > 0.4 && b.plants.some((p) => p.heightM >= 5 && !ROCKS.has(p.art))) return b.texture === 'snow' ? 'snow' : 'forest';
  const by: Record<string, string> = { beach: 'grass', shingle: 'rock', cliff: 'rock', jungle: 'forest', lava: 'rock', ash: 'rock', ice: 'snow', dust: 'desert', moss: 'forest', salt: 'desert', grass: 'grass', forest: 'forest', sand: 'desert', swamp: 'swamp', snow: 'snow', rock: 'rock', soil: 'farm', steppe: 'steppe', wasteland: 'rock' };
  return by[b.texture] ?? 'grass';
}
