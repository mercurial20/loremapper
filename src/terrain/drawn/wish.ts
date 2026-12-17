import type { Society } from './society';
import { W_ } from '../../i18n/drawn';

/*
 * What a drawn map is asked to be when it is generated: the world it is of, how its land lies,
 * and how much of each thing there is. A map so made is no different from one painted by hand:
 * the same strokes, drawings and lines, every one of which can be changed or rubbed out.
 */

export type WorldId = 'earth' | 'islands' | 'volcanoes' | 'meteors' | 'frozen' | 'desert' | 'jungle' | 'mushrooms' | 'crystal' | 'ashes' | 'patchwork';
export type ShapeId = 'continents' | 'continent' | 'twolands' | 'part' | 'island' | 'archipelago' | 'inland' | 'coast' | 'bay' | 'peninsula' | 'strait' | 'ring' | 'shards' | 'spiral' | 'land';
export type ClimateId = 'belts' | 'cold' | 'mild' | 'hot';

export interface SketchWish extends Partial<Society> {
  seed: number;
  /** The map's sides, metres. */
  w: number;
  h: number;
  /** The map is a planet's: its west and east sides meet. */
  round?: boolean;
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
  naming?: number;
  detail?: 'near' | 'all' | 'none';
}

/** A patch of a shape's small picture: an ellipse of land, or of water in it, the picture being 100 by 50. */
export type ShapeBlob = [cx: number, cy: number, rx: number, ry: number, sea?: boolean];

export interface Shape {
  id: ShapeId;
  name: string;
  about: string;
  glyph: ShapeBlob[];
}

const islets = (pts: [number, number, number][]): ShapeBlob[] => pts.map(([x, y, r]) => [x, y, r, r * 0.75]);

export const SHAPES: Shape[] = [
  { id: 'continents', name: W_('Continents'), about: W_('Several great lands parted by oceans.'), glyph: [[20, 17, 13, 8], [52, 31, 11, 9], [82, 16, 11, 7], [80, 39, 6, 4]] },
  { id: 'continent', name: W_('One continent'), about: W_('One great land with the sea all round it.'), glyph: [[47, 25, 32, 16], [88, 40, 3, 2]] },
  { id: 'twolands', name: W_('Old and New World'), about: W_('Two great lands with an ocean between them.'), glyph: [[24, 24, 14, 17], [76, 26, 14, 16]] },
  { id: 'part', name: W_('Part of a continent'), about: W_('The land goes on past the edges of the map; the sea lies in one corner.'), glyph: [[40, 22, 58, 30], [84, 46, 26, 16, true]] },
  { id: 'coast', name: W_('A coast'), about: W_('Land on one side, the sea on the other.'), glyph: [[22, 25, 32, 34]] },
  { id: 'bay', name: W_('A bay'), about: W_('The sea comes deep into the land.'), glyph: [[50, 25, 60, 30], [54, 46, 19, 30, true]] },
  { id: 'peninsula', name: W_('A peninsula'), about: W_('A tongue of land out in the sea.'), glyph: [[50, 2, 40, 10], [50, 22, 12, 20]] },
  { id: 'strait', name: W_('A strait'), about: W_('Two shores with a narrow water between them.'), glyph: [[18, 25, 27, 34], [84, 25, 26, 34]] },
  { id: 'island', name: W_('An island'), about: W_('One island and the sea about it.'), glyph: [[50, 25, 22, 14]] },
  { id: 'archipelago', name: W_('Archipelago'), about: W_('Many islands, great and small.'), glyph: islets([[24, 16, 6], [36, 24, 4], [50, 26, 6], [62, 32, 3.5], [74, 34, 5], [30, 36, 3], [66, 14, 3.5], [84, 18, 3]]) },
  { id: 'inland', name: W_('Inner sea'), about: W_('A sea or a lake with land all round it.'), glyph: [[50, 25, 60, 30], [50, 25, 22, 12, true]] },
  { id: 'land', name: W_('Land to the edges'), about: W_('No sea: land from edge to edge, with lakes and rivers.'), glyph: [[50, 25, 60, 32]] },
  { id: 'shards', name: W_('Shattered land'), about: W_('One land broken to pieces, with narrow seas between.'), glyph: [[30, 18, 13, 9], [55, 15, 9, 7], [46, 34, 12, 8], [72, 28, 9, 9], [22, 37, 8, 5]] },
  { id: 'ring', name: W_('A ring of land'), about: W_('Land about a sea, and a sea about the land.'), glyph: [[50, 25, 32, 19], [50, 25, 18, 10, true]] },
  { id: 'spiral', name: W_('A spiral'), about: W_('A land wound up like a shell: a world that could not come of itself.'), glyph: [[50, 25, 30, 18], [53, 27, 22, 12.5, true], [51, 25, 14, 8], [52, 26, 7, 4, true]] },
];

export const CLIMATES: { id: ClimateId; name: string }[] = [
  { id: 'belts', name: W_('From pole to pole') },
  { id: 'cold', name: W_('Cold') },
  { id: 'mild', name: W_('Mild') },
  { id: 'hot', name: W_('Hot') },
];
