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

export const BIOME_PACK: DrawnBiome[] = [
  made('meadow', W_('Meadow'), 'grass', { strength: 0.7, density: 0.08, plants: [{ art: 'grass', share: 5, heightM: 0.9 }, { art: 'bush', share: 1, heightM: 2 }, { art: 'broadleaf', share: 1, heightM: 13 }] }),
  made('pine', W_('Pine forest'), 'forest', { strength: 0.62, density: 0.85, plants: [{ art: 'conifer', share: 9, heightM: 18 }, { art: 'broadleaf-dark', share: 1, heightM: 14 }] }),
  made('wood', W_('Broadleaf forest'), 'forest', { strength: 0.6, density: 0.8, plants: [{ art: 'broadleaf', share: 6, heightM: 15 }, { art: 'broadleaf-dark', share: 4, heightM: 16 }] }),
  made('autumn', W_('Autumn forest'), 'forest', { tint: '#c98a4a', tintAmount: 0.4, strength: 0.6, density: 0.8, plants: [{ art: 'conifer-autumn', share: 5, heightM: 17 }, { art: 'broadleaf-autumn', share: 5, heightM: 14 }] }),
  made('steppe', W_('Steppe'), 'steppe', { strength: 0.8, density: 0.12, plants: [{ art: 'grass-dry', share: 6, heightM: 0.9 }, { art: 'bush-dry', share: 1, heightM: 1.6 }] }),
  made('desert', W_('Desert'), 'sand', { strength: 0.95, density: 0.05, plants: [{ art: 'cactus', share: 2, heightM: 4 }, { art: 'bush-dry', share: 3, heightM: 1.4 }, { art: 'palm', share: 1, heightM: 11 }] }),
  made('swamp', W_('Swamp'), 'swamp', { strength: 0.85, density: 0.28, plants: [{ art: 'reed', share: 5, heightM: 2.2 }, { art: 'dead', share: 2, heightM: 9 }, { art: 'bush', share: 1, heightM: 2 }] }),
  made('snow', W_('Snow'), 'snow', { strength: 0.95, density: 0.2, plants: [{ art: 'conifer-snow', share: 1, heightM: 15 }] }),
  made('rocky', W_('Rocky ground'), 'rock', { strength: 0.85, density: 0.16, edge: 'ragged', plants: [{ art: 'rock', share: 1, heightM: 3.5 }] }),
  made('fertile', W_('Fertile land'), 'soil', { strength: 0.55, density: 0.03, plants: [{ art: 'bush', share: 1, heightM: 2 }] }),
  made('waste', W_('Wasteland'), 'wasteland', { strength: 0.85, density: 0.12, edge: 'ragged', plants: [{ art: 'dead', share: 3, heightM: 8 }, { art: 'rock', share: 1, heightM: 3 }] }),
];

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
export const SOFTNESS: Record<DrawnBiome['edge'], number> = { soft: 0.42, ragged: 0.3, crisp: 0.04 };

/** Which biome of a world's map (core/planet.ts) a drawn one is nearest to: what the planner of settlements asks. */
export function worldBiome(b: DrawnBiome | undefined): string {
  if (!b) return 'grass';
  const by: Record<string, string> = { grass: 'grass', forest: 'forest', sand: 'desert', swamp: 'swamp', snow: 'snow', rock: 'rock', soil: 'farm', steppe: 'steppe', wasteland: 'rock' };
  return by[b.texture] ?? (b.plants.some((p) => /conifer|broadleaf/.test(p.art)) && b.density > 0.4 ? 'forest' : 'grass');
}
