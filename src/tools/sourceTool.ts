import { editor } from '../editor/Editor';
import { addSource, deleteSource, previewSource, sourceAt, updateSource } from '../editor/sources';
import type { Vec2 } from '../model/types';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import { layerLocked } from './brushTool';
import { SOURCE_HIT_PX } from './reach';
import type { Session } from './session';

/** A press while placing sources: on a source (`id`) it drags it; elsewhere a click places one. */
interface SourceDrag {
  id: string | null;
  at: Vec2;
  startScreen: Vec2;
  moved: boolean;
}

/** The River tool placing sources of water: a click puts one down, a drag moves one, and where its water would go is shown ahead. */
export function sourceTool(s: Session) {
  let previewTimer = 0;
  let previewAt = 0;

  function down(e: PointerEvent, x: number, y: number) {
    const id = sourceAt([x, y], SOURCE_HIT_PX / editor.zoom);
    // Alt-click: away with it
    if (id && e.altKey) {
      deleteSource(id);
      return;
    }
    const d: SourceDrag = { id, at: [x, y], startScreen: [e.clientX, e.clientY], moved: false };
    s.drag = {
      kind: 'source',
      move(e, x, y) {
        if (Math.hypot(e.clientX - d.startScreen[0], e.clientY - d.startScreen[1]) > 4) d.moved = true;
        d.at = [x, y];
        // a source being dragged shows where it goes, and where its water would go from there
        if (d.id && d.moved) {
          syncSources({ id: d.id, at: d.at });
          schedulePreview(x, y, d.id);
        }
      },
      end: () => void endSource(d),
    };
  }

  /** The free pointer: where the water of a source here would go. */
  function hover(x: number, y: number) {
    if (s.tool === 'river' && useEditor.getState().riverMode === 'source') schedulePreview(x, y);
  }

  /**
   * Show where the water of a source at (x, y) would go: soon after the pointer rests (or, for a
   * source being moved, every few frames). `self`: the source being moved.
   */
  function schedulePreview(x: number, y: number, self?: string) {
    clearTimeout(previewTimer);
    const run = () => {
      previewAt = performance.now();
      const st = useEditor.getState();
      if (st.tool !== 'river' || st.riverMode !== 'source' || !editor.model) return;
      const moved = self ? useDoc.getState().doc.sources[self] : undefined;
      // over a source already there: it shows its own water
      if (!self && sourceAt([x, y], SOURCE_HIT_PX / editor.zoom)) return clearPreview();
      const p = previewSource([x, y], moved?.q ?? st.sourceQ, moved?.aridity ?? null, self);
      if (!p) return clearPreview();
      const geo = editor.model.geo;
      const W = editor.model.W;
      s.overlay().set({ waterPreview: { lines: p.lines, lakes: p.lakes.map((k) => [x + geo.deltaX(x, k % W), Math.floor(k / W)] as Vec2) } });
      editor.requestRender();
    };
    // while dragging, as often as it keeps up; at rest, once the pointer stops
    if (self && performance.now() - previewAt > 70) run();
    else previewTimer = window.setTimeout(run, self ? 70 : 110);
  }

  function clearPreview() {
    clearTimeout(previewTimer);
    const o = editor.layers?.overlay;
    if (!o?.state.waterPreview) return;
    o.set({ waterPreview: null });
    editor.requestRender();
  }

  /** A source placed (a click), picked (a click on it) or moved (dragged). */
  async function endSource(d: SourceDrag) {
    clearPreview();
    const st = useEditor.getState();
    if (d.id) {
      const model = editor.model;
      if (d.moved) await updateSource(d.id, { at: d.at });
      if (editor.model !== model || !useDoc.getState().doc.sources[d.id]) return;
      st.set({ activeSource: d.id });
      syncSources();
      return;
    }
    if (d.moved || layerLocked('river')) return;
    const id = await addSource(d.at, st.sourceQ);
    if (id) st.set({ activeSource: id });
  }

  /**
   * Show the water sources: all of them while placing sources, or the source of the selected
   * river. `drag` is a source being moved.
   */
  function syncSources(drag?: { id: string; at: Vec2 }) {
    if (!editor.layers) return;
    const st = useEditor.getState();
    const doc = useDoc.getState().doc;
    let list = Object.values(doc.sources);
    if (!(st.tool === 'river' && st.riverMode === 'source')) {
      const from = new Set(st.selection.map((r) => (r.kind === 'path' ? doc.paths[r.id]?.source : undefined)).filter(Boolean));
      list = list.filter((s) => from.has(s.id));
    }
    const sources = list.length ? list.map((s) => ({ at: drag?.id === s.id ? drag.at : s.at, active: s.id === st.activeSource || s.id === drag?.id })) : null;
    s.overlay().set({ sources });
    editor.requestRender();
  }

  return { down, hover, clearPreview, syncSources };
}

export type SourceTool = ReturnType<typeof sourceTool>;
