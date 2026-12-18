import { ChevronsDown, Compass, Eye, Waves, type LucideIcon } from 'lucide-react';
import type { ComponentType, SVGProps } from 'react';
import { useTranslation } from 'react-i18next';
import { useSay, W_ } from '../../i18n/drawn';
import { DRAWN_TASK_TOOLS, DRAWN_UNIVERSAL, type DrawnTask, type DrawnTool } from '../../store/drawn';
import type { TaskId, ToolId } from '../../store/tools';
import { LowerIcon, RaiseIcon } from '../icons';
import { TASKS, toolDef } from '../toolDefs';

/*
 * The tools and the tasks of a drawn map, as a world's map has them (ui/toolDefs.ts): where a
 * tool is the same on both it is the world's own, with its name, letter and icon (and its help,
 * where it works alike), so a map of either kind is learnt once; where it does what only a drawn
 * map does, its words are its own.
 */

/** A text of the interface: the drawn map's own, or one a world's map says too (`map`), told in the world's words. */
export type Word = string | { map: string };

type Icon = LucideIcon | ComponentType<SVGProps<SVGSVGElement> & { size?: number }>;

export interface Def<T> {
  id: T;
  icon: Icon;
  name: Word;
  help: Word;
}

/** A text told in the interface's language. */
export function useWord(): (w: Word) => string {
  const say = useSay();
  const { t } = useTranslation();
  return (w) => (typeof w === 'string' ? say(w) : t(w.map));
}

/** A tool of a world's map: its name, letter and icon; and its help too, unless the drawn one does it otherwise (`help`). */
function same(id: DrawnTool, of: ToolId, help?: string, icon?: Icon): Def<DrawnTool> & { key: string } {
  const d = toolDef(of);
  return { id, icon: icon ?? d.icon, key: d.key, name: { map: d.name }, help: help ?? { map: d.help } };
}

export const TOOL_DEFS: Record<DrawnTool, Def<DrawnTool> & { key: string }> = {
  select: same('select', 'select', W_('Pick a drawing, a line, a name or a place: move it, change it, delete it. With Shift several are picked, one by one or in a frame. A drag over empty ground picks all within its frame.')),
  pan: same('pan', 'pan', W_('Or hold Space, or the middle button, with any tool.')),
  erase: same('erase', 'erase', W_('Rubs out drawings and biomes under the brush.')),
  measure: same('measure', 'measure'),
  land: { id: 'land', icon: RaiseIcon, key: 'R', name: W_('Dry land'), help: W_('Paint land. With Shift the brush paints water.') },
  water: { id: 'water', icon: LowerIcon, key: 'L', name: W_('Sea'), help: W_('Paint the sea over land. With Shift the brush paints land.') },
  mountains: same('mountains', 'ridge', W_('Draw along a line: mountains stand up under the brush.')),
  slope: { id: 'slope', icon: ChevronsDown, key: 'C', name: W_('Slope'), help: W_('A cliff, a terrace, a rampart: draw along its edge, the ground falls away to the right. Brought back to its beginning, it is a ring.') },
  river: same('river', 'river'),
  lake: same('lake', 'lake', W_('Paint a lake over land. With Shift the brush paints land.'), Waves),
  biome: same('biome', 'paint', W_('Paint with a biome: its ground and all that grows on it. With Shift it rubs out.')),
  road: same('road', 'road'),
  route: { id: 'route', icon: Compass, key: 'Y', name: W_('Route'), help: W_('A way that nothing is laid along: over the sea, through the wilds. It is only a line on the map.') },
  border: same('border', 'border', W_('In one sweep or point by point. Brought back to its beginning, it holds a realm.')),
  place: same('place', 'area', W_('Click the map, or draw a frame: a place is made there. Then enter it to generate a settlement or to build by hand.')),
  build: same('build', 'building', W_('Houses, walls, gardens and fields one by one, in a settlement or on empty ground.')),
  stamp: same('stamp', 'object', W_('Click to set one down; draw along to set down a row.')),
  label: same('label', 'label'),
  fog: same('fog', 'fog'),
};

export const UNIVERSAL: DrawnTool[] = DRAWN_UNIVERSAL;
/** The tools that may be taken up: those of every task, and of some task. */
export const OFFERED_TOOLS = Object.values(TOOL_DEFS).filter((d) => UNIVERSAL.includes(d.id) || Object.values(DRAWN_TASK_TOOLS).some((t) => t.includes(d.id)));

/** A task of a world's map, with the drawn map's own help where it holds other things, and its own icon. */
function task(id: DrawnTask & TaskId, help?: string, icon?: Icon): Def<DrawnTask> {
  const d = TASKS.find((t) => t.id === id)!;
  return { id, icon: icon ?? d.icon, name: { map: d.name }, help: help ?? { map: d.help } };
}

export const TASK_DEFS: Def<DrawnTask>[] = [
  task('world', W_('Generate a map, its size and planet, its lands and seas, a picture to trace from.')),
  task('relief', W_('Land and sea with a brush, mountain ranges as drawings.')),
  task('water', W_('Rivers and lakes, wherever you like: nothing is worked out.')),
  task('climate', W_('Forests, deserts, snow, and biomes of your own.')),
  task('realms', W_('Realms, their borders, roads and routes, and drawings: trees, ruins, ships, and pictures of your own.')),
  task('places', W_('Towns, villages and castles with their streets and houses.')),
  task('names', W_('Names of lands, seas and places.')),
  task('show', W_('The style of the map, what it shows, fog of war, export.'), Eye),
];
