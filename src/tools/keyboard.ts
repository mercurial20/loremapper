import { track } from '../analytics';
import { removePlot } from '../editor/buildings';
import { duplicatePicked, nudgePicked, removePicked, turnInHand } from '../editor/buildingPick';
import { clamp } from '../core/math';
import { BIOMES } from '../core/planet';
import { clampRadius } from '../editor/brushSize';
import { deleteRefs, duplicateRefs, moveRefs, reorderObjects } from '../editor/commands';
import { editor } from '../editor/Editor';
import { deleteSource } from '../editor/sources';
import { history } from '../model/history';
import { ICON_SHARE_MAX, ICON_SHARE_MIN } from '../model/names';
import { dropPreview } from '../editor/village';
import { useDoc } from '../store/docStore';
import { brushGroupOf, togglePanel, useEditor } from '../store/editorStore';
import { TOOL_KEYS } from '../store/tools';
import type { AreaTool } from './areaTool';
import type { DrawTool } from './drawTool';
import type { MeasureTool } from './measureTool';
import type { PointerLook } from './pointerLook';
import type { Session } from './session';
import { t } from '../i18n';
import { keyOf } from './keyOf';

function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  if (!t) return false;
  return t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT';
}

/** The keys: shortcuts of the editor, of the draft being drawn and of the brushes, and the tools' letters. */
export function keyboard(s: Session, look: PointerLook, draw: DrawTool, measure: MeasureTool, area: AreaTool, building: { endWall(): boolean }) {
  /** Space held: the pointer pans. */
  function holdSpace(e: KeyboardEvent) {
    if (!s.spaceDown) {
      s.spaceDown = true;
      look.updateCursorStyle();
      look.updateBrushCursor();
    }
    e.preventDefault();
  }

  /** With Ctrl or Cmd: undo and redo, save, duplicate, select all, fit the view, the order of symbols. */
  function shortcut(e: KeyboardEvent, st: ReturnType<typeof useEditor.getState>, k: string) {
    const lk = k.toLowerCase();
    if (lk === 'z') {
      e.preventDefault();
      if (e.shiftKey) history.redo();
      else history.undo();
    } else if (lk === 'y') {
      e.preventDefault();
      history.redo();
    } else if (lk === 's') {
      e.preventDefault();
      st.set({ saveStatus: 'pending' });
      void editor.saveNow();
    } else if (lk === 'd') {
      e.preventDefault();
      // (the buildings picked, with the Building tool or Select, are made again beside themselves)
      if (st.buildingPick.length && (st.tool === 'select' || (st.tool === 'building' && st.buildingMode === 'buildings'))) {
        if (duplicatePicked()) track('building_edit', { action: 'duplicate' });
        else st.notify(t('No room beside them for a copy: move them, or clear the ground on one side.'), 'error');
      } else duplicateRefs(st.selection, 12 / editor.zoom);
    } else if (lk === 'a' && st.tool === 'select') {
      e.preventDefault();
      const doc = useDoc.getState().doc;
      st.select([
        ...Object.values(doc.objects).filter((o) => !o.hidden).map((o) => ({ kind: 'object' as const, id: o.id })),
        ...Object.values(doc.labels).filter((l) => !l.hidden).map((l) => ({ kind: 'label' as const, id: l.id })),
      ]);
    } else if (k === '0') {
      e.preventDefault();
      editor.renderer?.camera.fitWorld();
      editor.renderer?.viewChanged();
    } else if (k === ']' || k === '[') {
      e.preventDefault();
      const ids = st.selection.filter((r) => r.kind === 'object').map((r) => r.id);
      if (ids.length) reorderObjects(ids, k === ']' ? (e.shiftKey ? 'front' : 'forward') : e.shiftKey ? 'back' : 'backward');
    }
  }

  /** Escape lets go of what is in hand, the nearest first: placing the picture, a draft, a measurement, a detail area, the selection. */
  function escape(st: ReturnType<typeof useEditor.getState>) {
    if (st.referenceEdit) {
      st.set({ referenceEdit: false });
      return;
    }
    // (a settlement's site being chosen: the choosing is given up)
    if (st.sitePick) {
      st.set({ sitePick: null });
      return;
    }
    // (a settlement's plan shown and not built: it is given up)
    if (st.planPreview) {
      track('settlement_plan', { action: 'cancel' });
      dropPreview();
      return;
    }
    if (st.tool === 'area') area.cancel();
    // (the Building tool: a wall being laid is done; else the building picked is let go of first, then what is in hand)
    if (st.tool === 'building' && building.endWall()) return;
    // (Select too lets go of the buildings or the plot it picked)
    if ((st.tool === 'building' || st.tool === 'select') && st.plot) {
      st.set({ plot: null });
      return;
    }
    if ((st.tool === 'building' || st.tool === 'select') && st.buildingPick.length) {
      st.set({ buildingPick: [] });
      return;
    }
    // (then what is in hand is put down: a click picks, and places nothing)
    if (st.tool === 'building' && st.buildingMode === 'buildings' && st.buildingInHand) {
      st.set({ buildingInHand: false });
      return;
    }
    if (st.tool === 'building' && st.buildingMode === 'plots' && st.plotInHand) {
      st.set({ plotInHand: false });
      return;
    }
    if (draw.draft) draw.cancelDraft();
    else if (s.tool === 'measure') measure.clearMeasure();
    // (working inside a detail area: Esc leaves it, once nothing is selected)
    else if (st.insideArea && !st.selection.length) st.set({ insideArea: null });
    else st.deselect();
  }

  /** Enter ends the line being drawn or measured. */
  function enter() {
    if (s.tool === 'building' && building.endWall()) return;
    if (draw.draft) draw.finishDraft();
    else if (s.tool === 'measure') {
      measure.finish();
    }
  }

  /** Delete takes away the draft's last point, or the selection, or the source being edited. */
  /** The line being drawn loses its last point; false: no line is being drawn. */
  function shorten(): boolean {
    if (!draw.draft) return false;
    draw.draft.points.pop();
    draw.draft.on.pop();
    if (!draw.draft.points.length) draw.cancelDraft();
    else draw.showDraft(draw.draft.points, null);
    return true;
  }

  function remove(e: KeyboardEvent, st: ReturnType<typeof useEditor.getState>) {
    if (shorten()) {
      // (the line's last point went)
    } else if (st.selection.length) deleteRefs(st.selection);
    // the Building tool or Select: the plot or the buildings picked go
    else if ((st.tool === 'building' || st.tool === 'select') && st.plot) removePlot(st.plot.area, st.plot.id);
    else if ((st.tool === 'building' || st.tool === 'select') && st.buildingPick.length) {
      if (st.buildingPick.length > 1) track('building_edit', { action: 'group_remove' });
      removePicked();
    }
    // placing sources: the source being edited goes, with its rivers and lakes
    else if (st.tool === 'river' && st.riverMode === 'source' && st.activeSource) deleteSource(st.activeSource);
    e.preventDefault();
  }

  /** The arrows nudge the selection (Shift: by ten). */
  function nudge(e: KeyboardEvent, st: ReturnType<typeof useEditor.getState>, k: string) {
    const step = (e.shiftKey ? 10 : 1) / editor.zoom;
    const dx = k === 'ArrowLeft' ? -step : k === 'ArrowRight' ? step : 0;
    const dy = k === 'ArrowUp' ? -step : k === 'ArrowDown' ? step : 0;
    moveRefs(
      st.selection.filter((r) => r.kind !== 'peak'),
      dx,
      dy,
      undefined,
      'nudge',
    );
    e.preventDefault();
  }

  /** The brackets size the brush (Shift: its strength) or the symbol about to be placed. */
  function resize(e: KeyboardEvent, st: ReturnType<typeof useEditor.getState>, k: string) {
    const up = k === ']' || k === '}';
    const g = brushGroupOf(st.tool);
    if (g) {
      const b = st.brushes[g];
      if (e.shiftKey) st.setBrush(g, { strength: clamp(b.strength + (up ? 0.05 : -0.05), 0.01, 1) });
      else st.setBrush(g, { radiusKm: clampRadius(b.radiusKm * (up ? 1.15 : 1 / 1.15), g) });
    } else if (st.tool === 'object') {
      st.set({ stamp: { ...st.stamp, share: clamp(st.stamp.share * (up ? 1.15 : 1 / 1.15), ICON_SHARE_MIN, ICON_SHARE_MAX) } });
      look.updateStampPreview();
      editor.requestRender();
    }
  }

  /**
   * The Building tool's keys that turn what is in hand: the comma and the full stop by 15 degrees
   * (Shift: by 5), R by a quarter (Shift: back). Told by the key's place on the board, so they
   * are the same keys whatever letters the board types. True: the key was one of them.
   */
  function turnKey(e: KeyboardEvent): boolean {
    const deg = e.code === 'Comma' ? -(e.shiftKey ? 5 : 15) : e.code === 'Period' ? (e.shiftKey ? 5 : 15) : e.code === 'KeyR' ? (e.shiftKey ? -90 : 90) : 0;
    if (!deg) return false;
    turnInHand((deg * Math.PI) / 180);
    e.preventDefault();
    return true;
  }

  /** A digit picks the biome to paint. */
  function pickBiome(st: ReturnType<typeof useEditor.getState>, k: string) {
    st.set({ biome: Number(k) - 1 });
    st.notify(t('Biome: {name}', { name: t(BIOMES[Number(k) - 1].name) }));
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (isTyping(e) || e.defaultPrevented) return;
    const k = keyOf(e);
    if (k === '\\' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      togglePanel();
      return;
    }
    // the viewer has no editing shortcuts; Escape still clears what is shown
    if (useEditor.getState().readOnly) {
      if (e.key === 'Escape') {
        if (useEditor.getState().placeView3D) useEditor.getState().set({ placeView3D: false });
        else useEditor.getState().deselect();
      }
      return;
    }
    // 3D place view shortcuts: V (Orbit/Walk), B/J (toggle 3D Building mode), Undo/Redo/Save,
    // and building rotation / duplicate / delete when placing buildings in 3D.
    if (useEditor.getState().placeView3D) {
      const st3 = useEditor.getState();
      const mod3 = e.metaKey || e.ctrlKey;
      const building3D = st3.tool === 'building' && st3.buildingMode === 'buildings';
      if (mod3) {
        const lk = e.key.toLowerCase();
        if (lk === 'z') {
          e.preventDefault();
          if (e.shiftKey) history.redo();
          else history.undo();
        } else if (lk === 'y') {
          e.preventDefault();
          history.redo();
        } else if (lk === 's') {
          e.preventDefault();
          st3.set({ saveStatus: 'pending' });
          void editor.saveNow();
        } else if (lk === 'd' && building3D && st3.buildingPick.length) {
          e.preventDefault();
          if (duplicatePicked()) track('building_edit', { action: 'duplicate' });
          else st3.notify(t('No room beside them for a copy: move them, or clear the ground on one side.'), 'error');
        }
        return;
      }
      if (e.key === 'Escape') {
        if (st3.buildingPick.length) st3.set({ buildingPick: [] });
        else if (building3D && st3.buildingInHand) st3.set({ buildingInHand: false });
        else if (st3.tool === 'building') st3.setTool('select');
        else st3.set({ placeView3D: false });
        e.preventDefault();
      } else if (e.code === 'KeyV' && !e.altKey) {
        // (V goes round the three cameras: orbit, walk, flight)
        st3.set({ place3DMode: st3.place3DMode === 'orbit' ? 'walk' : st3.place3DMode === 'walk' ? 'fly' : 'orbit' });
        e.preventDefault();
      } else if ((e.code === 'KeyB' || e.code === 'KeyJ') && !e.altKey) {
        if (building3D) {
          st3.setTool('select');
        } else {
          st3.setTool('building');
          st3.set({ task: 'places', taskPanelOpen: true, buildingMode: 'buildings', buildingInHand: true, buildingPick: [] });
        }
        e.preventDefault();
      } else if (building3D && (e.key === 'Delete' || e.key === 'Backspace') && st3.buildingPick.length) {
        if (st3.buildingPick.length > 1) track('building_edit', { action: 'group_remove' });
        removePicked();
        e.preventDefault();
      } else if (building3D && turnKey(e)) {
        return;
      }
      return;
    }
    s.shift = e.shiftKey;
    s.alt = e.altKey;
    const st = useEditor.getState();
    const mod = e.metaKey || e.ctrlKey;
    if (k === ' ') return holdSpace(e);
    if (mod) return shortcut(e, st, k);
    if (k === 'Escape') return escape(st);
    if (k === 'Enter') return enter();
    if (k === 'Delete' || k === 'Backspace') return remove(e, st);
    if (k.startsWith('Arrow') && st.selection.length) return nudge(e, st, k);
    // (the Building tool or Select: the arrows move the buildings picked by a metre, with Shift by ten)
    if (k.startsWith('Arrow') && st.buildingPick.length && (st.tool === 'select' || (st.tool === 'building' && st.buildingMode === 'buildings'))) {
      const m = e.shiftKey ? 10 : 1;
      nudgePicked(k === 'ArrowLeft' ? -m : k === 'ArrowRight' ? m : 0, k === 'ArrowUp' ? -m : k === 'ArrowDown' ? m : 0);
      e.preventDefault();
      return;
    }
    if (k === '[' || k === ']' || k === '{' || k === '}') return resize(e, st, k);
    if (st.tool === 'paint' && /^[1-8]$/.test(k)) return pickBiome(st, k);
    if ((st.tool === 'building' || (st.tool === 'select' && (st.buildingPick.length || st.plot))) && turnKey(e)) return;
    const tool = TOOL_KEYS[k.toLowerCase()];
    if (tool && !e.altKey) {
      st.setTool(tool);
      return;
    }
    if (k === '?') st.set({ dialog: 'shortcuts' });
  };

  const onKeyUp = (e: KeyboardEvent) => {
    s.shift = e.shiftKey;
    s.alt = e.altKey;
    if (e.key === ' ') {
      s.spaceDown = false;
      look.updateCursorStyle();
      look.updateBrushCursor();
    }
    if (e.key === 'Shift' || e.key === 'Alt') look.updateBrushCursor();
  };

  /** The keys of a line being drawn or a distance measured, for the buttons that stand for them where there is no keyboard. */
  const draft = { finish: enter, shorten, cancel: () => escape(useEditor.getState()) };

  return { onKeyDown, onKeyUp, draft };
}
