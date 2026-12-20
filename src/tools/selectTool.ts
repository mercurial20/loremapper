import { handleCursor, HANDLE_DIRS, objectSize, rotateHandle } from '../assets/objectGeometry';
import { uid } from '../core/math';
import { moveRefs, updateFeature, updateObjects } from '../editor/commands';
import { editor } from '../editor/Editor';
import { pickRegionAt } from '../editor/geography/inspect';
import { areaLakeAt, selectAreaLake } from '../editor/areaLakes';
import { areaLands } from '../editor/areaLands';
import { buildingAt, scaleAt } from '../editor/buildings';
import { buildingsOf } from '../model/buildings';
import { track } from '../analytics';
import { areaAt, enterArea, flyToSettlement } from '../editor/areas';
import { pickLake } from '../editor/lakes';
import { fixedOutline } from '../model/curves';
import { pathLayerOf, pathShown } from '../model/layers';
import { roadSnapAt } from '../model/roadSnap';
import type { MapDocument, MapObject, PathFeature, PathOutlet, SelectionRef, Territory, Vec2 } from '../model/types';
import { pathFraction } from '../render/NameLayer';
import { territoryLabelPos } from '../render/TerritoryLayer';
import { useDoc } from '../store/docStore';
import { togglePanel, useEditor } from '../store/editorStore';
import { lakeAt, lakeDepthAt } from '../terrain/lakes';
import { riverSnapAt } from '../terrain/riverSnap';
import { hitAbove, hitAny, hitPath, hitVertex, insertionIndex, lineDistance, nearX, objectHandleHit } from './hitTest';
import type { BuildingTool } from './buildingTool';
import type { PointerLook } from './pointerLook';
import { BUILDING_PICK_PX, riverSnapRadius, ROAD_SNAP_PX, snaps } from './reach';
import type { Gesture, Session } from './session';
import { t } from '../i18n';

/** How near the selected line a double click must fall, screen px, to put a point into it where a detail area lies under the pointer (farther off, the area is entered). */
const ON_LINE_PX = 14;

interface MoveDrag {
  start: Vec2;
  base: MapDocument;
  refs: SelectionRef[];
  moved: boolean;
  key: string;
  toggle?: boolean;
}
interface MarqueeDrag {
  start: Vec2;
  additive: boolean;
}
interface VertexDrag {
  ref: SelectionRef;
  index: number;
  key: string;
}
/** The name of the selected symbol (moved beside it) or river or road (slid along it). */
interface NameDrag {
  ref: SelectionRef;
  start: Vec2;
  orig: Vec2;
  key: string;
}

/**
 * The Select tool: picks what is under the pointer, and moves, turns and sizes what is picked, its
 * points and its name. In a detail place it picks the buildings and the plots as the Building
 * tool does (see BuildingTool), so what stands there is picked with the same click as a road.
 */
export function selectTool(s: Session, look: PointerLook, building: BuildingTool) {
  function selectDown(e: PointerEvent, x: number, y: number) {
    const st = useEditor.getState();
    const ctx = s.hitCtx();
    const doc = ctx.doc;
    const sel = st.selection;
    const key = uid('drag-');
    // handles of a single selection
    if (sel.length === 1) {
      const ref = sel[0];
      const named = selectedNameAt(x, y);
      if (named) {
        const o = named.kind === 'object' ? doc.objects[named.id] : null;
        const at: Vec2 = o ? editor.layers!.names.offsetOf(o) : [0, 0];
        s.drag = naming({ ref: named, start: [x, y], orig: at, key });
        return;
      }
      if (ref.kind === 'object' && doc.objects[ref.id] && !doc.objects[ref.id].locked) {
        const o = doc.objects[ref.id];
        const h = objectHandleHit(ctx, ref.id, x, y, rotateHandle(o, ctx.zoom));
        if (h === 'rotate') {
          s.drag = rotating({ id: ref.id, key });
          return;
        }
        if (typeof h === 'number') {
          s.drag = resizing({ id: ref.id, handle: h, orig: o, key });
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
            s.drag = vertexDrag({ ref, index: vi, key });
            return;
          }
          if (ref.kind === 'territory') {
            const [lx, ly] = territoryLabelPos(item as Territory);
            if (Math.hypot(nearX(ctx.geo, lx, x) - lx, y - ly) < 8 / ctx.zoom) {
              s.drag = anchoring({ id: ref.id, key });
              return;
            }
          }
        }
      }
    }
    // (a name on the map stands for what it names)
    // (a settlement's mark: a click on it brings the view to the settlement; the mark is there only
    // while its houses and streets are too small to see, so it comes before what lies under it)
    const town = editor.layers!.settlements.hit(x, y);
    if (town) {
      flyToSettlement(town);
      return;
    }
    // (Ctrl or Cmd + drag: a frame, wherever it begins, for in a town all the ground is houses, plots and streets)
    if (e.ctrlKey || e.metaKey) {
      if (!e.shiftKey) letGo();
      s.drag = marquee({ start: [x, y], additive: e.shiftKey });
      return;
    }
    const above = hitAbove(ctx, x, y);
    if (!above && pressBuilt(e, x, y)) return;
    const hit = above ?? hitAny(ctx, x, y) ?? editor.layers!.names.hit(x, y);
    if (!hit) {
      if (!e.shiftKey) letGo();
      s.drag = marquee({ start: [x, y], additive: e.shiftKey });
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
    if (movable.length) s.drag = moving({ start: [x, y], base: doc, refs: movable, moved: false, key, toggle });
  }

  /**
   * Whether a press here takes hold of what is already selected: one of its handles or points,
   * its name, the thing itself, a building or the plot picked. Under a finger only such a press
   * is dragged by the tool; from anywhere else a finger moves the map (see fingers.ts).
   */
  function holds(x: number, y: number): boolean {
    const st = useEditor.getState();
    const ctx = s.hitCtx();
    const doc = ctx.doc;
    const sel = st.selection;
    if (sel.length === 1) {
      const ref = sel[0];
      if (selectedNameAt(x, y)) return true;
      if (ref.kind === 'object' && doc.objects[ref.id] && objectHandleHit(ctx, ref.id, x, y, rotateHandle(doc.objects[ref.id], ctx.zoom)) !== null) return true;
      if (ref.kind === 'path' || ref.kind === 'territory') {
        const item = ref.kind === 'path' ? doc.paths[ref.id] : doc.territories[ref.id];
        if (item && hitVertex(ctx.geo, item.points, x, y, ctx.zoom) >= 0) return true;
      }
    }
    if (st.buildingPick.length) {
      const house = buildingAt(x, y, (BUILDING_PICK_PX / editor.zoom) * scaleAt(y).my);
      if (house && st.buildingPick.some((r) => r.id === house.b.id)) return true;
    }
    if (st.plot && building.plotPickAt(x, y)?.p.id === st.plot.id) return true;
    const hit = hitAbove(ctx, x, y) ?? hitAny(ctx, x, y) ?? editor.layers!.names.hit(x, y);
    return !!hit && sel.some((r) => r.id === hit.id);
  }

  /** Nothing selected or picked any more: no line, symbol or realm, no building, no plot. */
  function letGo() {
    const st = useEditor.getState();
    st.select([]);
    if (st.buildingPick.length || st.plot) st.set({ buildingPick: [], plot: null });
  }

  /**
   * A press on what stands in a detail place, as the Building tool picks it (see buildingPicking.ts):
   * a building under the pointer, or a few pixels off it where no road is under the pointer; else
   * the plot under it (a garden, a yard, a field, a square), where no road or river is. It is
   * picked alone (Shift: a building is added to those picked, or taken out of them), dragged it is
   * moved, and a click on the one picked lets go of it. True: something was pressed.
   */
  function pressBuilt(e: PointerEvent, x: number, y: number): boolean {
    const st = useEditor.getState();
    const exact = buildingAt(x, y);
    if (!exact && hitPath(s.hitCtx(), x, y)) return false;
    const house = exact ?? buildingAt(x, y, (BUILDING_PICK_PX / editor.zoom) * scaleAt(y).my);
    // (what else was selected, and a land, sea or lake looked at, is let go of)
    if (house) {
      st.deselect();
      if (st.plot) st.set({ plot: null });
      s.drag = building.press(e, x, y, house, true);
      track('select_built', { what: 'building' });
      return true;
    }
    const plot = building.plotPickAt(x, y);
    if (!plot) return false;
    st.deselect();
    if (st.buildingPick.length) st.set({ buildingPick: [] });
    s.drag = building.plotPress(e, x, y, plot, true);
    track('select_built', { what: 'plot' });
    return true;
  }

  /** The selection dragged to a new place (a press that does not move is a click on it). */
  function moving(d: MoveDrag): Gesture {
    return {
      kind: 'move',
      move(_e, x, y) {
        const geo = editor.model!.geo;
        const dx = geo.deltaX(d.start[0], x);
        const dy = y - d.start[1];
        if (!d.moved && Math.hypot(dx, dy) * editor.zoom < 3) return;
        d.moved = true;
        moveRefs(d.refs, dx, dy, d.base, d.key);
      },
      end() {
        if (!d.moved && d.toggle) useEditor.getState().select([]);
        else if (!d.moved && d.refs.length && !s.shift) {
          // plain click on an already-selected item: narrow selection to it
          const hit = hitAny(s.hitCtx(), s.pointer.x, s.pointer.y);
          if (hit) useEditor.getState().select([hit]);
        }
      },
    };
  }

  function marquee(d: MarqueeDrag): Gesture {
    return {
      kind: 'marquee',
      move(_e, x, y) {
        s.overlay().set({ marquee: { x0: d.start[0], y0: d.start[1], x1: nearX(editor.model!.geo, d.start[0], x), y1: y } });
        editor.requestRender();
      },
      end: () => finishMarquee(d),
    };
  }

  function rotating(d: { id: string; key: string }): Gesture {
    return {
      kind: 'rotate',
      move(e, x, y) {
        const o = useDoc.getState().doc.objects[d.id];
        if (!o) return;
        let ang = (Math.atan2(nearX(editor.model!.geo, o.x, x) - o.x, -(y - o.y)) * 180) / Math.PI;
        if (e.shiftKey) ang = Math.round(ang / 15) * 15;
        updateObjects([d.id], { rotation: Math.round(ang * 10) / 10 }, t('Rotate'), d.key);
      },
    };
  }

  /** A resize handle (0–3 corners, 4–7 sides) of a symbol dragged, from the symbol as it was. */
  function resizing(d: { id: string; handle: number; orig: MapObject; key: string }): Gesture {
    return {
      kind: 'resize',
      move(e, x, y) {
        updateObjects([d.id], resizeObject(d.orig, d.handle, nearX(editor.model!.geo, d.orig.x, x), y, e.shiftKey, e.altKey, 3 / editor.zoom), t('Resize'), d.key);
      },
    };
  }

  function vertexDrag(d: VertexDrag): Gesture {
    return { kind: 'vertex', move: (_e, x, y) => dragVertex(d, x, y), end: () => endVertex(d) };
  }

  function naming(d: NameDrag): Gesture {
    return { kind: 'name', move: (_e, x, y) => dragName(d, x, y) };
  }

  function anchoring(d: { id: string; key: string }): Gesture {
    return {
      kind: 'labelAnchor',
      move(_e, x, y) {
        const terr = useDoc.getState().doc.territories[d.id];
        if (terr) updateFeature('territory', d.id, { labelPos: [nearX(editor.model!.geo, terr.points[0][0], x), y] }, t('Move territory label'), d.key);
      },
    };
  }

  /** The free pointer: what it is over is marked, and over a handle or a name of the selection it says so. */
  function hover(x: number, y: number) {
    if (s.tool !== 'select') return;
    updateHover(x, y);
    // over a resize or rotate handle of the selected symbol: a cursor that says so
    const sel = useEditor.getState().selection;
    let hc: string | null = null;
    if (sel.length === 1 && sel[0].kind === 'object') {
      const o = useDoc.getState().doc.objects[sel[0].id];
      if (o && !o.locked) {
        const ctx = s.hitCtx();
        const h = objectHandleHit(ctx, o.id, x, y, rotateHandle(o, ctx.zoom));
        hc = h === 'rotate' ? 'grab' : typeof h === 'number' ? handleCursor(h, o.rotation) : null;
      }
    }
    // over the name of what is selected: it can be moved
    if (!hc && selectedNameAt(x, y)) hc = 'move';
    if (hc !== s.handleCursor) {
      s.handleCursor = hc;
      look.updateCursorStyle();
    }
  }

  /**
   * A double click: a control point put into the selected path or territory; or, in a detail
   * area that is not the one being worked in, the area entered. (On the selected line itself the
   * point comes first, in an area or not: the line is being worked on.)
   */
  function dblclick(x: number, y: number) {
    const st = useEditor.getState();
    const place = st.readOnly ? null : areaAt(x, y);
    const enter = place && place.id !== st.insideArea ? place : null;
    // insert a control point on the selected path / territory
    const sel = st.selection;
    const ref = sel.length === 1 ? sel[0] : null;
    const doc = useDoc.getState().doc;
    const item = ref?.kind === 'path' ? doc.paths[ref.id] : ref?.kind === 'territory' ? doc.territories[ref.id] : null;
    // (an outline traced between borders, or a very long one, has no points to edit by hand)
    const editable = !!ref && !!item && !item.locked && !(ref.kind === 'territory' && fixedOutline(item as Territory));
    const px = item ? nearX(editor.model!.geo, item.points[0][0], x) : x;
    if (enter && !(editable && lineDistance(item!.points, px, y, ref!.kind === 'territory') <= ON_LINE_PX / editor.zoom)) {
      enterArea(enter.id, 'double_click');
      return;
    }
    if (!ref || !item || !editable) return;
    const idx = insertionIndex(item.points, px, y, ref.kind === 'territory');
    const pts = item.points.slice();
    pts.splice(idx, 0, [px, y]);
    if (ref.kind === 'path') updateFeature('path', ref.id, { points: pts }, t('Add point'));
    else updateFeature('territory', ref.id, { points: pts }, t('Add point'));
  }

  /** The single selected symbol, river or road, when its name is under the pointer (and it is not locked). */
  function selectedNameAt(x: number, y: number): SelectionRef | null {
    const sel = useEditor.getState().selection;
    if (sel.length !== 1 || (sel[0].kind !== 'object' && sel[0].kind !== 'path')) return null;
    const doc = useDoc.getState().doc;
    const item = sel[0].kind === 'object' ? doc.objects[sel[0].id] : doc.paths[sel[0].id];
    if (!item || item.locked) return null;
    const hit = editor.layers!.names.hit(x, y);
    return hit && hit.id === sel[0].id ? sel[0] : null;
  }

  /** A symbol's name moved beside it; a river's or road's slid along it. */
  function dragName(d: NameDrag, x: number, y: number) {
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

  function updateHover(x: number, y: number) {
    const hit = hitAny(s.hitCtx(), x, y) ?? editor.layers!.names.hit(x, y);
    const cur = s.overlay().state.hover;
    if ((hit?.id ?? null) !== (cur?.id ?? null)) {
      s.overlay().set({ hover: hit });
      editor.requestRender();
    }
  }

  /**
   * Select tool, a click on no object: the lake there, or else the landmass or water body. A click
   * on what is already selected lets it go.
   */
  function pickTerrain(x: number, y: number) {
    const model = editor.model!;
    const st = useEditor.getState();
    if (st.panelHidden) togglePanel(true);
    const wx = model.geo.wrapX(x);
    // (a lake made in a detail area: on the area's grid, where the world has no water)
    const own = areaLakeAt(wx, y);
    if (own) {
      const [ax, ay] = own.land.toArea(wx, y);
      if (lakeDepthAt(own.land.model, ax, ay).depth > 0) {
        const cur = st.selectedLake ? areaLakeAt(st.selectedLake[0], st.selectedLake[1]) : null;
        if (cur && cur.land === own.land && cur.cell[0] === own.cell[0] && cur.cell[1] === own.cell[1]) st.deselect();
        else selectAreaLake(own);
        return;
      }
    }
    // (where a detail area is shown, a lake of the world lies as the area draws it, its shore along
    // the area's own ground: the water under the click is asked of the area)
    const shown = areaLands.shownAt(wx, y);
    const wet = shown ? lakeDepthAt(shown.model, ...shown.toArea(wx, y)).depth > 0 : lakeDepthAt(model, wx, y).depth > 0;
    if (wet) {
      const cells = lakeAt(model, wx, y);
      if (cells.length) {
        pickLake(cells, [Math.floor(wx), Math.floor(y)]);
        return;
      }
    }
    void pickRegionAt(wx, y);
  }

  function finishMarquee(d: MarqueeDrag) {
    const m = s.overlay().state.marquee;
    s.overlay().set({ marquee: null });
    editor.requestRender();
    const click = !m || (Math.abs(m.x1 - m.x0) * editor.zoom < 3 && Math.abs(m.y1 - m.y0) * editor.zoom < 3);
    if (click || !m) {
      // a click on no object: the lake, landmass or water body there
      if (!d.additive) pickTerrain(d.start[0], d.start[1]);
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
    const st = useEditor.getState();
    // (buildings in the frame are picked, as the Building tool's frame picks them: the streets about them are not)
    const kept = d.additive ? st.buildingPick : [];
    const have = new Set(kept.map((r) => r.id));
    const houses: { area: string; id: string }[] = [];
    for (const a of Object.values(doc.areas)) for (const b of Object.values(buildingsOf(a))) if (inside(b.x, b.y) && !have.has(b.id)) houses.push({ area: a.id, id: b.id });
    if (houses.length) {
      st.set({ selection: [], plot: null, buildingPick: [...kept, ...houses] });
      track('select_built', { what: 'frame' });
      return;
    }
    const refs: SelectionRef[] = [];
    const lockedLayers = new Set(doc.objectLayers.filter((l) => l.locked || !l.visible).map((l) => l.id));
    for (const o of Object.values(doc.objects)) if (!o.hidden && !lockedLayers.has(o.layerId) && inside(o.x, o.y)) refs.push({ kind: 'object', id: o.id });
    for (const l of Object.values(doc.labels)) if (!l.hidden && inside(l.x, l.y)) refs.push({ kind: 'label', id: l.id });
    for (const p of Object.values(doc.paths)) if (pathShown(doc, p) && !doc.systemLayers[pathLayerOf(p.kind)].locked && p.points.every(([x, y]) => inside(x, y))) refs.push({ kind: 'path', id: p.id });
    const base = d.additive ? st.selection : [];
    const ids = new Set(base.map((r) => r.id));
    st.select([...base, ...refs.filter((r) => !ids.has(r.id))]);
  }

  function dragVertex(d: VertexDrag, x: number, y: number) {
    const doc = useDoc.getState().doc;
    const item = d.ref.kind === 'path' ? doc.paths[d.ref.id] : doc.territories[d.ref.id];
    if (!item) return;
    const pts = item.points.slice();
    // (a road's point dragged near another road stands on it, as when the road is drawn; Alt: where the pointer is)
    const geo = editor.model!.geo;
    const road = d.ref.kind === 'path' && (item as PathFeature).kind === 'road' && snaps(useEditor.getState().snap.roads, s.alt) && doc.systemLayers[pathLayerOf('road')].visible;
    const snap = road ? roadSnapAt(Object.values(doc.paths), [x, y], ROAD_SNAP_PX / editor.zoom, editor.zoom, item.id, (ref, at) => ref + geo.deltaX(ref, at)) : null;
    if (d.ref.kind === 'path' && (item as PathFeature).kind === 'road') s.overlay().set({ snap: snap ? snap.at : null });
    pts[d.index] = [nearX(geo, item.points[0][0], snap ? snap.at[0] : x), snap ? snap.at[1] : y];
    if (d.ref.kind === 'path') updateFeature('path', d.ref.id, { points: pts }, t('Edit path'), d.key);
    else updateFeature('territory', d.ref.id, { points: pts }, t('Edit border'), d.key);
  }

  /** A river's mouth dragged to a new place snaps to the water or river there (or lets go of it). */
  function endVertex(d: VertexDrag) {
    if (d.ref.kind !== 'path') return;
    const paths = useDoc.getState().doc.paths;
    const p = paths[d.ref.id];
    if (p?.kind === 'road') {
      s.overlay().set({ snap: null });
      editor.requestRender();
    }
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

  return { selectDown, moving, hover, dblclick, holds };
}

export type SelectTool = ReturnType<typeof selectTool>;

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
