import type { DrawnTask, DrawnTool } from './drawn';
import { TERRAIN_TOOLS, type TaskId, type ToolId } from './tools';

/*
 * The light editor: what a phone offers.
 *
 * A phone's screen holds the map and one hand's worth of tools. What asks for a fine hand and a
 * wide view is left to a tablet or a computer: the world's relief brushes, and the inside of a
 * place (its buildings, walls and plots, and the marking out of a place itself). All the rest is
 * here as everywhere: the map is generated, painted, named, drawn on and shown.
 *
 * Only what is OFFERED differs. A map made anywhere opens whole, and what a phone does not offer
 * is still shown, picked, moved and deleted.
 */

/** A world's map on a phone: the tools and the tasks left out. */
export const LIGHT_WORLD: { tools: ToolId[]; tasks: TaskId[] } = { tools: [...TERRAIN_TOOLS, 'area', 'building'], tasks: ['relief'] };

/** A drawn map on a phone. */
export const LIGHT_DRAWN: { tools: DrawnTool[]; tasks: DrawnTask[] } = { tools: ['build'], tasks: [] };

/** A list of tools or tasks as the device offers it: whole, or on a phone without what is left out. */
export function offered<T>(all: readonly T[], leftOut: readonly T[], light: boolean): T[] {
  return light ? all.filter((x) => !leftOut.includes(x)) : [...all];
}
