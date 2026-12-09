import { describe, expect, it } from 'vitest';
import { useEditor } from './editorStore';
import { TASK_TOOLS, UNIVERSAL_TOOLS, taskOf, type TaskId, type ToolId } from './tools';

describe('the tasks and their tools', () => {
  it('every tool is at hand everywhere or is of a task; the world has no tools of its own', () => {
    const all: ToolId[] = ['select', 'pan', 'raise', 'lower', 'smooth', 'flatten', 'ridge', 'paint', 'erase', 'river', 'lake', 'road', 'border', 'object', 'label', 'territory', 'fog', 'measure', 'peak', 'area', 'building'];
    for (const tool of all) expect(UNIVERSAL_TOOLS.includes(tool) || taskOf(tool) !== null, tool).toBe(true);
    expect(TASK_TOOLS.world).toEqual([]);
  });

  it('a place and a building are of Places; a road is of the countries, and of Places where that is open', () => {
    expect(taskOf('area')).toBe('places');
    expect(taskOf('building')).toBe('places');
    expect(taskOf('road')).toBe('realms');
    expect(taskOf('road', 'places')).toBe('places');
    expect(taskOf('road', 'realms')).toBe('realms');
    // (an open task that has not the tool does not claim it)
    expect(taskOf('road', 'relief')).toBe('realms');
    expect(taskOf('select', 'places')).toBeNull();
  });
});

describe('taking up a tool and opening a task', () => {
  const at = () => ({ tool: useEditor.getState().tool, task: useEditor.getState().task });
  const open = (task: TaskId) => {
    if (useEditor.getState().task !== task) useEditor.getState().setTask(task);
  };

  it('the road in hand stays in hand when Places is opened from the countries, where Places had no tool of its own yet', () => {
    useEditor.getState().setTool('road');
    expect(at()).toEqual({ tool: 'road', task: 'realms' });
    open('places');
    expect(at()).toEqual({ tool: 'road', task: 'places' });
  });

  it('the road taken up in Places leaves Places open, and Building after it; taken up elsewhere it opens the countries', () => {
    useEditor.getState().setTool('building');
    expect(at()).toEqual({ tool: 'building', task: 'places' });
    useEditor.getState().setTool('road');
    expect(at()).toEqual({ tool: 'road', task: 'places' });
    useEditor.getState().setTool('building');
    expect(at()).toEqual({ tool: 'building', task: 'places' });
    useEditor.getState().setTool('raise');
    expect(at().task).toBe('relief');
    useEditor.getState().setTool('road');
    expect(at()).toEqual({ tool: 'road', task: 'realms' });
  });

  it('the world opened lets go of another task’s tool: it has none of its own', () => {
    useEditor.getState().setTool('raise');
    open('world');
    expect(at()).toEqual({ tool: 'select', task: 'world' });
    // (a tool at hand everywhere stays)
    useEditor.getState().setTool('measure');
    open('relief');
    open('world');
    expect(at().task).toBe('world');
  });
});

describe('what stands in a place, picked with Select or with the Building tool', () => {
  const st = () => useEditor.getState();
  const reset = () => st().set({ tool: 'select', selection: [], buildingPick: [], plot: null, buildingMode: 'buildings', buildingInHand: true, plotInHand: true });

  it('stays picked from Select to the Building tool, which then works on it with nothing in hand', () => {
    reset();
    st().set({ buildingPick: [{ area: 'a', id: 'b1' }] });
    st().setTool('building');
    expect(st().buildingPick).toEqual([{ area: 'a', id: 'b1' }]);
    expect(st().buildingInHand).toBe(false);
    expect(st().buildingMode).toBe('buildings');
    st().setTool('select');
    expect(st().buildingPick).toEqual([{ area: 'a', id: 'b1' }]);
    // (a plot picked: the Building tool is taken up at work on plots)
    reset();
    st().set({ plot: { area: 'a', id: 'p1' } });
    st().setTool('building');
    expect(st().plot).toEqual({ area: 'a', id: 'p1' });
    expect(st().buildingMode).toBe('plots');
    expect(st().plotInHand).toBe(false);
  });

  it('is let go of when another tool is taken up, or a road or a symbol is selected', () => {
    reset();
    st().set({ buildingPick: [{ area: 'a', id: 'b1' }] });
    st().setTool('road');
    expect(st().buildingPick).toEqual([]);
    reset();
    st().set({ plot: { area: 'a', id: 'p1' } });
    st().select([{ kind: 'path', id: 'r1' }]);
    expect(st().plot).toBeNull();
    expect(st().selection).toEqual([{ kind: 'path', id: 'r1' }]);
    reset();
  });
});
