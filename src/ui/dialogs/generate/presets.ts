import { N_ } from '../../../i18n';
import type { GenType, Realism, Surface, Template } from '../../../terrain/generators/contract';

/*
 * What the Generate dialog offers to choose from: the kinds of world (presets), the levels of
 * realism, the climate belts of a flat map. Words and numbers only: nothing here draws or acts.
 */

export type Blob = [cx: number, cy: number, rx: number, ry: number, sea?: boolean];

export interface Preset {
  id: string;
  label: string;
  desc: string;
  type: GenType;
  template: Template;
  /** adds land inside the current view instead of replacing the map */
  view?: boolean;
  /** default land share for this preset (planet setting when omitted) */
  land?: number;
  /** only meaningful on a planet (poles, opposite hemispheres) */
  planetOnly?: boolean;
  /** only on a flat map */
  flatOnly?: boolean;
  /** only on a small flat map (a region, made at its true size), or only on bigger maps and planets */
  size?: 'small' | 'large';
  /** a waterless world of one surface */
  surface?: Surface;
  glyph: Blob[];
}

const dots = (pts: [number, number, number][]): Blob[] => pts.map(([x, y, r]) => [x, y, r, r * 0.75]);

export const PRESETS: Preset[] = [
  // ---- small flat maps (regions)
  { id: 'part', label: N_('Part of a continent'), desc: N_('The land runs on past the edges of the map, as a region of a continent; the sea on one side. Its ranges run off the map.'), type: 'continents', template: 'part', size: 'small', land: 0.68, glyph: [[40, 28, 50, 28], [8, 46, 14, 8]] },
  { id: 'coast', label: N_('Coast'), desc: N_('Land on one side of the map, sea on the other, the coast winding between.'), type: 'continents', template: 'coast', size: 'small', land: 0.5, glyph: [[25, 25, 30, 30]] },
  { id: 'peninsula', label: N_('Peninsula'), desc: N_('A tongue of land from one side of the map out into the sea, as Italy or Crimea.'), type: 'continents', template: 'peninsula', size: 'small', land: 0.3, glyph: [[50, 8, 14, 12], [50, 26, 9, 14]] },
  { id: 'inland', label: N_('Inland'), desc: N_('No sea at all: mountains, plains, plateaus and valleys, far from any coast.'), type: 'continents', template: 'inland', size: 'small', land: 1, glyph: [[50, 25, 52, 28]] },
  { id: 'isle', label: N_('Island'), desc: N_('One island in the sea, with a mountain massif or a volcano.'), type: 'continents', template: 'isle', size: 'small', land: 0.3, glyph: [[50, 25, 22, 14]] },
  { id: 'smallMainland', label: N_('Island and islets'), desc: N_('A large island with chains of small islands around it.'), type: 'continents', template: 'mainland', size: 'small', land: 0.35, glyph: [[46, 25, 22, 13], ...dots([[78, 12, 2.5], [82, 20, 2], [84, 30, 2.5], [16, 38, 2]])] },
  { id: 'smallArch', label: N_('Archipelago'), desc: N_('Many islands, large and small, and volcanic chains.'), type: 'archipelago', template: 'none', size: 'small', land: 0.16, glyph: dots([[24, 16, 5], [36, 22, 3.5], [50, 26, 4.5], [62, 30, 3], [72, 34, 4], [30, 32, 2.5], [66, 16, 2.5]]) },
  { id: 'smallSea', label: N_('Inner sea'), desc: N_('Lands ringing a sea in the middle of the map.'), type: 'continents', template: 'innerSea', size: 'small', land: 0.6, glyph: [[50, 25, 50, 26], [50, 25, 22, 12, true]] },
  { id: 'crater', label: N_('Meteorite crater'), desc: N_('A land struck by a meteorite long ago: a round crater with a lake in it, its rim a ring of hills, peaks standing out of the water.'), type: 'continents', template: 'crater', size: 'small', land: 1, glyph: [[50, 25, 52, 28], [50, 25, 16, 13, true], [50, 25, 2, 2]] },

  { id: 'continents', label: N_('Continents'), desc: N_('Three to six landmasses separated by oceans.'), type: 'continents', template: 'none', glyph: [[20, 17, 13, 8], [52, 31, 11, 9], [82, 16, 11, 7], [80, 39, 6, 4]] },
  { id: 'pangaea', label: N_('Supercontinent'), desc: N_('Almost all land joined in one huge continent.'), type: 'pangaea', template: 'none', glyph: [[46, 25, 31, 15], [88, 40, 3, 2]] },
  { id: 'twoWorlds', label: N_('Old & New World'), desc: N_('Two great landmasses on opposite sides of the planet.'), type: 'continents', template: 'twoWorlds', planetOnly: true, glyph: [[24, 24, 13, 17], [76, 26, 13, 16]] },
  { id: 'innerSea', label: N_('Inner sea'), desc: N_('Lands ringing a large sea in the middle, like the Mediterranean.'), type: 'continents', template: 'innerSea', glyph: [[50, 25, 34, 18], [50, 26, 17, 9, true], [92, 12, 4, 3]] },
  { id: 'polar', label: N_('Polar continent'), desc: N_('A frozen continent over one pole and smaller lands elsewhere.'), type: 'continents', template: 'polar', planetOnly: true, glyph: [[50, 3, 50, 8], [28, 33, 10, 7], [70, 36, 9, 6]] },
  { id: 'shattered', label: N_('Shattered continent'), desc: N_('A supercontinent breaking apart along rifts and narrow seas.'), type: 'continents', template: 'shattered', glyph: [[38, 19, 11, 8], [55, 27, 9, 8], [42, 35, 8, 6], [62, 13, 7, 5], [24, 30, 6, 5]] },
  { id: 'mainland', label: N_('Mainland & isles'), desc: N_('One large continent with island chains around it.'), type: 'continents', template: 'mainland', glyph: [[38, 25, 24, 14], ...dots([[72, 12, 2.5], [78, 18, 2], [82, 26, 3], [79, 35, 2], [86, 40, 2.5], [14, 42, 2]])] },
  {
    id: 'archWorld',
    label: N_('Ocean world'),
    desc: N_('Groups of islands scattered over a planet-wide ocean.'),
    type: 'archipelago',
    template: 'none',
    land: 0.08,
    glyph: dots([[14, 12, 4], [22, 16, 2.5], [18, 22, 2], [48, 30, 5], [56, 26, 3], [54, 36, 2.5], [80, 14, 3.5], [86, 20, 2], [76, 40, 3], [30, 40, 2.5]]),
  },
  {
    id: 'sand',
    label: N_('Sand planet'),
    desc: N_('No water at all: endless dunes over old ocean basins, rocky plateaus and mountain walls. New every time.'),
    type: 'continents',
    template: 'none',
    land: 0.45,
    surface: 'sand',
    glyph: [[24, 18, 14, 9], [64, 30, 20, 10], [86, 12, 7, 5]],
  },
  {
    id: 'snow',
    label: N_('Snow planet'),
    desc: N_('No open water: snowfields and frozen basins, with bare ground on windswept ridges and slopes. New every time.'),
    type: 'continents',
    template: 'none',
    land: 0.45,
    surface: 'snow',
    glyph: [[30, 20, 18, 10], [72, 32, 16, 9], [84, 10, 6, 4]],
  },
  { id: 'island', label: N_('Island'), desc: N_('Adds one island in the current view, keeping the rest of the map.'), type: 'island', template: 'none', view: true, land: 0.35, glyph: [[50, 25, 17, 11]] },
  {
    id: 'archipelago',
    label: N_('Archipelago'),
    desc: N_('Adds a chain of islands in the current view, keeping the rest of the map.'),
    type: 'archipelago',
    template: 'none',
    view: true,
    land: 0.18,
    glyph: dots([[28, 16, 5], [40, 20, 3.5], [50, 26, 4.5], [60, 31, 3], [70, 34, 4], [34, 30, 2.5], [64, 18, 2.5]]),
  },
];

/** The presets a map may be given: those for the whole map (a region's own kinds on a small flat map, a world's on any other), and those that add land in view. */
export function presetsFor(map: { flat: boolean; small: boolean }): { world: Preset[]; inView: Preset[] } {
  const fits = (p: Preset) => !(map.flat && p.planetOnly) && !(!map.flat && p.flatOnly) && (p.size === undefined || (p.size === 'small') === map.small) && !(map.small && !p.size && !p.surface);
  return { world: PRESETS.filter((p) => !p.view && fits(p)), inView: PRESETS.filter((p) => p.view) };
}

export const presetOf = (id: string): Preset => PRESETS.find((p) => p.id === id)!;

/** The dialog's small pictures of a world: this many cells (a flat map keeps its own proportions). */
export const PREVIEW = { W: 512, H: 256 };

export const REALISM: { value: Realism; label: string; desc: string }[] = [
  { value: 'easy', label: N_('Easy'), desc: N_('Tectonic plates raise the land and rivers wear it into valleys and ridges; winds, rain shadows, rivers and biomes.') },
  { value: 'medium', label: N_('Medium'), desc: N_('Lets the river network settle further, for longer rivers and cleaner valleys.') },
  { value: 'high', label: N_('High'), desc: N_('Settles the river network fully and rounds ridges by soil creep.') },
  { value: 'ultra', label: N_('Ultra'), desc: N_('Also carves fine valleys at full resolution. The slowest option.') },
];

/** Flat maps: the climate at the map's centre, as a latitude on an Earth-like world. */
export const CLIMATE_ZONES = [
  { value: '10', label: N_('Tropical') },
  { value: '27', label: N_('Dry belt') },
  { value: '45', label: N_('Temperate') },
  { value: '60', label: N_('Cold') },
  { value: '72', label: N_('Polar') },
];
