import { useEffect } from 'react';
import { useDrawn } from '../store/drawn';
import { useEditor } from '../store/editorStore';
import { LIGHT_DRAWN, LIGHT_WORLD } from '../store/light';
import { useDevice } from './useDevice';

/*
 * A phone has the light editor (store/light.ts). When the screen becomes a phone's (the page
 * opened on one, a fold closed, a window drawn narrow), a tool or a task it does not offer is put
 * down, and the panel is folded away so the map is seen first: it takes half of such a screen.
 * A screen that becomes wide again gets nothing back by itself: the tools are there to be taken.
 */

/** A world's map. */
export function useLightWorld() {
  const light = useDevice().size === 'narrow';
  useEffect(() => {
    if (!light) return;
    const s = useEditor.getState();
    if (LIGHT_WORLD.tools.includes(s.tool)) s.setTool('select');
    useEditor.getState().set({ taskPanelOpen: false, ...(LIGHT_WORLD.tasks.includes(s.task) ? { task: 'world' as const } : {}) });
  }, [light]);
}

/** A drawn map. */
export function useLightDrawn() {
  const light = useDevice().size === 'narrow';
  useEffect(() => {
    if (!light) return;
    const s = useDrawn.getState();
    if (LIGHT_DRAWN.tools.includes(s.tool)) s.setTool('select');
    useDrawn.getState().set({ panelOpen: false, ...(LIGHT_DRAWN.tasks.includes(s.task) ? { task: 'world' as const } : {}) });
  }, [light]);
}
