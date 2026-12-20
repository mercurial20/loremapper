import { track } from '../analytics';
import { clampRadius, fitBrushToView } from '../editor/brushSize';
import { editor } from '../editor/Editor';
import { addOutline, pickSite, previewSettlement } from '../editor/village';
import { useDoc } from '../store/docStore';
import { useHeld } from '../store/held';
import { brushGroupOf, useEditor } from '../store/editorStore';
import type { ToolId } from '../store/tools';
import { useViewInfo } from '../store/viewInfo';
import { areaTool } from './areaTool';
import { buildingTool } from './buildingTool';
import { brushTool, layerLocked } from './brushTool';
import { withHeld } from './heldKeys';
import { drawTool } from './drawTool';
import { fingers, type Fingers } from './fingers';
import { keyboard } from './keyboard';
import { labelTool } from './labelTool';
import { lakeTool } from './lakeTool';
import { measureTool } from './measureTool';
import { objectTool } from './objectTool';
import { panning } from './pan';
import { peakTool } from './peakTool';
import { pointerLook } from './pointerLook';
import { projectedView } from './projectedView';
import { referenceTool } from './referenceTool';
import { selectTool } from './selectTool';
import { Session } from './session';
import { sourceTool } from './sourceTool';
import { viewerInput } from './viewerInput';
import { i18n } from '../i18n';

/**
 * Translates pointer and keyboard input on the map canvas into edits for whichever tool is active.
 * It does none of the editing itself: it makes the tools, each with the session they share, and
 * routes every event to the one it is for (the modules are listed in session.ts).
 */
function toolController() {
  const s = new Session();
  const area = areaTool(s);
  const building = buildingTool(s);
  const look = pointerLook(s, area);
  const projected = projectedView(s, look);
  const viewer = viewerInput(s, projected);
  const lake = lakeTool();
  const brush = brushTool(s, lake);
  const select = selectTool(s, look, building);
  const object = objectTool(s);
  const source = sourceTool(s);
  const draw = drawTool(s, source);
  const label = labelTool(s, select);
  const peak = peakTool(s);
  const measure = measureTool(s);
  const reference = referenceTool(s);
  const keys = keyboard(s, look, draw, measure, area, building);

  /** What a press of the main button does, by the tool in hand (the brushes apart: theirs begins a stroke). */
  const PRESS: Partial<Record<ToolId, (e: PointerEvent, x: number, y: number) => void>> = {
    select: (e, x, y) => select.selectDown(e, x, y),
    object: (_e, x, y) => object.down(x, y),
    river: draw.down,
    road: draw.down,
    border: draw.down,
    territory: draw.down,
    ridge: draw.down,
    lake: (_e, x, y) => lake.lakeClick(x, y, s.shift || s.alt),
    label: (_e, x, y) => label.labelDown(x, y),
    measure: (_e, x, y) => measure.measureClick(x, y),
    peak: (e, x, y) => peak.peakClick(x, y, e.altKey),
    area: (e, x, y) => area.down(x, y, e.clientX, e.clientY),
    building: (e, x, y) => building.down(e, x, y),
  };

  /** Who watches the pointer while nothing is held, in this order. */
  const HOVER = [select.hover, draw.hover, source.hover, measure.hover, building.hover];

  let unFrame: (() => void) | null = null;
  let keyboardInstalled = false;
  /** Fingers on the map (fingers.ts): made with the canvas they are on. */
  let touch: Fingers | null = null;

  function attach(canvas: HTMLCanvasElement) {
    detach();
    s.canvas = canvas;
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('pointerleave', onLeave);
    canvas.addEventListener('pointerenter', onEnter);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('dblclick', onDblClick);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    unFrame = editor.renderer!.onFrame(onFrame);
    look.updateCursorStyle();
    touch = fingers(canvas, {
      drags,
      press: (e) => pressed(withHeld(e)),
      move: (e) => moved(withHeld(e)),
      // (a finger lifted is nowhere: no line runs on to where it was, no brush stands there)
      release(e) {
        released(withHeld(e));
        onLeave();
      },
      // (what the tool had begun is ended where it stands: a stroke keeps what it painted, and Undo takes it back)
      giveUp: (e) => released(withHeld(e)),
      pan(dx, dy) {
        editor.renderer!.camera.pan(dx, dy);
        editor.renderer!.viewChanged();
      },
      zoom(k, sx, sy) {
        editor.renderer!.camera.zoomAt(sx, sy, k, false);
        editor.renderer!.viewChanged();
      },
      two: () => track('touch', { action: 'two_fingers' }),
    });
  }

  function detach() {
    const c = s.canvas;
    if (!c) return;
    c.removeEventListener('pointerdown', onDown);
    c.removeEventListener('pointermove', onMove);
    c.removeEventListener('pointerup', onUp);
    c.removeEventListener('pointercancel', onUp);
    c.removeEventListener('pointerleave', onLeave);
    c.removeEventListener('pointerenter', onEnter);
    c.removeEventListener('wheel', onWheel);
    c.removeEventListener('dblclick', onDblClick);
    unFrame?.();
    s.canvas = null;
    s.drag = null;
    touch = null;
  }

  function installKeyboard() {
    if (keyboardInstalled) return;
    keyboardInstalled = true;
    window.addEventListener('keydown', keys.onKeyDown);
    window.addEventListener('keyup', keys.onKeyUp);
    window.addEventListener('blur', () => {
      s.spaceDown = s.shift = s.alt = false;
      look.updateCursorStyle();
    });
    useEditor.subscribe((now, was) => {
      if (now.tool !== was.tool) onToolChanged(was.tool);
      // (a brush taken up is sized to the view: its ring is on the screen, see brushSize.ts)
      if (now.tool !== was.tool || now.riverMode !== was.riverMode || now.lakeMode !== was.lakeMode || now.rangeMode !== was.rangeMode || now.insideArea !== was.insideArea) fitBrushToView();
      if (now.brushes !== was.brushes || now.tool !== was.tool || now.biome !== was.biome || now.fogMode !== was.fogMode) look.updateBrushCursor();
    });
    useViewInfo.subscribe((now, was) => {
      if (now.zoom !== was.zoom || now.viewW !== was.viewW || now.viewH !== was.viewH) fitBrushToView();
    });
  }

  function onToolChanged(prev: ToolId) {
    if (draw.draft && draw.draft.tool === prev) draw.finishDraft();
    if (prev === 'measure' && s.tool !== 'measure') measure.clearMeasure();
    if (prev === 'area' && s.tool !== 'area') area.cancel();
    draw.leave();
    s.overlay().set({ hover: null });
    look.updateCursorStyle();
    // (the keys lit on a touch screen are the tool's: another tool begins with none held)
    useHeld.getState().clear();
  }

  // ------------------------------------------------------------ pointer events

  const onEnter = () => {
    s.pointer.inside = true;
  };

  const onLeave = () => {
    source.clearPreview();
    building.leave();
    draw.leave();
    s.pointer.inside = false;
    s.overlay()?.set({ brush: null, stampPreview: null, hover: null, areaDraft: null });
    useEditor.getState().set({ cursor: null });
    editor.requestRender();
  };

  const onDown = (e: PointerEvent) => {
    if (!editor.renderer || !editor.model) return;
    // keep focus where the UI put it (e.g. a new label's text box) and avoid text selection
    e.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur?.();
    try {
      s.canvas!.setPointerCapture(e.pointerId);
    } catch {
      // (a pointer the browser has already let go of cannot be held: its moves still come while it is over the map)
    }
    if (useEditor.getState().readOnly) {
      viewer.viewerDown(e);
      return;
    }
    if (editor.projView) {
      projected.down(e);
      return;
    }
    // (a finger's press is the tool's only once it is plain that it is not the first of two: see fingers.ts)
    if (touch?.pointerDown(e)) return;
    pressed(withHeld(e));
  };

  /**
   * Whether a finger dragged from a press works the tool in hand, or moves the map. A distance is
   * measured by taps; Select drags only what it already holds, or with one of its keys lit on the
   * screen (a frame, adding to what is picked).
   */
  const drags = (e: PointerEvent): boolean => {
    const tool = useEditor.getState().tool;
    if (tool === 'measure') return false;
    if (tool !== 'select' || useEditor.getState().sitePick) return true;
    const held = useHeld.getState();
    if (held.shift || held.ctrl || held.alt) return true;
    const [x, y] = s.world(e);
    return select.holds(x, y);
  };

  /** The main press, as a mouse makes it: the tool in hand begins what it does. */
  const pressed = (e: PointerEvent) => {
    s.shift = e.shiftKey;
    s.alt = e.altKey;
    const [x, y] = s.world(e);
    s.pointer = { ...s.pointer, x, y, inside: true };
    // (a settlement's site is being chosen: this click chooses it, whatever tool is in hand)
    const pick = useEditor.getState().sitePick;
    if (e.button === 0 && pick?.draw) {
      // (or its ground is being drawn: this stroke, closed, is an outline of it)
      const stroke: [number, number][] = [[x, y]];
      s.drag = {
        kind: 'ground',
        move(_e, mx, my) {
          stroke.push([mx, my]);
          editor.layers?.sitePick.stroke(stroke, pick.draw!.kind);
        },
        end() {
          editor.layers?.sitePick.stroke(null);
          addOutline(stroke);
        },
      };
      return;
    }
    if (e.button === 0 && pick) {
      void pickSite(x, y);
      return;
    }
    // (a settlement's plan is shown: a click elsewhere in its place asks for a plan there instead)
    const shown = useEditor.getState().planPreview;
    if (e.button === 0 && shown) {
      const a = useDoc.getState().doc.areas[shown.area];
      // (one whose built ground was drawn stands where that was drawn: a click moves nothing; with its fields alone drawn, it is planned at the click, the fields as drawn)
      if (a && x >= a.x && y >= a.y && x <= a.x + a.w && y <= a.y + a.h && !shown.drawn?.built.length) {
        track('settlement_plan', { action: 'site_own' });
        void previewSettlement(shown.area, shown.what, [x, y], 0, shown.drawn);
      }
      return;
    }
    if (e.button === 1 || e.button === 2 || s.tool === 'pan') {
      if (e.button === 0) track('tool_used', { tool: s.tool });
      s.drag = panning(s, e);
      look.updateCursorStyle();
      return;
    }
    if (e.button !== 0) return;
    const tool = s.tool;
    const st = useEditor.getState();
    track('tool_used', { tool });
    if (st.referenceEdit) {
      reference.referenceDown(x, y);
      return;
    }
    const group = brushGroupOf(tool);
    if (group) {
      if (layerLocked(tool)) return;
      brush.beginStroke(tool, x, y);
      return;
    }
    // (a river or a road is not drawn on a locked layer)
    if ((tool === 'river' || tool === 'lake' || tool === 'road') && layerLocked(tool)) return;
    PRESS[tool]?.(e, x, y);
  };

  const onMove = (e: PointerEvent) => {
    if (!editor.renderer || !editor.model) return;
    if (useEditor.getState().readOnly && viewer.has(e.pointerId)) {
      viewer.viewerMove(e);
      return;
    }
    if (editor.projView) {
      projected.projectedMove(e);
      return;
    }
    if (touch?.pointerMove(e)) return;
    moved(withHeld(e));
  };

  const moved = (e: PointerEvent) => {
    s.shift = e.shiftKey;
    s.alt = e.altKey;
    const r = s.canvas!.getBoundingClientRect();
    const [x, y] = s.world(e);
    s.pointer = { sx: e.clientX - r.left, sy: e.clientY - r.top, x, y, inside: true };
    look.updateCursorInfo();
    const d = s.drag;
    if (d) d.move?.(e, x, y);
    else for (const watch of HOVER) watch(x, y);
    if (s.tool === 'area' && d?.kind !== 'pan') {
      area.move(x, y, e.clientX, e.clientY);
      look.updateCursorStyle();
    }
    look.updateBrushCursor();
  };

  const onUp = (e: PointerEvent) => {
    if (s.canvas?.hasPointerCapture(e.pointerId)) s.canvas.releasePointerCapture(e.pointerId);
    if (useEditor.getState().readOnly) {
      viewer.viewerUp(e);
      return;
    }
    if (editor.projView) {
      projected.up(e);
      return;
    }
    if (touch?.pointerUp(e)) return;
    released(withHeld(e));
  };

  const released = (e: PointerEvent) => {
    const d = s.drag;
    s.drag = null;
    if (!d && s.tool === 'area' && editor.model) {
      const [x, y] = s.world(e);
      area.up(x, y);
    }
    if (!d || !editor.model) {
      look.updateCursorStyle();
      return;
    }
    d.end?.(e);
    look.updateCursorStyle();
  };

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const r = editor.renderer;
    if (!r) return;
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    if (editor.projView) {
      const rect = s.canvas!.getBoundingClientRect();
      editor.projView.zoomAt(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-e.deltaY * unit * (e.ctrlKey ? 0.012 : 0.0018)));
      return;
    }
    const dy = e.deltaY * unit;
    if (e.altKey && s.tool === 'area') {
      area.wheel(dy);
      area.move(s.pointer.x, s.pointer.y, s.pointer.sx, s.pointer.sy);
      return;
    }
    // (the Building tool: Shift + the wheel turns what is in hand. A wheel with Shift held tells its travel sideways in some browsers)
    if (e.shiftKey && s.tool === 'building') {
      building.wheel(Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? dy : e.deltaX * unit);
      return;
    }
    if (e.altKey && brushGroupOf(s.tool)) {
      const g = brushGroupOf(s.tool)!;
      const b = useEditor.getState().brushes[g];
      useEditor.getState().setBrush(g, { radiusKm: clampRadius(b.radiusKm * Math.exp(-dy * 0.002), g) });
      return;
    }
    const rect = s.canvas!.getBoundingClientRect();
    if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 0.5 && Math.abs(e.deltaX) > 1) {
      r.camera.pan(-e.deltaX * unit, 0);
      r.viewChanged();
      return;
    }
    const k = e.ctrlKey ? 0.012 : 0.0018;
    r.camera.zoomAt(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-dy * k));
    r.requestRender();
  };

  const onDblClick = (e: MouseEvent) => {
    if (editor.projView) return;
    const [x, y] = s.world(e);
    const tool = s.tool;
    if (draw.dblclick()) return;
    if (tool === 'measure') {
      measure.finish();
      return;
    }
    if (tool === 'select') select.dblclick(x, y);
  };

  // (a brush held still goes on painting)
  const onFrame = (): boolean => s.drag?.frame?.() ?? false;

  return {
    attach,
    detach,
    installKeyboard,
    clearPreview: source.clearPreview,
    syncSources: source.syncSources,
    syncCrests: draw.syncCrests,
    /** Update the pointer's look (e.g. when placing the tracing picture starts or ends). */
    refreshCursor: look.updateCursorStyle,
    /** Re-label the measurement (e.g. after the display units changed). */
    refreshMeasure: measure.refreshMeasure,
    /** What Enter, Backspace and Esc do to a line being drawn or a distance measured. */
    draft: keys.draft,
  };
}

useDoc.subscribe((s, prev) => {
  if (s.doc.ranges !== prev.doc.ranges) tools.syncCrests();
  if (s.doc.sources !== prev.doc.sources) tools.syncSources();
});

export const tools = toolController();
Object.assign(window as object, { __tools: tools });

// measurement labels follow the display units and the interface language
i18n.on('languageChanged', () => tools.refreshMeasure());
useEditor.subscribe((s, prev) => {
  if (s.units !== prev.units) tools.refreshMeasure();
  if (s.tool !== prev.tool || s.rangeMode !== prev.rangeMode || s.activeRange !== prev.activeRange) tools.syncCrests();
  if (s.tool !== prev.tool || s.riverMode !== prev.riverMode || s.activeSource !== prev.activeSource || s.selection !== prev.selection) tools.syncSources();
  if (s.tool !== prev.tool || s.riverMode !== prev.riverMode) tools.clearPreview();
  if (s.referenceEdit !== prev.referenceEdit || s.riverMode !== prev.riverMode || s.rangeMode !== prev.rangeMode) tools.refreshCursor();
});
