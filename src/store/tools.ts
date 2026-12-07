
/*
 * The editor's tools: which there are, and the tasks they belong to.
 */

export type ToolId =
  | 'select'
  | 'pan'
  | 'raise'
  | 'lower'
  | 'smooth'
  | 'flatten'
  | 'ridge'
  | 'paint'
  | 'erase'
  | 'river'
  | 'lake'
  | 'road'
  | 'border'
  | 'object'
  | 'label'
  | 'territory'
  | 'fog'
  | 'measure'
  | 'peak'
  | 'area'
  | 'building';

export type BrushGroup = 'terrain' | 'paint' | 'fog' | 'erase' | 'water';

export const TERRAIN_TOOLS: ToolId[] = ['raise', 'lower', 'smooth', 'flatten', 'ridge'];

/** What the user is working on; the left panel holds that task's tools, their settings and its layers. */
export type TaskId = 'world' | 'relief' | 'water' | 'climate' | 'realms' | 'places' | 'names' | 'show';

/**
 * The tools of each task, in the order the panel shows them. The world has none of its own: it
 * is generated, measured and looked at. A tool may be of two tasks (the road: of the countries,
 * and of the places, where a town's streets are drawn in turn with its buildings).
 */
export const TASK_TOOLS: Record<TaskId, ToolId[]> = {
  world: [],
  relief: ['raise', 'lower', 'ridge', 'smooth', 'flatten'],
  water: ['river', 'lake'],
  climate: ['paint'],
  realms: ['territory', 'border', 'road', 'object'],
  places: ['area', 'building', 'road'],
  names: ['label', 'peak'],
  show: ['fog'],
};

/** Tools at hand in every task (the rail above the tasks). */
export const UNIVERSAL_TOOLS: ToolId[] = ['select', 'pan', 'erase', 'measure'];

/**
 * The task a tool belongs to; null for the tools at hand everywhere. A tool of two tasks is of
 * the open one (`open`) where that has it, so taking it up there does not change the task; else
 * of the first that has it.
 */
export function taskOf(tool: ToolId, open?: TaskId): TaskId | null {
  if (open && TASK_TOOLS[open].includes(tool)) return open;
  for (const id of Object.keys(TASK_TOOLS) as TaskId[]) if (TASK_TOOLS[id].includes(tool)) return id;
  return null;
}

/** The letter of each tool (the same letters the tools' buttons show: see ui/toolDefs.ts, held to these by a test). Select answers to I as well.. */
export const TOOL_KEYS: Record<string, ToolId> = {
  v: 'select',
  h: 'pan',
  r: 'raise',
  l: 'lower',
  s: 'smooth',
  f: 'flatten',
  m: 'ridge',
  b: 'paint',
  e: 'erase',
  w: 'river',
  k: 'lake',
  d: 'road',
  n: 'border',
  o: 'object',
  t: 'label',
  g: 'territory',
  x: 'fog',
  i: 'select',
  u: 'measure',
  p: 'peak',
  a: 'area',
  j: 'building',
};
