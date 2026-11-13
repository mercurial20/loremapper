import { assetLibrary } from '../assets/library';
import { inspectAt, pickRegionAt } from '../editor/geography';
import { formatLength } from '../core/units';
import { brushRange } from '../ui/format';
import { clamp, simplifyPath, uid } from '../core/math';
import { BIOMES } from '../core/planet';
import {
  addFeature,
  addFeatures,
  addObjects,
  deleteRefs,
  designatePeak,
  duplicateRefs,
  moveRefs,
  newObject,
  removePeak,
  reorderObjects,
  updateFeature,
  updateObjects,
  setReference,
} from '../editor/commands';
import { editor } from '../editor/Editor';
import { areaCancel, areaCursor, areaDown, areaMove, areaUp, areaWheel } from './areaTool';
import { areaLands } from '../editor/areaLands';
import { areaRate, type AreaLand } from '../editor/areaLand';
import { handleCursor, HANDLE_DIRS, objectSize, rotateHandle } from '../model/geometry';
import { territoryLabelPos } from '../render/TerritoryLayer';
import { autoNameSize, joinRealm } from '../model/realms';
import { history } from '../model/history';
import { track } from '../analytics';
import { NAME_GROUP } from '../model/types';
import type { MapDocument, MapLabel, MapObject, PathFeature, PathOutlet, SelectionRef, Territory, Vec2 } from '../model/types';
import { hexToNumber, STYLE_PRESETS } from '../render/styles';
import { useDoc } from '../store/docStore';
import { brushGroupOf, togglePanel, useEditor, type ToolId } from '../store/editorStore';
import { Stroke, type TerrainOp } from '../terrain/brushes';
import { cellsAlong, erodeRiver, newWaterCells, waterIn } from '../terrain/riverErosion';
import { carveUplift } from '../terrain/upliftStroke';
import { clearLake, fillBasin, lakeAt, lakeDepthAt, lakesFollowGround, paintLake, setLake, touchingLakes } from '../terrain/lakes';
import { pickLake, selectLake } from '../editor/lakes';
import { riverSnapAt, snapRiver, type SnappedRiver } from '../editor/riverSnap';
import { addCrestLine, snapToCrest } from '../editor/ranges';
import { addSource, deleteSource, previewSource, setWater, sourceAt, sourcesFollowGround, updateSource } from '../editor/sources';
import { crestCurve } from '../terrain/ranges';
import { fixedOutline, sampleSpline } from '../render/vectorGeometry';
import { routeThrough } from '../model/borderRoute';
import { fillAt } from '../editor/regions';
import type { TerrainModel, TileChange } from '../terrain/TerrainModel';
import { curveLengths, riverCurve, riverNet, widthAt } from '../model/rivers';
import { groupStyle, ICON_SHARE_MAX, ICON_SHARE_MIN, mapLong, mapSpan, nameGroup } from '../model/names';
import { pathFraction } from '../render/NameLayer';
import { hitAny, hitPeak, hitVertex, insertionIndex, nearX, objectHandleHit, type HitContext } from './hitTest';
import { i18n, t } from '../i18n';

type Drag =
  // the Info tool pans too; a press that does not move is a click on `info`
  | { kind: 'reference'; corner: number; start: Vec2; orig: { x: number; y: number; w: number; h: number }; key: string }
  | { kind: 'pan'; sx: number; sy: number }
  // (`land`: a relief stroke inside a detail area, on its grid; `last` and `start` are then in its cells)
  | { kind: 'stroke'; stroke: Stroke; last: Vec2; lastDab: number; erase?: EraseState; lakeErase?: boolean; start?: Vec2; land?: AreaLand }
  | { kind: 'move'; start: Vec2; base: MapDocument; refs: SelectionRef[]; moved: boolean; key: string; toggle?: boolean }
  | { kind: 'marquee'; start: Vec2; additive: boolean }
  | { kind: 'rotate'; id: string; key: string }
  // a resize handle (0–3 corners, 4–7 sides) of a symbol, from the symbol as it was
  | { kind: 'resize'; id: string; handle: number; orig: MapObject; key: string }
  | { kind: 'vertex'; ref: SelectionRef; index: number; key: string }
  | { kind: 'labelAnchor'; id: string; key: string }
  // the name of the selected symbol (moved beside it) or river or road (slid along it)
  | { kind: 'name'; ref: SelectionRef; start: Vec2; orig: Vec2; key: string }
  | { kind: 'freehand'; points: Vec2[]; startScreen: Vec2; moved: boolean }
  // River tool, sources: a press on a source (`id`) drags it; elsewhere a click places one
  | { kind: 'source'; id: string | null; at: Vec2; startScreen: Vec2; moved: boolean }
  | { kind: 'stamp'; last: Vec2 | null; key: string };

/** Vector content removed by one eraser stroke (applied live, undone together with the biome erase). */
interface EraseState {
  before: Pick<MapDocument, 'objects' | 'paths' | 'labels'> | null;
}

const BRUSH_COLORS: Partial<Record<ToolId, number>> = {
  raise: 0xffffff,
  lower: 0x8fd6ff,
  smooth: 0xc9f5a6,
  flatten: 0xf6d77c,
  ridge: 0xffb27a,
  erase: 0xff8a8a,
  river: 0x7fd3ff,
};

function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  if (!t) return false;
  return t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT';
}

/**
 * Translates pointer and keyboard input on the map canvas into edits for
 * whichever tool is active.
 */
export class ToolController {
  private canvas: HTMLCanvasElement | null = null;
  private drag: Drag | null = null;
  /** Viewer (read-only) touch state: active pointers, pinch, and a possible tap. */
  private touches = new Map<number, [number, number]>();
  private pinch: { dist: number; mx: number; my: number } | null = null;
  private tap: { x: number; y: number; t: number } | null = null;
  private pointer: { sx: number; sy: number; x: number; y: number; inside: boolean } = { sx: 0, sy: 0, x: 0, y: 0, inside: false };
  private spaceDown = false;
  private shift = false;
  private alt = false;
  /** Draft for click-to-add drawing (paths, territories, measure). */
  private draft: { tool: ToolId; points: Vec2[] } | null = null;
  private measure: Vec2[] = [];
  private measureDone = false;
  private unFrame: (() => void) | null = null;
  private cursorRaf = 0;
  /** The cursor over a handle of the selected symbol (select tool), if any. */
  private handleCursor: string | null = null;

  attach(canvas: HTMLCanvasElement) {
    this.detach();
    this.canvas = canvas;
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointercancel', this.onUp);
    canvas.addEventListener('pointerleave', this.onLeave);
    canvas.addEventListener('pointerenter', this.onEnter);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('dblclick', this.onDblClick);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.unFrame = editor.renderer!.onFrame(this.onFrame);
    this.updateCursorStyle();
  }

  detach() {
    const c = this.canvas;
    if (!c) return;
    c.removeEventListener('pointerdown', this.onDown);
    c.removeEventListener('pointermove', this.onMove);
    c.removeEventListener('pointerup', this.onUp);
    c.removeEventListener('pointercancel', this.onUp);
    c.removeEventListener('pointerleave', this.onLeave);
    c.removeEventListener('pointerenter', this.onEnter);
    c.removeEventListener('wheel', this.onWheel);
    c.removeEventListener('dblclick', this.onDblClick);
    this.unFrame?.();
    this.canvas = null;
    this.drag = null;
  }

  private keyboardInstalled = false;

  installKeyboard() {
    if (this.keyboardInstalled) return;
    this.keyboardInstalled = true;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', () => {
      this.spaceDown = this.shift = this.alt = false;
      this.updateCursorStyle();
    });
    useEditor.subscribe((s, p) => {
      if (s.tool !== p.tool) this.onToolChanged(p.tool);
      if (s.brushes !== p.brushes || s.tool !== p.tool || s.biome !== p.biome || s.fogMode !== p.fogMode) this.updateBrushCursor();
    });
  }

  // ------------------------------------------------------------ helpers

  private get tool(): ToolId {
    return this.spaceDown ? 'pan' : useEditor.getState().tool;
  }

  private world(e: { clientX: number; clientY: number }): Vec2 {
    const r = this.canvas!.getBoundingClientRect();
    if (editor.projView) {
      // off the projected map there is no world point; callers in projected mode check for that
      return (editor.projView.screenToWorld(e.clientX - r.left, e.clientY - r.top) ?? null) as unknown as Vec2;
    }
    return editor.renderer!.camera.screenToWorld(e.clientX - r.left, e.clientY - r.top);
  }

  /** Projected view: a drag in progress (it turns or slides the view; a press without moving is a click). */
  private projDrag: { x: number; y: number; sx: number; sy: number; moved: boolean } | null = null;

  private projectedMove(e: PointerEvent) {
    const pv = editor.projView!;
    const d = this.projDrag;
    if (d) {
      if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 4) return;
      d.moved = true;
      this.syncProjection(pv.drag(e.clientX - d.x, e.clientY - d.y));
      d.x = e.clientX;
      d.y = e.clientY;
      this.canvas!.style.cursor = 'grabbing';
      return;
    }
    const w = this.world(e);
    const r = this.canvas!.getBoundingClientRect();
    this.pointer = { sx: e.clientX - r.left, sy: e.clientY - r.top, x: w?.[0] ?? 0, y: w?.[1] ?? 0, inside: !!w };
    this.updateCursorInfo();
  }

  /** A turned globe moves the projection's centre: keep the menus in step. */
  private syncProjection(p: ReturnType<NonNullable<typeof editor.projView>['drag']>) {
    if (p) useEditor.getState().set({ viewProjection: p });
  }

  private hitCtx(): HitContext {
    const doc = useDoc.getState().doc;
    const sl = doc.systemLayers;
    return {
      geo: editor.model!.geo,
      zoom: editor.zoom,
      doc,
      peaks: useEditor.getState().peaks,
      // (a label hidden as too small to read is not under the pointer)
      labelBounds: (id) => (editor.layers!.labels.shown(id) || useEditor.getState().selection.some((r) => r.id === id) ? editor.layers!.labels.bounds(id) : null),
      peakMin: doc.view.peakMinElevation,
      layersVisible: {
        objects: sl.objects.visible,
        paths: sl.paths.visible,
        territories: sl.territories.visible,
        labels: sl.labels.visible,
        peaks: sl.peaks.visible && doc.view.showPeaks,
      },
    };
  }

  private overlay() {
    return editor.layers!.overlay;
  }

  private updateCursorStyle() {
    if (!this.canvas) return;
    const tool = this.tool;
    let c = 'crosshair';
    if (useEditor.getState().referenceEdit) c = 'move';
    else if (tool === 'pan') c = this.drag?.kind === 'pan' ? 'grabbing' : 'grab';
    else if (tool === 'select') c = this.handleCursor ?? 'default';
    else if (brushGroupOf(tool)) c = 'none';
    else if (tool === 'label') c = 'text';
    else if (tool === 'area') c = areaCursor(this.pointer.x, this.pointer.y);
    this.canvas.style.cursor = c;
  }

  private updateBrushCursor() {
    if (!editor.layers) return;
    const st = useEditor.getState();
    const tool = this.tool;
    const g = brushGroupOf(tool);
    if (!g || !this.pointer.inside) {
      this.overlay().set({ brush: null });
    } else {
      let color = BRUSH_COLORS[tool] ?? 0xffffff;
      if (tool === 'paint') color = hexToNumber(STYLE_PRESETS.atlas.biomes[st.biome] ?? '#ffffff');
      if (tool === 'fog') color = this.fogOp() === 'fogHide' ? 0xd8ccff : 0xfff2a8;
      if ((tool === 'raise' || tool === 'lower') && (this.shift || this.alt)) color = tool === 'raise' ? 0x8fd6ff : 0xffffff;
      const b = st.brushes[g];
      this.overlay().set({ brush: { x: this.pointer.x, y: this.pointer.y, radiusKm: b.radiusKm, falloff: b.falloff, color } });
    }
    this.updateStampPreview();
    editor.requestRender();
  }

  private updateStampPreview() {
    const st = useEditor.getState();
    if (this.tool !== 'object' || !st.assetId || !this.pointer.inside) {
      this.overlay().set({ stampPreview: null });
      return;
    }
    const info = assetLibrary.get(st.assetId);
    const w = st.stamp.share * mapSpan(editor.model!.W, editor.model!.H);
    this.overlay().set({ stampPreview: { x: this.pointer.x, y: this.pointer.y, w, h: w * (info?.aspect ?? 1), rotation: 0 } });
  }

  private fogOp(): TerrainOp {
    const inv = this.shift || this.alt;
    const hide = useEditor.getState().fogMode === 'hide';
    return hide !== inv ? 'fogHide' : 'fogReveal';
  }

  private onToolChanged(prev: ToolId) {
    if (this.draft && this.draft.tool === prev) this.finishDraft();
    if (prev === 'measure' && this.tool !== 'measure') this.clearMeasure();
    if (prev === 'area' && this.tool !== 'area') areaCancel();
    this.overlay().set({ hover: null });
    this.updateCursorStyle();
  }

  private updateCursorInfo() {
    if (this.cursorRaf) return;
    this.cursorRaf = requestAnimationFrame(() => {
      this.cursorRaf = 0;
      const m = editor.model;
      if (!m || !this.pointer.inside) {
        useEditor.getState().set({ cursor: null });
        return;
      }
      const { x, y } = this.pointer;
      if (y < 0 || y > m.H) {
        useEditor.getState().set({ cursor: null });
        return;
      }
      useEditor.getState().set({
        cursor: {
          x: m.geo.wrapX(x),
          y,
          lat: m.geo.lat(y),
          lon: m.geo.lon(x),
          elevation: m.heightAt(x, y) - m.seaLevel,
          biome: m.biomeAt(x, y),
          fog: m.fogAt(x, y),
          lake: lakeLevelAt(m, x, y),
        },
      });
    });
  }

  // ------------------------------------------------------------ pointer events

  private onEnter = () => {
    this.pointer.inside = true;
  };

  private onLeave = () => {
    this.clearPreview();
    this.pointer.inside = false;
    this.overlay()?.set({ brush: null, stampPreview: null, hover: null, areaDraft: null });
    useEditor.getState().set({ cursor: null });
    editor.requestRender();
  };

  private onDown = (e: PointerEvent) => {
    if (!editor.renderer || !editor.model) return;
    // keep focus where the UI put it (e.g. a new label's text box) and avoid text selection
    e.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur?.();
    this.canvas!.setPointerCapture(e.pointerId);
    if (useEditor.getState().readOnly) {
      this.viewerDown(e);
      return;
    }
    if (editor.projView) {
      this.projDrag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false };
      return;
    }
    this.shift = e.shiftKey;
    this.alt = e.altKey;
    const [x, y] = this.world(e);
    this.pointer = { ...this.pointer, x, y, inside: true };
    if (e.button === 1 || e.button === 2 || this.tool === 'pan') {
      if (e.button === 0) track('tool_used', { tool: this.tool });
      this.drag = { kind: 'pan', sx: e.clientX, sy: e.clientY };
      this.updateCursorStyle();
      return;
    }
    if (e.button !== 0) return;
    const tool = this.tool;
    const st = useEditor.getState();
    track('tool_used', { tool });
    if (st.referenceEdit) {
      this.referenceDown(x, y);
      return;
    }
    const group = brushGroupOf(tool);
    if (group) {
      if (this.layerLocked(tool)) return;
      this.beginStroke(tool, x, y);
      return;
    }
    switch (tool) {
      case 'select':
        this.selectDown(e, x, y);
        break;
      case 'object':
        if (!st.assetId) {
          st.notify(t('Pick an asset in the library first'));
          useEditor.getState().set({ assetPanelOpen: true });
          return;
        }
        if (st.stamp.mode === 'stamp') {
          this.drag = { kind: 'stamp', last: null, key: uid('stamp-') };
          this.stampAt(x, y, this.drag.key);
        } else this.placeObject(x, y);
        break;
      case 'river':
      case 'road':
      case 'border':
      case 'territory':
      case 'ridge':
        if (tool === 'territory' && st.territoryDefaults.method === 'fill') {
          this.fillRealm(x, y);
          break;
        }
        if (tool === 'river' && st.riverMode === 'source') {
          const id = sourceAt([x, y], SOURCE_HIT_PX / editor.zoom);
          // Alt-click: away with it
          if (id && e.altKey) {
            deleteSource(id);
            break;
          }
          this.drag = { kind: 'source', id, at: [x, y], startScreen: [e.clientX, e.clientY], moved: false };
          break;
        }
        this.drag = { kind: 'freehand', points: [[x, y]], startScreen: [e.clientX, e.clientY], moved: false };
        break;
      case 'lake':
        this.lakeClick(x, y, this.shift || this.alt);
        break;
      case 'label':
        this.labelDown(x, y);
        break;
      case 'measure':
        this.measureClick(x, y);
        break;
      case 'peak':
        this.peakClick(x, y, e.altKey);
        break;
      case 'area':
        areaDown(x, y, e.clientX, e.clientY);
        break;
    }
  };

  private onMove = (e: PointerEvent) => {
    if (!editor.renderer || !editor.model) return;
    if (useEditor.getState().readOnly && this.touches.has(e.pointerId)) {
      this.viewerMove(e);
      return;
    }
    if (editor.projView) {
      this.projectedMove(e);
      return;
    }
    this.shift = e.shiftKey;
    this.alt = e.altKey;
    const r = this.canvas!.getBoundingClientRect();
    const [x, y] = this.world(e);
    this.pointer = { sx: e.clientX - r.left, sy: e.clientY - r.top, x, y, inside: true };
    this.updateCursorInfo();
    const d = this.drag;
    if (d) {
      switch (d.kind) {
        case 'pan':
          editor.renderer.camera.pan(e.clientX - d.sx, e.clientY - d.sy);
          d.sx = e.clientX;
          d.sy = e.clientY;
          editor.renderer.viewChanged();
          this.pointer.x = this.world(e)[0];
          break;
        case 'stroke':
          this.strokeTo(x, y);
          break;
        case 'move': {
          const geo = editor.model.geo;
          const dx = geo.deltaX(d.start[0], x);
          const dy = y - d.start[1];
          if (!d.moved && Math.hypot(dx, dy) * editor.zoom < 3) break;
          d.moved = true;
          moveRefs(d.refs, dx, dy, d.base, d.key);
          break;
        }
        case 'marquee':
          this.overlay().set({ marquee: { x0: d.start[0], y0: d.start[1], x1: nearX(editor.model.geo, d.start[0], x), y1: y } });
          editor.requestRender();
          break;
        case 'rotate': {
          const o = useDoc.getState().doc.objects[d.id];
          if (!o) break;
          let ang = (Math.atan2(nearX(editor.model.geo, o.x, x) - o.x, -(y - o.y)) * 180) / Math.PI;
          if (e.shiftKey) ang = Math.round(ang / 15) * 15;
          updateObjects([d.id], { rotation: Math.round(ang * 10) / 10 }, t('Rotate'), d.key);
          break;
        }
        case 'resize':
          updateObjects([d.id], resizeObject(d.orig, d.handle, nearX(editor.model.geo, d.orig.x, x), y, e.shiftKey, e.altKey, 3 / editor.zoom), t('Resize'), d.key);
          break;
        case 'vertex':
          this.dragVertex(d, x, y);
          break;
        case 'name':
          this.dragName(d, x, y);
          break;
        case 'labelAnchor': {
          const terr = useDoc.getState().doc.territories[d.id];
          if (terr) updateFeature('territory', d.id, { labelPos: [nearX(editor.model.geo, terr.points[0][0], x), y] }, t('Move territory label'), d.key);
          break;
        }
        case 'freehand': {
          const last = d.points[d.points.length - 1];
          const px = nearX(editor.model.geo, d.points[0][0], x);
          if (Math.hypot(e.clientX - d.startScreen[0], e.clientY - d.startScreen[1]) > 6) d.moved = true;
          if (d.moved && Math.hypot(px - last[0], y - last[1]) * editor.zoom > 4) d.points.push([px, y]);
          if (d.moved) this.showDraft(d.points, null);
          if (this.tool === 'river') this.showRiverSnap(x, y);
          break;
        }
        case 'stamp':
          this.stampAt(x, y, d.key);
          break;
        case 'source':
          if (Math.hypot(e.clientX - d.startScreen[0], e.clientY - d.startScreen[1]) > 4) d.moved = true;
          d.at = [x, y];
          // a source being dragged shows where it goes, and where its water would go from there
          if (d.id && d.moved) {
            this.syncSources({ id: d.id, at: d.at });
            this.schedulePreview(x, y, d.id);
          }
          break;
        case 'reference':
          this.referenceDrag(d, x, y);
          break;
      }
    } else {
      if (this.tool === 'select') {
        this.updateHover(x, y);
        // over a resize or rotate handle of the selected symbol: a cursor that says so
        const sel = useEditor.getState().selection;
        let hc: string | null = null;
        if (sel.length === 1 && sel[0].kind === 'object') {
          const o = useDoc.getState().doc.objects[sel[0].id];
          if (o && !o.locked) {
            const ctx = this.hitCtx();
            const h = objectHandleHit(ctx, o.id, x, y, rotateHandle(o, ctx.zoom));
            hc = h === 'rotate' ? 'grab' : typeof h === 'number' ? handleCursor(h, o.rotation) : null;
          }
        }
        // over the name of what is selected: it can be moved
        if (!hc && this.selectedNameAt(x, y)) hc = 'move';
        if (hc !== this.handleCursor) {
          this.handleCursor = hc;
          this.updateCursorStyle();
        }
      }
      if (this.draft) this.showDraft(this.draft.points, [nearX(editor.model.geo, this.draft.points[0][0], x), y]);
      if (this.crestLines()) this.showCrestSnap(x, y);
      if (this.tool === 'river' && useEditor.getState().riverMode !== 'source') this.showRiverSnap(x, y);
      // placing sources: where the water of one here would go
      if (this.tool === 'river' && useEditor.getState().riverMode === 'source') this.schedulePreview(x, y);
      if (this.tool === 'measure' && this.measure.length && !this.measureDone) this.showMeasure([x, y]);
    }
    if (this.tool === 'area' && d?.kind !== 'pan') {
      areaMove(x, y, e.clientX, e.clientY);
      this.updateCursorStyle();
    }
    this.updateBrushCursor();
  };

  private onUp = (e: PointerEvent) => {
    if (this.canvas?.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    if (useEditor.getState().readOnly) {
      this.viewerUp(e);
      return;
    }
    if (editor.projView) {
      const d = this.projDrag;
      this.projDrag = null;
      if (d && !d.moved && this.tool === 'select') {
        const w = this.world(e);
        if (w) {
          useEditor.getState().select([]);
          if (useEditor.getState().panelHidden) togglePanel(true);
          void inspectAt(w[0], w[1]);
        }
      }
      this.updateCursorStyle();
      return;
    }
    const d = this.drag;
    this.drag = null;
    if (!d && this.tool === 'area' && editor.model) {
      const [x, y] = this.world(e);
      areaUp(x, y);
    }
    if (!d || !editor.model) {
      this.updateCursorStyle();
      return;
    }
    switch (d.kind) {
      case 'pan':
        break;
      case 'stroke':
        if (this.tool === 'lake') {
          // a click on a lake (no drag) selects it
          const click = d.start && Math.hypot(d.last[0] - d.start[0], d.last[1] - d.start[1]) < 1;
          if (click && !d.lakeErase && lakeAt(editor.model, editor.model.geo.wrapX(d.start![0]), d.start![1]).length) {
            const change = d.stroke.finish();
            if (change) editor.model.applyTiles(change, 'before');
            selectLake([Math.floor(editor.model.geo.wrapX(d.start![0])), Math.floor(d.start![1])]);
          } else this.endLakeStroke(d.stroke, !!d.lakeErase);
        }
        else this.endStroke(d.stroke, d.erase, d.land);
        break;
      case 'marquee':
        this.finishMarquee(d);
        break;
      case 'move':
        if (!d.moved && d.toggle) useEditor.getState().select([]);
        else if (!d.moved && d.refs.length && !this.shift) {
          // plain click on an already-selected item: narrow selection to it
          const hit = hitAny(this.hitCtx(), this.pointer.x, this.pointer.y);
          if (hit) useEditor.getState().select([hit]);
        }
        break;
      case 'freehand':
        this.finishFreehand(d);
        break;
      case 'vertex':
        this.endVertex(d);
        break;
      case 'source':
        this.endSource(d);
        break;
    }
    this.updateCursorStyle();
  };

  private previewTimer = 0;
  private previewAt = 0;

  /**
   * Show where the water of a source at (x, y) would go: soon after the pointer rests (or, for a
   * source being moved, every few frames). `self`: the source being moved.
   */
  private schedulePreview(x: number, y: number, self?: string) {
    clearTimeout(this.previewTimer);
    const run = () => {
      this.previewAt = performance.now();
      const st = useEditor.getState();
      if (st.tool !== 'river' || st.riverMode !== 'source' || !editor.model) return;
      const s = self ? useDoc.getState().doc.sources[self] : undefined;
      // over a source already there: it shows its own water
      if (!self && sourceAt([x, y], SOURCE_HIT_PX / editor.zoom)) return this.clearPreview();
      const p = previewSource([x, y], s?.q ?? st.sourceQ, s?.aridity ?? null, self);
      if (!p) return this.clearPreview();
      const geo = editor.model.geo;
      const W = editor.model.W;
      this.overlay().set({ waterPreview: { lines: p.lines, lakes: p.lakes.map((k) => [x + geo.deltaX(x, k % W), Math.floor(k / W)] as Vec2) } });
      editor.requestRender();
    };
    // while dragging, as often as it keeps up; at rest, once the pointer stops
    if (self && performance.now() - this.previewAt > 70) run();
    else this.previewTimer = window.setTimeout(run, self ? 70 : 110);
  }

  clearPreview() {
    clearTimeout(this.previewTimer);
    const o = editor.layers?.overlay;
    if (!o?.state.waterPreview) return;
    o.set({ waterPreview: null });
    editor.requestRender();
  }

  /** A source placed (a click), picked (a click on it) or moved (dragged). */
  private endSource(d: Extract<Drag, { kind: 'source' }>) {
    this.clearPreview();
    const st = useEditor.getState();
    if (d.id) {
      if (d.moved) updateSource(d.id, { at: d.at });
      st.set({ activeSource: d.id });
      this.syncSources();
      return;
    }
    if (d.moved || this.layerLocked('river')) return;
    const id = addSource(d.at, st.sourceQ);
    if (id) st.set({ activeSource: id });
  }

  /**
   * Show the water sources: all of them while placing sources, or the source of the selected
   * river. `drag` is a source being moved.
   */
  syncSources(drag?: { id: string; at: Vec2 }) {
    if (!editor.layers) return;
    const st = useEditor.getState();
    const doc = useDoc.getState().doc;
    let list = Object.values(doc.sources);
    if (!(st.tool === 'river' && st.riverMode === 'source')) {
      const from = new Set(st.selection.map((r) => (r.kind === 'path' ? doc.paths[r.id]?.source : undefined)).filter(Boolean));
      list = list.filter((s) => from.has(s.id));
    }
    const sources = list.length ? list.map((s) => ({ at: drag?.id === s.id ? drag.at : s.at, active: s.id === st.activeSource || s.id === drag?.id })) : null;
    this.overlay().set({ sources });
    editor.requestRender();
  }

  /** A river's mouth dragged to a new place snaps to the water or river there (or lets go of it). */
  private endVertex(d: Extract<Drag, { kind: 'vertex' }>) {
    if (d.ref.kind !== 'path') return;
    const paths = useDoc.getState().doc.paths;
    const p = paths[d.ref.id];
    if (!p || p.kind !== 'river' || d.index !== p.points.length - 1) return;
    const end = p.points[d.index];
    const target = riverSnapAt(editor.model!, paths, end, riverSnapRadius(editor.zoom), p.id);
    if (!target) {
      if (p.outlet) updateFeature('path', p.id, { outlet: undefined }, t('Edit path'), d.key);
      return;
    }
    const pts = p.points.slice();
    pts[d.index] = target.at;
    const outlet: PathOutlet = target.kind === 'water' ? { kind: 'water' } : { kind: 'path', id: target.id, t: target.t };
    updateFeature('path', p.id, { points: pts, outlet }, t('Edit path'), d.key);
  }

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const r = editor.renderer;
    if (!r) return;
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    if (editor.projView) {
      const rect = this.canvas!.getBoundingClientRect();
      editor.projView.zoomAt(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-e.deltaY * unit * (e.ctrlKey ? 0.012 : 0.0018)));
      return;
    }
    const dy = e.deltaY * unit;
    if (e.altKey && this.tool === 'area') {
      areaWheel(dy);
      areaMove(this.pointer.x, this.pointer.y, this.pointer.sx, this.pointer.sy);
      return;
    }
    if (e.altKey && brushGroupOf(this.tool)) {
      const g = brushGroupOf(this.tool)!;
      const b = useEditor.getState().brushes[g];
      useEditor.getState().setBrush(g, { radiusKm: clampRadius(b.radiusKm * Math.exp(-dy * 0.002), g) });
      return;
    }
    const rect = this.canvas!.getBoundingClientRect();
    if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 0.5 && Math.abs(e.deltaX) > 1) {
      r.camera.pan(-e.deltaX * unit, 0);
      r.viewChanged();
      return;
    }
    const k = e.ctrlKey ? 0.012 : 0.0018;
    r.camera.zoomAt(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-dy * k));
    r.requestRender();
  };

  private onDblClick = (e: MouseEvent) => {
    if (editor.projView) return;
    const [x, y] = this.world(e);
    const tool = this.tool;
    if (this.draft) {
      // the second click of the double-click already added a point; drop it
      if (this.draft.points.length > 2) this.draft.points.pop();
      this.finishDraft();
      return;
    }
    if (tool === 'measure') {
      this.measureDone = true;
      this.showMeasure(null);
      return;
    }
    if (tool === 'select') {
      // insert a control point on the selected path / territory
      const sel = useEditor.getState().selection;
      if (sel.length !== 1) return;
      const ref = sel[0];
      const doc = useDoc.getState().doc;
      const item = ref.kind === 'path' ? doc.paths[ref.id] : ref.kind === 'territory' ? doc.territories[ref.id] : null;
      if (!item || item.locked) return;
      // (an outline traced between borders, or a very long one, has no points to edit by hand)
      if (ref.kind === 'territory' && fixedOutline(item as Territory)) return;
      const px = nearX(editor.model!.geo, item.points[0][0], x);
      const idx = insertionIndex(item.points, px, y, ref.kind === 'territory');
      const pts = item.points.slice();
      pts.splice(idx, 0, [px, y]);
      if (ref.kind === 'path') updateFeature('path', ref.id, { points: pts }, t('Add point'));
      else updateFeature('territory', ref.id, { points: pts }, t('Add point'));
    }
  };

  // ------------------------------------------------------------ frame hook (airbrush)

  private onFrame = (): boolean => {
    const d = this.drag;
    if (d?.kind === 'stroke') {
      const now = performance.now();
      if (now - d.lastDab > 55) {
        const [x, y] = d.land ? d.land.toArea(this.pointer.x, this.pointer.y) : [this.pointer.x, this.pointer.y];
        d.stroke.dab(x, y, 0.6);
        if (d.erase) this.eraseFeaturesAt(x, y, d.erase);
        d.lastDab = now;
      }
      return true;
    }
    return false;
  };

  // ------------------------------------------------------------ terrain / paint / fog strokes

  private layerLocked(tool: ToolId): boolean {
    const sl = useDoc.getState().doc.systemLayers;
    const lockedLayer = tool === 'paint' ? sl.biomes : tool === 'fog' ? sl.fog : tool === 'erase' ? null : sl.terrain;
    if (lockedLayer?.locked) {
      useEditor.getState().notify(t('That layer is locked — unlock it in the Layers panel'));
      return true;
    }
    return false;
  }

  private beginStroke(tool: ToolId, x: number, y: number) {
    const st = useEditor.getState();
    const g = brushGroupOf(tool)!;
    // inside a detail area the relief brushes shape its own grid (and nothing outside it)
    const land = g === 'terrain' ? areaLands.inside : null;
    if (land) {
      if (!land.holds(x, y)) return;
      [x, y] = land.toArea(x, y);
    }
    const model = land?.model ?? editor.model!;
    const inv = this.shift || this.alt;
    let op: TerrainOp;
    switch (tool) {
      case 'raise':
        op = inv ? 'lower' : 'raise';
        break;
      case 'lower':
        op = inv ? 'raise' : 'lower';
        break;
      case 'smooth':
        op = 'smooth';
        break;
      case 'flatten':
        op = 'flatten';
        break;
      case 'ridge':
        op = 'ridge';
        break;
      case 'paint':
        op = inv ? 'erase' : 'paint';
        break;
      case 'fog':
        op = this.fogOp();
        break;
      case 'river':
        op = inv ? 'waterErase' : 'waterPaint';
        break;
      case 'lake':
        // the lake's shape is painted as water, then becomes a lake (or, inverted, the water to remove)
        op = 'waterPaint';
        break;
      default:
        op = 'erase';
    }
    const flattenTarget = tool === 'flatten' && st.flattenMode === 'fixed' ? model.seaLevel + st.flattenHeight : undefined;
    // (a relief stroke on the world: the detail areas near it are opened, so their detail can follow the land)
    if (!land && g === 'terrain') areaLands.openAround(x, y, (st.brushes[g].radiusKm / model.geo.kmPerCellY) * 4);
    const stroke = new Stroke(model, op, this.strokeParams(op, g, land), {
      biome: st.biome,
      flattenTarget,
      seed: (useDoc.getState().meta?.seed ?? 1) % 9973,
      rateScale: land ? areaRate(st.brushes[g].radiusKm) : undefined,
      // (inside an area the brush fades out towards its edge, so its detail meets the world without a seam)
      weightAt: land ? (ax, ay) => land.edgeWeight(ax, ay) : undefined,
    });
    const erase: EraseState | undefined = tool === 'erase' ? { before: null } : undefined;
    if (tool !== 'erase' || st.eraseTargets.biomes) stroke.dab(x, y);
    if (erase) this.eraseFeaturesAt(x, y, erase);
    this.drag = { kind: 'stroke', stroke, last: [x, y], lastDab: performance.now(), erase, lakeErase: tool === 'lake' && inv, start: [x, y], land: land ?? undefined };
  }

  private strokeTo(x: number, y: number) {
    const d = this.drag;
    if (d?.kind !== 'stroke') return;
    if (d.land) [x, y] = d.land.toArea(x, y);
    const model = d.land?.model ?? editor.model!;
    const st = useEditor.getState();
    const g = brushGroupOf(this.tool) ?? 'terrain';
    d.stroke.setParams(this.strokeParams(d.stroke.op, g, d.land));
    const geo = model.geo;
    const rCells = st.brushes[g].radiusKm / geo.kmPerCellY;
    // dabs overlap at least by half, so even the finest river brush leaves no gaps
    const spacing = Math.max(Math.min(0.35, rCells * 0.5), rCells * 0.16);
    const dx = geo.deltaX(d.last[0], x);
    const dy = y - d.last[1];
    const dist = Math.hypot(dx, dy);
    if (dist < spacing) return;
    const n = Math.ceil(dist / spacing);
    const biomesOn = this.tool !== 'erase' || st.eraseTargets.biomes;
    for (let i = 1; i <= n; i++) {
      const px = d.last[0] + (dx * i) / n;
      const py = d.last[1] + (dy * i) / n;
      if (biomesOn) d.stroke.dab(px, py);
      if (d.erase) this.eraseFeaturesAt(px, py, d.erase);
    }
    d.last = [d.last[0] + dx, y];
    d.lastDab = performance.now();
  }

  /** Raising by uplift paints its preview as smooth land up to a third of the peak, with no ragged edge. */
  private strokeParams(op: TerrainOp, g: NonNullable<ReturnType<typeof brushGroupOf>>, land?: AreaLand | null) {
    const st = useEditor.getState();
    const b = st.brushes[g];
    // (in an area, no ceiling of the plains preset and no ragged coast: the land is shaped as it is)
    if (land) return { ...b, ceiling: undefined, ceilingVar: 0, roughness: 0 };
    if (!this.upliftStroke(op)) return b;
    return { ...b, ceiling: st.upliftPeak * 0.35, ceilingVar: 0, roughness: 0 };
  }

  private upliftStroke(op: TerrainOp) {
    return !areaLands.inside && op === 'raise' && this.tool === 'raise' && useEditor.getState().raiseMethod === 'erosion';
  }

  private endStroke(stroke: Stroke, erase?: EraseState, land?: AreaLand) {
    if (land) {
      const change = stroke.finish();
      if (change) areaLands.strokeEnded(land, change, STROKE_NAMES()[stroke.op]);
      return;
    }
    // (the detail areas the stroke went over follow the new land now, in its step of the history)
    const areas = stroke.layer === 'height' ? areaLands.afterWorldStroke() : null;
    if (this.upliftStroke(stroke.op)) {
      void this.endUpliftStroke(stroke);
      return;
    }
    const change = stroke.finish();
    const model = editor.model!;
    if (erase?.before) {
      // one undo step for everything this eraser stroke removed
      const before = erase.before;
      const cur = useDoc.getState().doc;
      const after = { objects: cur.objects, paths: cur.paths, labels: cur.labels };
      const setVec = (v: typeof before) => useDoc.setState((s) => ({ doc: { ...s.doc, ...v }, revision: s.revision + 1 }));
      history.push({
        label: t('Erase'),
        cost: 4096 + (change ? [...change.before.values(), ...change.after.values()].reduce((a, t) => a + (t?.byteLength ?? 0), 0) : 0),
        undo: () => {
          if (change) model.applyTiles(change, 'before');
          setVec(before);
        },
        redo: () => {
          if (change) model.applyTiles(change, 'after');
          setVec(after);
        },
      });
      track('first_edit');
      return;
    }
    if (!change) return;
    const names: Record<TerrainOp, string> = {
      raise: t('Raise terrain'),
      lower: t('Lower terrain'),
      smooth: t('Smooth terrain'),
      flatten: t('Flatten terrain'),
      ridge: t('Build mountains'),
      paint: t('Paint biome'),
      erase: t('Erase biome'),
      fogHide: t('Hide with fog'),
      fogReveal: t('Reveal fog'),
      waterPaint: t('Paint river'),
      waterErase: t('Erase water'),
    };
    // painted rivers cut their bed and valley into the terrain, in the same undo step
    if (stroke.op === 'waterPaint' && useEditor.getState().riverCarve) {
      const carve = erodeRiver(model, { fresh: newWaterCells(model, change), wet: (x, y) => waterIn(model, x, y) });
      if (carve) {
        pushTileChanges([change, carve], names[stroke.op], model, areas);
        return;
      }
    }
    // (the detail areas it went over follow the new land, in the same step)
    pushTileChanges([change], names[stroke.op], model, areas);
  }

  /** Raise by uplift: rivers carve the stroke's uplift into mountains, in one undo step with it. */
  private async endUpliftStroke(stroke: Stroke) {
    const reach = new Map(stroke.reach);
    const change = stroke.finish();
    if (!change) return;
    const model = editor.model!;
    const st = useEditor.getState();
    const label = t('Raise mountains');
    st.set({ busy: t('Rivers are carving the mountains…'), busyCancel: null });
    try {
      const carved = await carveUplift(model, change, reach, st.upliftPeak, Math.floor(Math.random() * 1e9));
      pushTileChange(carved ?? change, label, model);
    } catch (e) {
      // the preview stays, as plain raised land
      console.error(e);
      pushTileChange(change, label, model);
    } finally {
      useEditor.getState().set({ busy: null });
    }
  }

  /**
   * Lake tool, a click: on a lake, selects it (its level and figures show in the panel); elsewhere
   * water fills the hollow under the cursor up to where it would spill. Inverted, the lake there drains.
   */
  private lakeClick(x: number, y: number, remove: boolean) {
    const model = editor.model!;
    const st = useEditor.getState();
    const wx = model.geo.wrapX(x);
    const at: Vec2 = [Math.floor(wx), Math.floor(y)];
    const here = lakeAt(model, wx, y);
    if (remove) {
      const change = here.length ? clearLake(model, here) : null;
      if (change) pushTileChange(change, t('Remove a lake'), model);
      selectLake(null);
      return;
    }
    if (here.length) {
      selectLake(at);
      return;
    }
    if (st.lakeMode === 'paint') {
      selectLake(null);
      return;
    }
    const basin = fillBasin(model, wx, y);
    if ('reason' in basin) {
      st.notify(basin.reason === 'too-big' ? t('This hollow is too large to fill.') : t('No hollow here: water would run off downhill. Click lower, in a dip, or paint a lake.'));
      return;
    }
    // a lake already in the hollow (or touching it) joins the new one
    const joined = touchingLakes(model, basin.cells);
    const change = setLake(model, [...basin.cells, ...joined.cells], Math.max(basin.level, joined.level));
    if (change) pushTileChange(change, t('Fill a lake'), model);
    const k = basin.cells[0];
    selectLake([k % model.W, (k / model.W) | 0]);
  }

  /** Lake tool, painting: the painted shape becomes a lake whose shore runs along it (or, inverted, loses its water). */
  private endLakeStroke(stroke: Stroke, remove: boolean) {
    const change = stroke.finish();
    if (!change) return;
    const model = editor.model!;
    // the painted water was only the shape: take it back off the water layer
    const wg = model.water;
    const D = wg.TS / model.TS;
    // how much of each terrain cell this stroke painted, 0 … 1
    const cover = new Map<number, number>();
    for (const [k, tile] of change.after) {
      if (!tile) continue;
      const before = change.before.get(k);
      const tx = k % wg.NX;
      const ty = Math.floor(k / wg.NX);
      for (let y = 0; y < model.TS; y++)
        for (let x = 0; x < model.TS; x++) {
          let sum = 0;
          for (let j = 0; j < D; j++)
            for (let i = 0; i < D; i++) {
              const li = (y * D + j) * wg.TS + x * D + i;
              sum += Math.max(0, tile[li] - (before ? before[li] : 0));
            }
          const c = sum / (D * D * 255);
          const wy = ty * model.TS + y;
          const wx = tx * model.TS + x;
          if (c > 0.01 && wy < model.H && wx < model.W) cover.set(wy * model.W + wx, Math.min(1, c));
        }
    }
    model.applyTiles(change, 'before');
    if (!cover.size) return;
    if (remove) {
      const cells = [...cover].filter(([, c]) => c >= 0.5).map(([k]) => k);
      const c = clearLake(model, cells);
      if (c) pushTileChange(c, t('Remove a lake'), model);
      return;
    }
    const { changes, cells } = paintLake(model, cover, useEditor.getState().lakeDepth);
    if (changes.length) pushTileChanges(changes, t('Paint a lake'), model);
    if (cells.length) selectLake([cells[0] % model.W, (cells[0] / model.W) | 0]);
  }

  /** Eraser: remove objects / path points / labels under the brush. */
  private eraseFeaturesAt(x: number, y: number, state: EraseState) {
    const st = useEditor.getState();
    const t = st.eraseTargets;
    if (!t.objects && !t.paths && !t.labels) return;
    const model = editor.model!;
    const geo = model.geo;
    const doc = useDoc.getState().doc;
    const r = st.brushes.erase.radiusKm;
    const within = (px: number, py: number) => geo.distanceKm(x, y, px, py) <= r;
    const objs = t.objects
      ? Object.values(doc.objects).filter((o) => !o.locked && !o.hidden && !doc.objectLayers.find((l) => l.id === o.layerId)?.locked && within(o.x, o.y))
      : [];
    const paths = t.paths ? Object.values(doc.paths).filter((p) => !p.locked && p.points.some(([px, py]) => within(px, py))) : [];
    const labels = t.labels ? Object.values(doc.labels).filter((l) => !l.locked && within(l.x, l.y)) : [];
    if (!objs.length && !paths.length && !labels.length) return;
    if (!state.before) state.before = { objects: doc.objects, paths: doc.paths, labels: doc.labels };
    const apply = (d: MapDocument) => {
        const objects = { ...d.objects };
        for (const o of objs) delete objects[o.id];
        const ps = { ...d.paths };
        for (const p of paths) {
          // drop the points under the brush; split-free: keep the longer remainder
          const keep = p.points.filter(([px, py]) => !within(px, py));
          if (keep.length < 2) delete ps[p.id];
          else ps[p.id] = { ...p, points: keep };
        }
        const ls = { ...d.labels };
        for (const l of labels) delete ls[l.id];
        return { objects, paths: ps, labels: ls };
    };
    useDoc.setState((s) => ({ doc: { ...s.doc, ...apply(s.doc) }, revision: s.revision + 1 }));
  }

  // ------------------------------------------------------------ selection

  private selectDown(e: PointerEvent, x: number, y: number) {
    const st = useEditor.getState();
    const ctx = this.hitCtx();
    const doc = ctx.doc;
    const sel = st.selection;
    const key = uid('drag-');
    // handles of a single selection
    if (sel.length === 1) {
      const ref = sel[0];
      const named = this.selectedNameAt(x, y);
      if (named) {
        const o = named.kind === 'object' ? doc.objects[named.id] : null;
        const at: Vec2 = o ? editor.layers!.names.offsetOf(o) : [0, 0];
        this.drag = { kind: 'name', ref: named, start: [x, y], orig: at, key };
        return;
      }
      if (ref.kind === 'object' && doc.objects[ref.id] && !doc.objects[ref.id].locked) {
        const o = doc.objects[ref.id];
        const h = objectHandleHit(ctx, ref.id, x, y, rotateHandle(o, ctx.zoom));
        if (h === 'rotate') {
          this.drag = { kind: 'rotate', id: ref.id, key };
          return;
        }
        if (typeof h === 'number') {
          this.drag = { kind: 'resize', id: ref.id, handle: h, orig: o, key };
          return;
        }
      }
      if ((ref.kind === 'path' || ref.kind === 'territory') && !e.shiftKey) {
        const item = ref.kind === 'path' ? doc.paths[ref.id] : doc.territories[ref.id];
        if (item && !item.locked) {
          const vi = ref.kind === 'territory' && fixedOutline(item as Territory) ? -1 : hitVertex(ctx.geo, item.points, x, y, ctx.zoom);
          if (vi >= 0) {
            if (e.altKey) {
              const min = ref.kind === 'path' ? 2 : 3;
              if (item.points.length > min) {
                const pts = item.points.filter((_, i) => i !== vi);
                if (ref.kind === 'path') updateFeature('path', ref.id, { points: pts }, t('Delete point'));
                else updateFeature('territory', ref.id, { points: pts }, t('Delete point'));
              }
              return;
            }
            this.drag = { kind: 'vertex', ref, index: vi, key };
            return;
          }
          if (ref.kind === 'territory') {
            const [lx, ly] = territoryLabelPos(item as Territory);
            if (Math.hypot(nearX(ctx.geo, lx, x) - lx, y - ly) < 8 / ctx.zoom) {
              this.drag = { kind: 'labelAnchor', id: ref.id, key };
              return;
            }
          }
        }
      }
    }
    // (a name on the map stands for what it names)
    const hit = hitAny(ctx, x, y) ?? editor.layers!.names.hit(x, y);
    if (!hit) {
      if (!e.shiftKey) st.select([]);
      this.drag = { kind: 'marquee', start: [x, y], additive: e.shiftKey };
      return;
    }
    const already = sel.some((r) => r.id === hit.id);
    // a click on the one thing selected lets it go (unless it is dragged)
    const toggle = !e.shiftKey && sel.length === 1 && already;
    let next = sel;
    if (e.shiftKey) next = already ? sel.filter((r) => r.id !== hit.id) : [...sel, hit];
    else if (!already) next = [hit];
    st.select(next);
    if (hit.kind === 'peak') {
      if (toggle) st.select([]);
      return;
    }
    const movable = next.filter((r) => r.kind !== 'peak');
    if (movable.length) this.drag = { kind: 'move', start: [x, y], base: doc, refs: movable, moved: false, key, toggle };
  }

  /** The single selected symbol, river or road, when its name is under the pointer (and it is not locked). */
  private selectedNameAt(x: number, y: number): SelectionRef | null {
    const sel = useEditor.getState().selection;
    if (sel.length !== 1 || (sel[0].kind !== 'object' && sel[0].kind !== 'path')) return null;
    const doc = useDoc.getState().doc;
    const item = sel[0].kind === 'object' ? doc.objects[sel[0].id] : doc.paths[sel[0].id];
    if (!item || item.locked) return null;
    const hit = editor.layers!.names.hit(x, y);
    return hit && hit.id === sel[0].id ? sel[0] : null;
  }

  /** A symbol's name moved beside it; a river's or road's slid along it. */
  private dragName(d: Extract<Drag, { kind: 'name' }>, x: number, y: number) {
    const doc = useDoc.getState().doc;
    if (d.ref.kind === 'object') {
      const o = doc.objects[d.ref.id];
      if (!o) return;
      const px = nearX(editor.model!.geo, d.start[0], x);
      const off: Vec2 = [Math.round((d.orig[0] + px - d.start[0]) * 10) / 10, Math.round((d.orig[1] + y - d.start[1]) * 10) / 10];
      updateObjects([o.id], { nameOffset: off }, t('Move name'), d.key);
    } else {
      const p = doc.paths[d.ref.id];
      if (!p) return;
      const at = Math.round(pathFraction(p, nearX(editor.model!.geo, p.points[0][0], x), y) * 1000) / 1000;
      updateFeature('path', p.id, { nameAt: Math.min(0.95, Math.max(0.05, at)) }, t('Move name'), d.key);
    }
  }

  private updateHover(x: number, y: number) {
    const hit = hitAny(this.hitCtx(), x, y) ?? editor.layers!.names.hit(x, y);
    const cur = this.overlay().state.hover;
    if ((hit?.id ?? null) !== (cur?.id ?? null)) {
      this.overlay().set({ hover: hit });
      editor.requestRender();
    }
  }

  // ------------------------------------------------------------ reference image

  /** Placing the tracing picture: a corner handle resizes it, inside moves it, outside ends placing. */
  private referenceDown(x: number, y: number) {
    const ref = useDoc.getState().doc.reference;
    const st = useEditor.getState();
    if (!ref || ref.locked) {
      st.set({ referenceEdit: false });
      return;
    }
    // on a planet, work with the copy of the picture nearest the pointer
    const px = nearX(editor.model!.geo, ref.x + ref.w / 2, x);
    const tol = 10 / editor.zoom;
    const corners: Vec2[] = [
      [ref.x, ref.y],
      [ref.x + ref.w, ref.y],
      [ref.x + ref.w, ref.y + ref.h],
      [ref.x, ref.y + ref.h],
    ];
    const corner = corners.findIndex(([cx, cy]) => Math.abs(px - cx) < tol && Math.abs(y - cy) < tol);
    const inside = px >= ref.x && px <= ref.x + ref.w && y >= ref.y && y <= ref.y + ref.h;
    if (corner < 0 && !inside) {
      st.set({ referenceEdit: false });
      return;
    }
    this.drag = { kind: 'reference', corner, start: [px, y], orig: { x: ref.x, y: ref.y, w: ref.w, h: ref.h }, key: uid('ref-place-') };
  }

  private referenceDrag(d: Extract<Drag, { kind: 'reference' }>, x: number, y: number) {
    const o = d.orig;
    const px = nearX(editor.model!.geo, d.start[0], x);
    let next: { x: number; y: number; w: number; h: number };
    if (d.corner < 0) next = { ...o, x: o.x + px - d.start[0], y: o.y + y - d.start[1] };
    else {
      // the opposite corner stays put; Shift lets the proportions change
      const right = d.corner === 1 || d.corner === 2;
      const below = d.corner === 2 || d.corner === 3;
      const fx = right ? o.x : o.x + o.w;
      const fy = below ? o.y : o.y + o.h;
      const min = 4;
      let w = Math.max(min, (px - fx) * (right ? 1 : -1));
      let h = Math.max(min, (y - fy) * (below ? 1 : -1));
      if (!this.shift) {
        const aspect = o.h / o.w;
        if (h / w > aspect) w = h / aspect;
        else h = w * aspect;
      }
      next = { x: right ? fx : fx - w, y: below ? fy : fy - h, w, h };
    }
    setReference(next, t('Move reference image'), d.key);
  }

  /** Info tool: show the card of the landmass or water body clicked. */
  /**
   * Select tool, a click on no object: the lake there, or else the landmass or water body. A click
   * on what is already selected lets it go.
   */
  private pickTerrain(x: number, y: number) {
    const model = editor.model!;
    const st = useEditor.getState();
    if (st.panelHidden) togglePanel(true);
    const wx = model.geo.wrapX(x);
    if (lakeDepthAt(model, wx, y).depth > 0) {
      const cells = lakeAt(model, wx, y);
      if (cells.length) {
        pickLake(cells, [Math.floor(wx), Math.floor(y)]);
        return;
      }
    }
    void pickRegionAt(wx, y);
  }

  private finishMarquee(d: Extract<Drag, { kind: 'marquee' }>) {
    const m = this.overlay().state.marquee;
    this.overlay().set({ marquee: null });
    editor.requestRender();
    const click = !m || (Math.abs(m.x1 - m.x0) * editor.zoom < 3 && Math.abs(m.y1 - m.y0) * editor.zoom < 3);
    if (click || !m) {
      // a click on no object: the lake, landmass or water body there
      if (!d.additive) this.pickTerrain(d.start[0], d.start[1]);
      return;
    }
    const x0 = Math.min(m.x0, m.x1);
    const x1 = Math.max(m.x0, m.x1);
    const y0 = Math.min(m.y0, m.y1);
    const y1 = Math.max(m.y0, m.y1);
    const geo = editor.model!.geo;
    const doc = useDoc.getState().doc;
    const inside = (x: number, y: number) => {
      const px = nearX(geo, (x0 + x1) / 2, x);
      return px >= x0 && px <= x1 && y >= y0 && y <= y1;
    };
    const refs: SelectionRef[] = [];
    const lockedLayers = new Set(doc.objectLayers.filter((l) => l.locked || !l.visible).map((l) => l.id));
    for (const o of Object.values(doc.objects)) if (!o.hidden && !lockedLayers.has(o.layerId) && inside(o.x, o.y)) refs.push({ kind: 'object', id: o.id });
    for (const l of Object.values(doc.labels)) if (!l.hidden && inside(l.x, l.y)) refs.push({ kind: 'label', id: l.id });
    for (const p of Object.values(doc.paths)) if (!p.hidden && p.points.every(([x, y]) => inside(x, y))) refs.push({ kind: 'path', id: p.id });
    const st = useEditor.getState();
    const base = d.additive ? st.selection : [];
    const ids = new Set(base.map((r) => r.id));
    st.select([...base, ...refs.filter((r) => !ids.has(r.id))]);
  }

  private dragVertex(d: Extract<Drag, { kind: 'vertex' }>, x: number, y: number) {
    const doc = useDoc.getState().doc;
    const item = d.ref.kind === 'path' ? doc.paths[d.ref.id] : doc.territories[d.ref.id];
    if (!item) return;
    const pts = item.points.slice();
    pts[d.index] = [nearX(editor.model!.geo, item.points[0][0], x), y];
    if (d.ref.kind === 'path') updateFeature('path', d.ref.id, { points: pts }, t('Edit path'), d.key);
    else updateFeature('territory', d.ref.id, { points: pts }, t('Edit border'), d.key);
  }

  // ------------------------------------------------------------ objects

  private placeObject(x: number, y: number) {
    const st = useEditor.getState();
    const geo = editor.model!.geo;
    const layer = useDoc.getState().doc.objectLayers.find((l) => l.id === st.activeObjectLayer);
    if (layer?.locked) {
      st.notify(t('Layer “{name}” is locked', { name: t(layer.name) }));
      return;
    }
    const o = newObject({ assetId: st.assetId!, x: geo.wrapX(x), y, size: st.stamp.share * mapSpan(editor.model!.W, editor.model!.H), name: '' });
    addObjects([o]);
    st.select([{ kind: 'object', id: o.id }]);
  }

  private stampAt(x: number, y: number, key: string) {
    const d = this.drag;
    if (d?.kind !== 'stamp') return;
    const st = useEditor.getState();
    const geo = editor.model!.geo;
    const span = mapSpan(editor.model!.W, editor.model!.H);
    const spacing = st.stamp.spacingShare * span;
    if (d.last && Math.hypot(geo.deltaX(d.last[0], x), y - d.last[1]) < spacing) return;
    d.last = [x, y];
    const s = st.stamp;
    const jitter = spacing * 0.25;
    const o = newObject({
      assetId: st.assetId!,
      x: geo.wrapX(x + (Math.random() - 0.5) * jitter),
      y: y + (Math.random() - 0.5) * jitter,
      size: s.share * span,
      scale: 1 + (Math.random() * 2 - 1) * s.randomScale,
      rotation: (Math.random() * 2 - 1) * s.randomRotation,
      flipX: s.randomFlip && Math.random() < 0.5,
    });
    useDoc.getState().commit(t('Stamp objects'), (dd) => ({ objects: { ...dd.objects, [o.id]: o } }), key);
  }

  // ------------------------------------------------------------ labels & peaks

  private labelDown(x: number, y: number) {
    const ctx = this.hitCtx();
    const st = useEditor.getState();
    const existing = hitAny(ctx, x, y);
    if (existing?.kind === 'label') {
      st.select([existing]);
      st.set({ focusLabel: existing.id });
      this.drag = { kind: 'move', start: [x, y], base: ctx.doc, refs: [existing], moved: false, key: uid('drag-') };
      return;
    }
    // a new label joins the chosen group and takes its look (any property can be set on it later)
    const group = nameGroup(ctx.doc, st.labelDefaults.group, NAME_GROUP.labels);
    const gs = groupStyle(group, mapLong(editor.model!.W, editor.model!.H));
    const l: MapLabel = {
      id: uid('label-'),
      text: t('New label'),
      x: ctx.geo.wrapX(x),
      y,
      size: gs.size,
      font: gs.font,
      color: gs.color,
      rotation: 0,
      letterSpacing: gs.font === 'display' ? 0.12 : 0.02,
      uppercase: gs.uppercase,
      italic: gs.italic,
      halo: gs.halo,
      curve: 0,
      opacity: 1,
      hidden: false,
      locked: false,
      group: group.id,
      own: [],
    };
    addFeature('label', l, t('Add label'));
    st.select([{ kind: 'label', id: l.id }]);
    st.set({ focusLabel: l.id });
  }

  private peakClick(x: number, y: number, remove: boolean) {
    const ctx = this.hitCtx();
    const st = useEditor.getState();
    const p = hitPeak({ ...ctx, layersVisible: { ...ctx.layersVisible, peaks: true } }, x, y, 14);
    if (remove) {
      if (p) removePeak(p.id);
      return;
    }
    if (p) {
      st.select([{ kind: 'peak', id: p.id }]);
      return;
    }
    const m = editor.model!;
    if (m.heightAt(x, y) <= m.seaLevel) {
      st.notify(t('Peaks can only be designated on land'));
      return;
    }
    const id = designatePeak(m.geo.wrapX(x), y);
    st.select([{ kind: 'peak', id }]);
  }

  // ------------------------------------------------------------ drawing (paths & territories)

  /** Whether the Mountain range tool is drawing crest lines. */
  private crestLines() {
    return this.tool === 'ridge' && useEditor.getState().rangeMode === 'lines';
  }

  /** Mark the point of a crest a line would branch from, when starting or ending one near it. */
  /** River tool: where the river's end would snap (a shore, or another river). */
  private showRiverSnap(x: number, y: number) {
    const at = riverSnapAt(editor.model!, useDoc.getState().doc.paths, [x, y], riverSnapRadius(editor.zoom));
    const prev = this.overlay().state.snap;
    const next = at && at.d > 0 ? at.at : null;
    if (prev === next || (prev && next && prev[0] === next[0] && prev[1] === next[1])) return;
    this.overlay().set({ snap: next });
    editor.requestRender();
  }

  private showCrestSnap(x: number, y: number) {
    const at = snapToCrest([x, y], CREST_SNAP_PX / editor.zoom);
    this.overlay().set({ snap: at ? at.at : null });
    editor.requestRender();
  }

  /** Show the crest lines of mountain ranges while drawing them. */
  syncCrests() {
    if (!editor.layers) return;
    const st = useEditor.getState();
    const crests = this.crestLines()
      ? Object.values(useDoc.getState().doc.ranges).map((r) => ({ lines: r.lines.map((l) => crestCurve(l.points)), active: r.id === st.activeRange }))
      : null;
    this.overlay().set({ crests, snap: crests ? this.overlay().state.snap : null });
    editor.requestRender();
  }

  private showDraft(points: Vec2[], cursor: Vec2 | null) {
    const t = this.draft?.tool ?? this.tool;
    const st = useEditor.getState();
    const color =
      t === 'river'
        ? hexToNumber(st.pathDefaults.river.color)
        : t === 'road' || t === 'border'
          ? hexToNumber(st.pathDefaults[t].color)
          : t === 'ridge'
            ? 0x3b2a1e
            : hexToNumber(st.territoryDefaults.color);
    this.overlay().set({ draft: { points, closed: t === 'territory', color, cursor } });
    editor.requestRender();
  }

  private finishFreehand(d: Extract<Drag, { kind: 'freehand' }>) {
    const tool = this.tool;
    if (d.moved && d.points.length >= 2) {
      // freehand stroke → simplified, editable spline
      // (a border led along a crest or a river is drawn roughly: the line between its points is found on the land)
      const loose = tool === 'border' && useEditor.getState().pathDefaults.border.follow !== 'free';
      let pts = simplifyPath(d.points, (loose ? 14 : 2.2) / editor.zoom);
      if (tool === 'territory' && pts.length > 3) {
        // a lasso that ends where it began must not repeat its first point
        const [fx, fy] = pts[0];
        const near = (p: Vec2) => Math.hypot(p[0] - fx, p[1] - fy) * editor.zoom < 14;
        while (pts.length > 3 && near(pts[pts.length - 1])) pts = pts.slice(0, -1);
      }
      this.draft = null;
      this.commitDrawing(tool, pts);
      this.overlay().set({ draft: null });
      editor.requestRender();
      return;
    }
    // click mode: add a vertex to the draft
    const p = d.points[0];
    if (!this.draft || this.draft.tool !== tool) this.draft = { tool, points: [] };
    const pts = this.draft.points;
    if (tool === 'territory' && pts.length >= 3) {
      const [fx, fy] = pts[0];
      if (Math.hypot(nearX(editor.model!.geo, fx, p[0]) - fx, p[1] - fy) * editor.zoom < 10) {
        this.finishDraft();
        return;
      }
    }
    pts.push(pts.length ? [nearX(editor.model!.geo, pts[0][0], p[0]), p[1]] : p);
    this.showDraft(pts, null);
  }

  private finishDraft() {
    const dr = this.draft;
    this.draft = null;
    this.overlay().set({ draft: null });
    editor.requestRender();
    if (!dr) return;
    this.commitDrawing(dr.tool, dr.points);
  }

  /** A drawn river and the valley it cuts, as one undo step. */
  private addRiverWithValley(p: PathFeature) {
    const model = editor.model!;
    const W = model.W;
    // the cells under the river's line, as wide as the river
    const cells = cellsAlong(model, sampleSpline(p.points, 6), p.width);
    const before = useDoc.getState().doc.paths;
    const after = { ...before, [p.id]: p };
    const setPaths = (paths: typeof before) => useDoc.setState((s) => ({ doc: { ...s.doc, paths }, revision: s.revision + 1 }));
    setPaths(after);
    const end = p.points[p.points.length - 1];
    const carve = erodeRiver(model, { fresh: cells.values(), wet: (x, y) => cells.has(y * W + x), mouth: [end[0], end[1]] });
    history.push({
      label: t('Draw river'),
      cost: carve ? [...carve.before.values(), ...carve.after.values()].reduce((a, t) => a + (t?.byteLength ?? 0), 2048) : 2048,
      undo: () => {
        if (carve) model.applyTiles(carve, 'before');
        setPaths(before);
      },
      redo: () => {
        if (carve) model.applyTiles(carve, 'after');
        setPaths(after);
      },
    });
    track('first_edit');
  }

  private cancelDraft() {
    this.draft = null;
    this.overlay().set({ draft: null });
    editor.requestRender();
  }

  private commitDrawing(tool: ToolId, raw: Vec2[]) {
    const st = useEditor.getState();
    const geo = editor.model!.geo;
    if (!raw.length) return;
    // normalise so the first point lies in [0, W)
    const shift = geo.wrapX(raw[0][0]) - raw[0][0];
    const pts = raw.map(([x, y]) => [x + shift, y] as Vec2);
    const zoom = editor.zoom;
    if (tool === 'ridge' && pts.length >= 2) {
      addCrestLine(pts, CREST_SNAP_PX / zoom);
      this.overlay().set({ snap: null });
    } else if (tool === 'border' && pts.length >= 2) {
      const def = st.pathDefaults.border;
      const model = editor.model!;
      const rivers = def.follow === 'river' ? Object.values(useDoc.getState().doc.paths).filter((p) => p.kind === 'river' && !p.hidden && p.points.length >= 2).map((p) => riverCurve(p.points)) : [];
      const land = { w: model.W, h: model.H, seaLevel: model.seaLevel, heightAt: (x: number, y: number) => model.heightAt(x, y) };
      const border: PathFeature = {
        id: uid('path-'),
        kind: 'border',
        points: routeThrough(land, pts, def.follow, rivers),
        width: def.share * mapSpan(model.W, model.H),
        color: def.color,
        style: def.style,
        taper: false,
        name: '',
        hidden: false,
        locked: false,
      };
      addFeature('path', border, t('Draw border'));
      st.select([{ kind: 'path', id: border.id }]);
    } else if ((tool === 'river' || tool === 'road') && pts.length >= 2) {
      const def = tool === 'river' ? st.pathDefaults.river : st.pathDefaults.road;
      // a river's mouth meets the sea, a lake or another river; one drawn on through a lake
      // goes on as a second river flowing out of it
      const snapped: SnappedRiver = tool === 'river' ? snapRiver(editor.model!, useDoc.getState().doc.paths, pts, riverSnapRadius(zoom)) : { points: pts };
      this.overlay().set({ snap: null });
      // a width on the map, the same whatever the zoom it is drawn at; a tributary starts narrower
      // than the river it joins, so it does not come out as wide as it, or as a thread
      const paths = useDoc.getState().doc.paths;
      const net = riverNet(paths);
      const widthFor = (r: SnappedRiver) => {
        const w = st.pathDefaults.river.widthM / (1000 * geo.kmPerCellY);
        const main = r.outlet?.kind === 'path' ? paths[r.outlet.id] : undefined;
        if (!main || r.outlet?.kind !== 'path' || main.kind !== 'river') return w;
        const mc = riverCurve(main.points);
        return Math.min(w, 0.6 * widthAt(main, r.outlet.t, net, curveLengths(mc)[mc.length - 1]));
      };
      const make = (r: SnappedRiver): PathFeature => ({
        id: uid('path-'),
        kind: tool,
        points: r.points,
        ...(r.outlet ? { outlet: r.outlet } : {}),
        width: tool === 'river' ? widthFor(r) : st.pathDefaults.road.share * mapSpan(editor.model!.W, editor.model!.H),
        ...(tool === 'river' ? { physicalWidth: true } : {}),
        color: def.color,
        style: tool === 'road' ? st.pathDefaults.road.style : 'solid',
        taper: tool === 'river' ? st.pathDefaults.river.taper : false,
        name: '',
        hidden: false,
        locked: false,
      });
      const all = [snapped, ...(snapped.more ?? [])].filter((r) => r.points.length >= 2).map(make);
      if (!all.length) return;
      if (tool === 'river' && st.riverCarve) for (const p of all) this.addRiverWithValley(p);
      else if (all.length > 1) addFeatures('path', all, t('Draw river'));
      else addFeature('path', all[0], tool === 'river' ? t('Draw river') : t('Draw road'));
      st.select(all.map((p) => ({ kind: 'path' as const, id: p.id })));
    } else if (tool === 'territory' && pts.length >= 3) this.addTerritory(pts);
  }

  /** A new territory with this outline; with `seed`, one filled between the borders around that point. */
  private addTerritory(pts: Vec2[], seed?: Vec2) {
    const st = useEditor.getState();
    const zoom = editor.zoom;
    const d = st.territoryDefaults;
    const count = Object.keys(useDoc.getState().doc.territories).length;
    const terr: Territory = {
      id: uid('terr-'),
      name: t('New realm {n}', { n: count + 1 }),
      type: d.type,
      points: pts,
      color: d.color,
      fillOpacity: 0.22,
      borderColor: darken(d.color),
      borderStyle: d.borderStyle,
      borderWidth: 2,
      showLabel: true,
      labelSize: 26 / zoom,
      labelPos: null,
      description: '',
      hidden: false,
      locked: false,
      // (its edge is the borders and the shore: no line of its own over them)
      ...(seed ? { seed, fillOnly: true } : {}),
    };
    // one more piece of the selected territory's realm (an island of it): its name and colours, and its name on the map only where it lies far from the rest
    const host = d.piece && st.selection.length === 1 && st.selection[0].kind === 'territory' ? useDoc.getState().doc.territories[st.selection[0].id] : null;
    if (host) {
      terr.showLabel = false;
      terr.labelSize = autoNameSize(pts, host.labelSize);
      useDoc.getState().commit(t('Draw territory'), (doc) => ({ territories: joinRealm({ ...doc.territories, [terr.id]: terr }, [terr.id], host.id, () => uid('realm-')) }));
    } else addFeature('territory', terr, t('Draw territory'));
    st.select([{ kind: 'territory', id: terr.id }]);
  }

  /** Territory tool, filling: the land under the click, as far as the borders and the shore, becomes a realm. */
  private fillRealm(x: number, y: number) {
    const st = useEditor.getState();
    const px = editor.model!.geo.wrapX(x);
    const { region, taken } = fillAt(px, y);
    if (taken) {
      st.select([{ kind: 'territory', id: taken.id }]);
      st.notify(t('This land is a realm already: {name}.', { name: taken.name }));
      return;
    }
    if (!region || region.points.length < 3) {
      st.notify(t('Click on land: a realm is filled as far as the borders and the shore.'));
      return;
    }
    this.addTerritory(region.points, [px, y]);
  }

  // ------------------------------------------------------------ measuring

  private measureClick(x: number, y: number) {
    if (this.measureDone) {
      this.measure = [];
      this.measureDone = false;
    }
    const geo = editor.model!.geo;
    this.measure.push(this.measure.length ? [nearX(geo, this.measure[this.measure.length - 1][0], x), y] : [x, y]);
    this.showMeasure(null);
  }

  // ------------------------------------------------------------ viewer (read-only) input

  /** One finger pans, two pinch to zoom; a tap shows what is there. Nothing is edited. */
  private viewerDown(e: PointerEvent) {
    this.touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (this.touches.size === 2) {
      const [a, b] = [...this.touches.values()];
      this.pinch = { dist: Math.hypot(a[0] - b[0], a[1] - b[1]), mx: (a[0] + b[0]) / 2, my: (a[1] + b[1]) / 2 };
      this.tap = null;
    } else if (this.touches.size === 1) this.tap = { x: e.clientX, y: e.clientY, t: performance.now() };
  }

  private viewerMove(e: PointerEvent) {
    const prev = this.touches.get(e.pointerId)!;
    this.touches.set(e.pointerId, [e.clientX, e.clientY]);
    const cam = editor.renderer!.camera;
    const rect = this.canvas!.getBoundingClientRect();
    const pv = editor.projView;
    if (pv) {
      if (this.pinch && this.touches.size >= 2) {
        const [a, b] = [...this.touches.values()];
        const dist = Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1]));
        const mx = (a[0] + b[0]) / 2;
        const my = (a[1] + b[1]) / 2;
        this.syncProjection(pv.drag(mx - this.pinch.mx, my - this.pinch.my));
        pv.zoomAt(mx - rect.left, my - rect.top, dist / this.pinch.dist);
        this.pinch = { dist, mx, my };
      } else {
        this.syncProjection(pv.drag(e.clientX - prev[0], e.clientY - prev[1]));
        if (this.tap && Math.hypot(e.clientX - this.tap.x, e.clientY - this.tap.y) > 8) this.tap = null;
      }
      return;
    }
    if (this.pinch && this.touches.size >= 2) {
      const [a, b] = [...this.touches.values()];
      const dist = Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1]));
      const mx = (a[0] + b[0]) / 2;
      const my = (a[1] + b[1]) / 2;
      cam.pan(mx - this.pinch.mx, my - this.pinch.my);
      cam.zoomAt(mx - rect.left, my - rect.top, dist / this.pinch.dist, false);
      this.pinch = { dist, mx, my };
    } else {
      cam.pan(e.clientX - prev[0], e.clientY - prev[1]);
      if (this.tap && Math.hypot(e.clientX - this.tap.x, e.clientY - this.tap.y) > 8) this.tap = null;
    }
    editor.renderer!.viewChanged();
  }

  private viewerUp(e: PointerEvent) {
    this.touches.delete(e.pointerId);
    if (this.touches.size < 2) this.pinch = null;
    const tap = this.tap;
    this.tap = null;
    if (!tap || this.touches.size || performance.now() - tap.t > 500 || !editor.model) return;
    const w = this.world(e);
    if (!w) return;
    const [x, y] = w;
    const hit = hitAny(this.hitCtx(), x, y);
    if (hit) useEditor.getState().select([hit]);
    else {
      useEditor.getState().select([]);
      void inspectAt(x, y);
    }
    // a tap asks "what is here?": show the answer even if the panel is tucked away
    if (useEditor.getState().panelHidden) togglePanel(true);
  }

  /** Update the pointer's look (e.g. when placing the tracing picture starts or ends). */
  refreshCursor() {
    this.updateCursorStyle();
  }

  /** Re-label the measurement (e.g. after the display units changed). */
  refreshMeasure() {
    if (this.measure.length && editor.model) this.showMeasure(null);
  }

  private showMeasure(cursor: Vec2 | null) {
    const geo = editor.model!.geo;
    const pts = cursor && this.measure.length ? [...this.measure, [nearX(geo, this.measure[this.measure.length - 1][0], cursor[0]), cursor[1]] as Vec2] : this.measure;
    const arcs: Vec2[][] = [];
    const labels: { x: number; y: number; text: string }[] = [];
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1];
      const [bx, by] = pts[i];
      const km = geo.distanceKm(ax, ay, bx, by);
      total += km;
      const arc = geo.greatCircle(ax, ay, bx, by, 64);
      arcs.push(arc);
      const mid = arc[Math.floor(arc.length / 2)];
      if (pts.length > 2) labels.push({ x: mid[0], y: mid[1], text: formatLength(km, useEditor.getState().units) });
    }
    if (pts.length >= 2) {
      const last = pts[pts.length - 1];
      labels.push({ x: last[0], y: last[1] - 6 / editor.zoom, text: pts.length > 2 ? t('Total {len}', { len: formatLength(total, useEditor.getState().units) }) : formatLength(total, useEditor.getState().units) });
    }
    this.overlay().set({ measure: pts.length ? { points: pts, arcs, labels } : null });
    editor.requestRender();
  }

  private clearMeasure() {
    this.measure = [];
    this.measureDone = false;
    this.overlay().set({ measure: null });
    editor.requestRender();
  }

  // ------------------------------------------------------------ keyboard

  private onKeyDown = (e: KeyboardEvent) => {
    if (isTyping(e)) return;
    if (e.key === '\\' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      togglePanel();
      return;
    }
    // the viewer has no editing shortcuts; Escape still clears what is shown
    if (useEditor.getState().readOnly) {
      if (e.key === 'Escape') useEditor.getState().deselect();
      return;
    }
    this.shift = e.shiftKey;
    this.alt = e.altKey;
    const st = useEditor.getState();
    const mod = e.metaKey || e.ctrlKey;
    const k = e.key;
    if (k === ' ') {
      if (!this.spaceDown) {
        this.spaceDown = true;
        this.updateCursorStyle();
        this.updateBrushCursor();
      }
      e.preventDefault();
      return;
    }
    if (mod) {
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
        duplicateRefs(st.selection, 12 / editor.zoom);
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
      return;
    }
    if (k === 'Escape' && st.referenceEdit) {
      st.set({ referenceEdit: false });
      return;
    }
    if (k === 'Escape') {
      if (st.tool === 'area') areaCancel();
      if (this.draft) this.cancelDraft();
      else if (this.tool === 'measure') this.clearMeasure();
      // (working inside a detail area: Esc leaves it, once nothing is selected)
      else if (st.insideArea && !st.selection.length) st.set({ insideArea: null });
      else st.deselect();
      return;
    }
    if (k === 'Enter') {
      if (this.draft) this.finishDraft();
      else if (this.tool === 'measure') {
        this.measureDone = true;
        this.showMeasure(null);
      }
      return;
    }
    if (k === 'Delete' || k === 'Backspace') {
      if (this.draft) {
        this.draft.points.pop();
        if (!this.draft.points.length) this.cancelDraft();
        else this.showDraft(this.draft.points, null);
      } else if (st.selection.length) deleteRefs(st.selection);
      // placing sources: the source being edited goes, with its rivers and lakes
      else if (st.tool === 'river' && st.riverMode === 'source' && st.activeSource) deleteSource(st.activeSource);
      e.preventDefault();
      return;
    }
    if (k.startsWith('Arrow') && st.selection.length) {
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
      return;
    }
    if (k === '[' || k === ']' || k === '{' || k === '}') {
      const up = k === ']' || k === '}';
      const g = brushGroupOf(st.tool);
      if (g) {
        const b = st.brushes[g];
        if (e.shiftKey) st.setBrush(g, { strength: clamp(b.strength + (up ? 0.05 : -0.05), 0.01, 1) });
        else st.setBrush(g, { radiusKm: clampRadius(b.radiusKm * (up ? 1.15 : 1 / 1.15), g) });
      } else if (st.tool === 'object') {
        st.set({ stamp: { ...st.stamp, share: clamp(st.stamp.share * (up ? 1.15 : 1 / 1.15), ICON_SHARE_MIN, ICON_SHARE_MAX) } });
        this.updateStampPreview();
        editor.requestRender();
      }
      return;
    }
    if (st.tool === 'paint' && /^[1-8]$/.test(k)) {
      st.set({ biome: Number(k) - 1 });
      st.notify(t('Biome: {name}', { name: t(BIOMES[Number(k) - 1].name) }));
      return;
    }
    const map: Record<string, ToolId> = {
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
    };
    const tool = map[k.toLowerCase()];
    if (tool && !e.altKey) {
      st.setTool(tool);
      return;
    }
    if (k === '?') st.set({ dialog: 'shortcuts' });
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.shift = e.shiftKey;
    this.alt = e.altKey;
    if (e.key === ' ') {
      this.spaceDown = false;
      this.updateCursorStyle();
      this.updateBrushCursor();
    }
    if (e.key === 'Shift' || e.key === 'Alt') this.updateBrushCursor();
  };
}

function darken(hex: string): string {
  const v = hex.replace('#', '');
  const f = (i: number) => Math.round(parseInt(v.slice(i, i + 2), 16) * 0.55).toString(16).padStart(2, '0');
  return `#${f(0)}${f(2)}${f(4)}`;
}

/** The level of the lake at a point, where the map shows its water. */
function lakeLevelAt(m: TerrainModel, x: number, y: number): number | null {
  if (y < 0 || y >= m.H) return null;
  const { depth, level } = lakeDepthAt(m, m.geo.wrapX(x), y);
  return depth > 0 ? level : null;
}

/**
 * Lakes follow edits of the ground, in the same undo step: an edit's height changes, plus how
 * the lakes near it changed (none for the Lake tool's own edits, which shape lakes themselves).
 */
function withLakes(changes: TileChange[], model: TerrainModel): TileChange[] {
  if (changes.some((c) => c.layer === 'lake')) return changes;
  const out = [...changes];
  for (const c of changes) {
    const lc = c.layer === 'height' ? lakesFollowGround(model, c) : null;
    if (lc) out.push(lc);
  }
  return out;
}

/**
 * Push several raster changes (e.g. water and the valley it cut) as one undo step (`extra`: what
 * else its undo and redo do, after the rasters: the detail areas that followed the land).
 */
export function pushTileChanges(changes: TileChange[], label: string, model = editor.model!, extra: { undo(): void; redo(): void } | null = null) {
  changes = withLakes(changes, model);
  // water sources whose water the edit touched run again, in the same undo step
  const water = model === editor.model ? sourcesFollowGround(model, changes) : null;
  if (water) changes.push(...water.changes);
  let bytes = 0;
  for (const c of changes) for (const v of [...c.before.values(), ...c.after.values()]) bytes += v?.byteLength ?? 0;
  history.push({
    label,
    cost: bytes,
    undo: () => {
      for (const c of changes.slice().reverse()) model.applyTiles(c, 'before');
      if (water) setWater(water.before);
      extra?.undo();
    },
    redo: () => {
      for (const c of changes) model.applyTiles(c, 'after');
      if (water) setWater(water.after);
      extra?.redo();
    },
  });
  track('first_edit');
}

/** Push a raster change onto the undo stack. */
export function pushTileChange(change: TileChange, label: string, model = editor.model!) {
  if (change.layer === 'height') {
    // lakes and water sources follow the new ground
    pushTileChanges([change], label, model);
    return;
  }
  let bytes = 0;
  for (const v of change.before.values()) bytes += v?.byteLength ?? 0;
  for (const v of change.after.values()) bytes += v?.byteLength ?? 0;
  history.push({
    label,
    cost: bytes,
    undo: () => model.applyTiles(change, 'before'),
    redo: () => model.applyTiles(change, 'after'),
  });
  track('first_edit');
}

useDoc.subscribe((s, prev) => {
  if (s.doc.ranges !== prev.doc.ranges) tools.syncCrests();
  if (s.doc.sources !== prev.doc.sources) tools.syncSources();
});

/** How close to a source (screen px) a press picks it. */
const SOURCE_HIT_PX = 12;

/** How close to a crest (screen px) a new line's end joins it. */
const CREST_SNAP_PX = 14;
/** How close to a shore or another river (screen px) a river's end snaps to it. */
const RIVER_SNAP_PX = 24;
/** The snapping distance in world cells at a zoom: the screen distance, kept to 3 … 15 cells. */
const riverSnapRadius = (zoom: number) => Math.min(15, Math.max(3, RIVER_SNAP_PX / zoom));

export const tools = new ToolController();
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

/** Keep a brush radius within what makes sense for the open map. */
/** The names of the brushes' steps in the history. */
const STROKE_NAMES = (): Record<TerrainOp, string> => ({
  raise: t('Raise terrain'),
  lower: t('Lower terrain'),
  smooth: t('Smooth terrain'),
  flatten: t('Flatten terrain'),
  ridge: t('Build mountains'),
  paint: t('Paint biome'),
  erase: t('Erase biome'),
  fogHide: t('Hide with fog'),
  fogReveal: t('Reveal fog'),
  waterPaint: t('Paint river'),
  waterErase: t('Erase water'),
});

function clampRadius(km: number, group: string): number {
  const geo = (group === 'terrain' && areaLands.inside?.model.geo) || editor.model?.geo;
  const r = geo ? brushRange(geo, group) : { min: 5, max: 6000 };
  return clamp(km, r.min, r.max);
}

/**
 * A symbol resized by one of its handles, as in drawing programs: the opposite side or corner stays
 * put (Alt: the centre); a corner keeps the artwork's proportions (Shift: free), a side stretches it
 * one way. `x`, `y` is the pointer; `min` the smallest size, world units.
 */
function resizeObject(o: MapObject, handle: number, x: number, y: number, free: boolean, fromCentre: boolean, min: number): Partial<MapObject> {
  const { w, h } = objectSize(o);
  const [sx, sy] = HANDLE_DIRS[handle];
  const a = (o.rotation * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  // the pointer in the symbol's own frame
  const dx = x - o.x;
  const dy = y - o.y;
  const px = dx * c + dy * s;
  const py = -dx * s + dy * c;
  const ax = fromCentre ? 0 : -sx * (w / 2);
  const ay = fromCentre ? 0 : -sy * (h / 2);
  const span = fromCentre ? 2 : 1;
  let nw = sx ? Math.max(min, (sx * (px - ax)) * (fromCentre ? span : 1)) : w;
  let nh = sy ? Math.max(min, (sy * (py - ay)) * (fromCentre ? span : 1)) : h;
  const corner = sx !== 0 && sy !== 0;
  if (corner && !free) {
    // proportional: the pointer's reach along the diagonal
    const k = Math.max(min / Math.min(w, h), (nw / w + nh / h) / 2);
    nw = w * k;
    nh = h * k;
  }
  // the new centre, in the symbol's frame, then on the map
  const cx = sx && !fromCentre ? ax + (sx * nw) / 2 : 0;
  const cy = sy && !fromCentre ? ay + (sy * nh) / 2 : 0;
  const scale = nw / Math.max(1e-9, o.size);
  const stretch = (o.stretch ?? 1) * (nh / h) / (nw / w);
  return {
    x: o.x + cx * c - cy * s,
    y: o.y + cx * s + cy * c,
    scale: Math.round(scale * 10000) / 10000,
    stretch: Math.abs(stretch - 1) < 0.005 ? undefined : Math.round(stretch * 1000) / 1000,
  };
}

