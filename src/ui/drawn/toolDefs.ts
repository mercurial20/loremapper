import { Castle, ChevronsDown, CloudFog, Compass, Droplets, Eraser, Eye, Flag, Hand, House, Image, LandPlot, Map, Mountain, MousePointer2, Paintbrush, Route, Ruler, Stamp, Trees, Type, Waves, type LucideIcon } from 'lucide-react';
import { W_ } from '../../i18n/drawn';
import { DRAWN_TASK_TOOLS, type DrawnTask, type DrawnTool } from '../../store/drawn';

export interface Def<T> {
  id: T;
  icon: LucideIcon;
  name: string;
  help: string;
}

export const TOOL_DEFS: Record<DrawnTool, Def<DrawnTool> & { key: string }> = {
  select: { id: 'select', icon: MousePointer2, key: 'V', name: W_('Select'), help: W_('Pick a drawing, a line, a name or a place: move it, change it, delete it. With Shift several are picked, one by one or in a frame. A drag over empty ground picks all within its frame.') },
  pan: { id: 'pan', icon: Hand, key: 'H', name: W_('Move the map'), help: W_('Or hold Space, or the middle button, with any tool.') },
  erase: { id: 'erase', icon: Eraser, key: 'E', name: W_('Eraser'), help: W_('Rubs out drawings and biomes under the brush.') },
  measure: { id: 'measure', icon: Ruler, key: 'U', name: W_('Distance'), help: W_('Click point by point; a double click ends it.') },
  land: { id: 'land', icon: LandPlot, key: 'L', name: W_('Land'), help: W_('Paint land. With Shift the brush paints water.') },
  water: { id: 'water', icon: Waves, key: 'K', name: W_('Sea and lakes'), help: W_('Paint water over land. With Shift the brush paints land.') },
  mountains: { id: 'mountains', icon: Mountain, key: 'M', name: W_('Mountains'), help: W_('Draw along a line: mountains stand up under the brush.') },
  slope: { id: 'slope', icon: ChevronsDown, key: 'C', name: W_('Slope'), help: W_('A cliff, a terrace, a rampart: draw along its edge, the ground falls away to the right. Brought back to its beginning, it is a ring.') },
  river: { id: 'river', icon: Droplets, key: 'W', name: W_('River'), help: W_('Draw it from its source to its mouth, in one sweep or point by point; a double click or Enter ends it.') },
  biome: { id: 'biome', icon: Paintbrush, key: 'B', name: W_('Biome'), help: W_('Paint with a biome: its ground and all that grows on it. With Shift it rubs out.') },
  road: { id: 'road', icon: Route, key: 'D', name: W_('Road'), help: W_('In one sweep or point by point; a double click or Enter ends it.') },
  route: { id: 'route', icon: Compass, key: 'Y', name: W_('Route'), help: W_('A way that nothing is laid along: over the sea, through the wilds. It is only a line on the map.') },
  border: { id: 'border', icon: Flag, key: 'N', name: W_('Border'), help: W_('In one sweep or point by point. Brought back to its beginning, it holds a realm.') },
  place: { id: 'place', icon: Castle, key: 'A', name: W_('New place'), help: W_('Click the map, or draw a frame: a place is made there. Then enter it to generate a settlement or to build by hand.') },
  build: { id: 'build', icon: House, key: 'J', name: W_('Buildings'), help: W_('Houses, walls, gardens and fields one by one, in a settlement or on empty ground.') },
  stamp: { id: 'stamp', icon: Stamp, key: 'O', name: W_('Drawing'), help: W_('Click to set one down; draw along to set down a row.') },
  label: { id: 'label', icon: Type, key: 'T', name: W_('Name'), help: W_('Click where the name is to be, then type it.') },
  fog: { id: 'fog', icon: CloudFog, key: 'X', name: W_('Fog of war'), help: W_('Paint fog to hide areas, or switch to reveal. Shift/Alt inverts.') },
};

export const UNIVERSAL: DrawnTool[] = ['select', 'pan', 'erase', 'measure'];
/** The tools that may be taken up: those of every task, and of some task. */
export const OFFERED_TOOLS = Object.values(TOOL_DEFS).filter((d) => UNIVERSAL.includes(d.id) || Object.values(DRAWN_TASK_TOOLS).some((t) => t.includes(d.id)));

export const TASK_DEFS: Def<DrawnTask>[] = [
  { id: 'land', icon: Map, name: W_('Land'), help: W_('Land and water with a brush, mountains as drawings.') },
  { id: 'water', icon: Droplets, name: W_('Water'), help: W_('Rivers and lakes, wherever you like: nothing is worked out.') },
  { id: 'biomes', icon: Trees, name: W_('Biomes'), help: W_('Forests, deserts, snow, and biomes of your own.') },
  { id: 'realms', icon: Flag, name: W_('Realms'), help: W_('Realms, their borders, roads and routes.') },
  { id: 'places', icon: Castle, name: W_('Places'), help: W_('Towns, villages and castles with their streets and houses.') },
  { id: 'drawings', icon: Image, name: W_('Drawings'), help: W_('Single drawings: trees, ruins, ships, and pictures of your own.') },
  { id: 'names', icon: Type, name: W_('Names'), help: W_('Names of lands, seas and places.') },
  { id: 'show', icon: Eye, name: W_('Display'), help: W_('The style of the map, what it shows, fog of war, a picture to trace from.') },
];
