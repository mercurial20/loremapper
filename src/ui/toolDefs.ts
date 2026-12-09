/** Toolbar tool definitions (name, shortcut, icon, help text). */
import { CaseSensitive, Castle, CloudSun, Droplets, Eraser, Flag, Frame, Globe, Hand, Home, Mountain, MousePointer2, Ruler, Shapes, SquareDashed, Type, Waves } from 'lucide-react';
import type { ComponentType, SVGProps } from 'react';
import type { TaskId, ToolId } from '../store/tools';
import {
  BiomeIcon,
  FlattenIcon,
  FogIcon,
  LowerIcon,
  PeakIcon,
  RaiseIcon,
  RidgeIcon,
  RiverIcon,
  BorderIcon,
  RoadIcon,
  SmoothIcon,
  TerritoryIcon,
} from './icons';
import { N_ } from '../i18n/mark';

export interface ToolDef {
  id: ToolId;
  name: string;
  key: string;
  icon: ComponentType<SVGProps<SVGSVGElement> & { size?: number }>;
  help: string;
}

export const TOOL_GROUPS: ToolDef[][] = [
  [
    {
      id: 'select',
      name: N_('Select & edit'),
      key: 'V',
      icon: MousePointer2,
      help: N_('Click anything to select it: objects, rivers, roads, realms, lakes, islands, seas, and in a place its buildings and plots. Click it again or press Esc to let go. Move, rotate and scale objects; double-click a path/border to add a point, Alt-click to delete one. Ctrl/Cmd + drag draws a frame anywhere: buildings in it are picked.'),
    },
    { id: 'pan', name: N_('Pan'), key: 'H', icon: Hand, help: N_('Drag to move the view. Space, middle or right mouse also pan.') },
  ],
  [
    { id: 'raise', name: N_('Raise terrain'), key: 'R', icon: RaiseIcon, help: N_('Paint to raise land. Hold still to keep building. Shift/Alt lowers.') },
    { id: 'lower', name: N_('Lower terrain'), key: 'L', icon: LowerIcon, help: N_('Paint to lower land or carve seas. Shift/Alt raises.') },
    { id: 'ridge', name: N_('Mountain ranges'), key: 'M', icon: RidgeIcon, help: N_('Drag along a line to build a jagged mountain range with summits and spurs.') },
    { id: 'smooth', name: N_('Smooth'), key: 'S', icon: SmoothIcon, help: N_('Soften slopes and blend elevations.') },
    { id: 'flatten', name: N_('Flatten'), key: 'F', icon: FlattenIcon, help: N_('Level terrain to the height under the first click, or to a fixed height.') },
  ],
  [
    { id: 'paint', name: N_('Paint biome'), key: 'B', icon: BiomeIcon, help: N_('Paint forests, grassland, farmland, desert, swamp, snow, rock or steppe. Keys 1–8 pick a biome. Shift/Alt erases.') },
    { id: 'erase', name: N_('Eraser'), key: 'E', icon: Eraser, help: N_('Erase painted biomes and (optionally) objects, path points and labels under the brush.') },
  ],
  [
    { id: 'river', name: N_('River'), key: 'W', icon: RiverIcon, help: N_('Drag to draw a river freehand, or click points and double-click / Enter to finish. It tapers from source to mouth.') },
    { id: 'lake', name: N_('Lake'), key: 'K', icon: Waves, help: N_('Click a hollow to fill it with water up to where it would spill over, or paint a lake. Shift or Alt removes water.') },
    { id: 'road', name: N_('Road'), key: 'D', icon: RoadIcon, help: N_('Drag to draw freehand, or click points and double-click / Enter to finish.') },
    { id: 'object', name: N_('Place objects'), key: 'O', icon: Shapes, help: N_('Click to place the selected asset, or switch to stamp mode and drag.') },
    { id: 'label', name: N_('Label'), key: 'T', icon: Type, help: N_('Click to add a text label. Click a label to edit it.') },
    { id: 'border', name: N_('Border'), key: 'N', icon: BorderIcon, help: N_('Draw a border between realms: drag freehand, or click points and double-click / Enter to finish. It can follow a mountain crest or a river.') },
    { id: 'territory', name: N_('Territory'), key: 'G', icon: TerritoryIcon, help: N_('Draw a realm: drag a lasso, or click corners and click the first point / Enter to close.') },
  ],
  [
    { id: 'fog', name: N_('Fog of war'), key: 'X', icon: FogIcon, help: N_('Paint fog to hide areas, or switch to reveal. Shift/Alt inverts.') },
    { id: 'peak', name: N_('Peaks'), key: 'P', icon: PeakIcon, help: N_('Click a summit to name it, click elsewhere on land to designate one, Alt-click to remove.') },
    { id: 'measure', name: N_('Measure distance'), key: 'U', icon: Ruler, help: N_('Click points to measure great-circle distances. Double-click / Enter to finish, Esc to clear.') },
  ],
  [
    {
      id: 'area',
      name: N_('New place'),
      key: 'A',
      icon: SquareDashed,
      help: N_('A place with a much finer grid of its own, for a city, a battle site or close-up relief. Click to place the frame, or drag to draw it; Alt + mouse wheel changes its size. From afar a click first brings you near the place. Drag a corner of the chosen place to resize it.'),
    },
    {
      id: 'building',
      name: N_('Building'),
      key: 'J',
      icon: Home,
      help: N_('Choose a building below to take it in hand: each click places one, until you press Esc. By a road it stands in a row along it, near another building wall to wall with it (Alt: exactly where you click). Drag to draw one. Shift + click by a road builds along all of it, Shift + drag along a part of it. A tower or a gatehouse placed on a wall is set into it. Click a building to pick it (what was in hand is put down), drag it to move it; Shift + click or Ctrl/Cmd + drag picks several. Delete removes; a click on open ground or Esc lets go, and the next click places nothing until you choose a building again. Select picks buildings and plots too, with the same click as a road.'),
    },
  ],
];

export const ALL_TOOLS = TOOL_GROUPS.flat();

export interface TaskDef {
  id: TaskId;
  name: string;
  icon: ComponentType<SVGProps<SVGSVGElement> & { size?: number }>;
  help: string;
}

/** The tasks on the rail, top to bottom; their tools are in `TASK_TOOLS`. */
export const TASKS: TaskDef[] = [
  { id: 'world', name: N_('World'), icon: Globe, help: N_('Generate a world, the map’s size and planet, its lands and seas, a picture to trace from.') },
  { id: 'relief', name: N_('Relief'), icon: Mountain, help: N_('Raise and lower land, mountain ranges, smoothing and flattening.') },
  { id: 'water', name: N_('Water'), icon: Droplets, help: N_('Rivers, their sources, and lakes.') },
  { id: 'climate', name: N_('Climate'), icon: CloudSun, help: N_('Forests, deserts, steppe and the rest of the land’s cover.') },
  { id: 'realms', name: N_('Countries'), icon: Flag, help: N_('Realms and their borders, roads, towns and other objects.') },
  { id: 'places', name: N_('Places'), icon: Castle, help: N_('Places in fine detail: a town, a battle site, close-up relief. Their buildings, walls and streets.') },
  { id: 'names', name: N_('Names'), icon: CaseSensitive, help: N_('Labels, named peaks and how names look on the map.') },
  { id: 'show', name: N_('Display'), icon: Frame, help: N_('Map style, what the map shows, fog of war, all layers, export.') },
];

export const toolDef = (id: ToolId) => ALL_TOOLS.find((d) => d.id === id)!;
