import { W_ } from '../../i18n/drawn';
import type { DrawnBiome, DrawnDoc } from './types';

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
  made('meadow', W_('Meadow'), 'grass', { strength: 0.7, density: 0.05, plants: [{ art: 'grass', share: 5, heightM: 0.9 }, { art: 'bush', share: 1, heightM: 2 }] }),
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
