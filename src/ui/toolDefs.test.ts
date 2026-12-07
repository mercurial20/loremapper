import { describe, expect, it } from 'vitest';
import { TASK_TOOLS, TOOL_KEYS, UNIVERSAL_TOOLS, type TaskId } from '../store/tools';
import { ALL_TOOLS, TASKS } from './toolDefs';

describe('the tools as the panel shows them', () => {
  it('the letter a tool’s button shows takes up that tool', () => {
    for (const def of ALL_TOOLS) expect(TOOL_KEYS[def.key.toLowerCase()], `${def.id}: ${def.key}`).toBe(def.id);
  });

  it('every task on the rail has its tools told, and every tool told has its button', () => {
    expect(TASKS.map((d) => d.id).sort()).toEqual((Object.keys(TASK_TOOLS) as TaskId[]).sort());
    const known = new Set(ALL_TOOLS.map((d) => d.id));
    for (const tool of [...UNIVERSAL_TOOLS, ...Object.values(TASK_TOOLS).flat()]) expect(known.has(tool), tool).toBe(true);
  });
});
