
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
export type TaskId = 'world' | 'relief' | 'water' | 'climate' | 'realms' | 'names' | 'show';

/** The tools of each task, in the order the panel shows them. */
export const TASK_TOOLS: Record<TaskId, ToolId[]> = {
  world: ['area', 'building'],
  relief: ['raise', 'lower', 'ridge', 'smooth', 'flatten'],
  water: ['river', 'lake'],
  climate: ['paint'],
  realms: ['territory', 'border', 'road', 'object'],
  names: ['label', 'peak'],
  show: ['fog'],
};

/** Tools at hand in every task (the rail above the tasks). */
export const UNIVERSAL_TOOLS: ToolId[] = ['select', 'pan', 'erase', 'measure'];

/** The task a tool belongs to; null for the tools at hand everywhere. */
export function taskOf(tool: ToolId): TaskId | null {
  for (const id of Object.keys(TASK_TOOLS) as TaskId[]) if (TASK_TOOLS[id].includes(tool)) return id;
  return null;
}
