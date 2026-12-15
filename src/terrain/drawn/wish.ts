import { W_ } from '../../i18n/drawn';

/*
 * What a drawn map is asked to be when it is generated: the world it is of, how its land lies,
 * and how much of each thing there is. A map so made is no different from one painted by hand:
 * the same strokes, drawings and lines, every one of which can be changed or rubbed out.
 */

export type WorldId = 'earth' | 'islands' | 'volcanoes' | 'meteors' | 'frozen' | 'desert' | 'jungle' | 'mushrooms' | 'crystal' | 'ashes' | 'patchwork';
export type ShapeId = 'continents' | 'continent' | 'island' | 'archipelago' | 'inland' | 'coast' | 'ring' | 'shards' | 'spiral' | 'land';
export type ClimateId = 'belts' | 'cold' | 'mild' | 'hot';

export interface SketchWish {
  seed: number;
  /** The map's sides, metres. */
  w: number;
  h: number;
  world: WorldId;
  shape: ShapeId;
  climate: ClimateId;
  /** Each 0 … 1; half is what the world and the shape have by nature. */
  sea: number;
  mountains: number;
  rivers: number;
  towns: number;
  /** Realms the land is parted into; 0: none. */
  realms: number;
  names: boolean;
}

export const SHAPES: { id: ShapeId; name: string }[] = [
  { id: 'continents', name: W_('Continents') },
  { id: 'continent', name: W_('One continent') },
  { id: 'island', name: W_('A great island') },
  { id: 'archipelago', name: W_('Archipelago') },
  { id: 'inland', name: W_('Inner sea') },
  { id: 'coast', name: W_('A coast') },
  { id: 'land', name: W_('Land to the edges') },
  { id: 'ring', name: W_('A ring of land') },
  { id: 'shards', name: W_('Shattered land') },
  { id: 'spiral', name: W_('A spiral') },
];

export const CLIMATES: { id: ClimateId; name: string }[] = [
  { id: 'belts', name: W_('From pole to pole') },
  { id: 'cold', name: W_('Cold') },
  { id: 'mild', name: W_('Mild') },
  { id: 'hot', name: W_('Hot') },
];
