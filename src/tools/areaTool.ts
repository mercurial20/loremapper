import { clamp } from '../core/math';
import { formatLength } from '../core/units';
import { editor } from '../editor/Editor';
import { t } from '../i18n';
import { AREA_MIN_KM, PLACE_MAX_KM, rectAround, rectBetween, rectKm, type AreaCheck, type Rect } from '../model/areas';
import type { DetailArea } from '../model/types';
import { AREA_DOT_PX } from '../render/OverlayLayer';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import { check, flyTo, formatCell, problemText, resizeArea } from '../editor/areas';
import { landProblem } from '../editor/settleLand';
import type { Session } from './session';

/**
 * The detail area tool. A frame of the size last used follows the pointer; a click places it, a
 * drag draws one of its own size; either asks for confirmation (the area dialog). Alt + the mouse
 * wheel changes the size of the frame. The corners of the active area resize it. Set to settle a
 * land (see the tool's options), a drag draws the land's frame, of any size up to a country's,
 * and its release asks how thickly it is to be settled (the land dialog).
 */

/** How near a corner the pointer must be to take it (px). */
const CORNER_PX = 7;
/** A press that moves less than this (px) is a click. */
const CLICK_PX = 4;

type Drag = { kind: 'draw'; start: [number, number]; sx: number; sy: number; moved: boolean } | { kind: 'corner'; id: string; fixed: [number, number] };

/** The detail area tool, given the pointer's session: what it does on a press, a move, a release and the wheel, how its cursor looks, and how it is let go. */
export function areaTool(s: Session) {
  let drag: Drag | null = null;

  function sizeText(r: Rect, c: AreaCheck): string {
    const u = useEditor.getState().units;
    const { wKm, hKm } = rectKm(editor.model!.geo, r);
    return `${formatLength(wKm, u)} × ${formatLength(hKm, u)} · ${t('cell {size}', { size: formatCell(c.cellKm, u) })}`;
  }

  /** The frame the pointer would place. */
  function frameAt(x: number, y: number): Rect {
    const { wKm, hKm } = useEditor.getState().areaSize;
    return rectAround(editor.model!.geo, x, y, wKm, hKm);
  }

  /** Whether the frame is a land to settle and not a place. */
  const land = () => useEditor.getState().areaMode === 'land';

  function show(r: Rect | null, self?: string) {
    if (!r) {
      s.overlay().set({ areaDraft: null });
      return;
    }
    // (a land's frame lies where it is drawn, and is told by its size alone)
    if (land() && !self) {
      const no = landProblem(r);
      const { wKm, hKm } = rectKm(editor.model!.geo, r);
      const u = useEditor.getState().units;
      s.overlay().set({ areaDraft: { ...r, ok: !no, text: no ?? `${formatLength(wKm, u)} × ${formatLength(hKm, u)}` } });
      return;
    }
    // (a place lies on the world's lattice, on whole tiles: the frame is shown where it would lie;
    // an area made before, whose frame is being changed, has its own grid)
    const a = self ? useDoc.getState().doc.areas[self] : null;
    const c = check(r, self, a && !a.lattice ? a.cells : undefined);
    const f = c.rect ?? r;
    s.overlay().set({ areaDraft: { ...f, ok: !c.problem, text: c.problem ? problemText(c, r, true) : sizeText(f, c) } });
  }

  /** The corner of the active area under the pointer, if any: the opposite corner stays put. */
  function cornerAt(x: number, y: number): { id: string; fixed: [number, number] } | null {
    const st = useEditor.getState();
    const a = st.activeArea ? useDoc.getState().doc.areas[st.activeArea] : null;
    // (an area with relief and a grid of its own keeps its frame; a place on the lattice does not)
    if (!a || (a.baked && !a.lattice) || Math.max(a.w, a.h) * editor.zoom < AREA_DOT_PX) return null;
    const geo = editor.model!.geo;
    const reach = CORNER_PX / editor.zoom;
    const corners: [number, number][] = [
      [a.x, a.y],
      [a.x + a.w, a.y],
      [a.x + a.w, a.y + a.h],
      [a.x, a.y + a.h],
    ];
    for (let i = 0; i < 4; i++) {
      const [cx, cy] = corners[i];
      if (Math.abs(geo.deltaX(cx, x)) <= reach && Math.abs(cy - y) <= reach) return { id: a.id, fixed: corners[(i + 2) % 4] };
    }
    return null;
  }

  /** The area under the pointer (the smallest, when one lies in another). */
  function areaAt(x: number, y: number): DetailArea | null {
    const geo = editor.model!.geo;
    const dot = AREA_DOT_PX / editor.zoom;
    let best: DetailArea | null = null;
    for (const a of Object.values(useDoc.getState().doc.areas)) {
      const dx = geo.deltaX(a.x, x);
      // (an area too small to see is its dot)
      const hit = Math.max(a.w, a.h) < dot ? Math.abs(dx - a.w / 2) < dot / 2 && Math.abs(y - a.y - a.h / 2) < dot / 2 : dx >= 0 && dx <= a.w && y >= a.y && y <= a.y + a.h;
      if (hit && (!best || a.w * a.h < best.w * best.h)) best = a;
    }
    return best;
  }

  function areaCursor(x: number, y: number): string {
    if (drag?.kind === 'corner' || cornerAt(x, y)) return 'nwse-resize';
    return 'crosshair';
  }

  function areaMove(x: number, y: number, sx: number, sy: number) {
    const geo = editor.model!.geo;
    if (drag?.kind === 'corner') {
      show(rectBetween(geo, drag.fixed, [x, y]), drag.id);
    } else if (drag?.kind === 'draw') {
      if (!drag.moved && Math.hypot(sx - drag.sx, sy - drag.sy) >= CLICK_PX) drag.moved = true;
      show(drag.moved ? rectBetween(geo, drag.start, [x, y]) : land() ? null : frameAt(x, y));
    } else {
      // over a corner of the active area the frame steps aside, so the corner can be taken
      // (a land has no frame of a set size: it is drawn)
      show(cornerAt(x, y) || land() ? null : frameAt(x, y));
      const hover = areaAt(x, y)?.id ?? null;
      if (hover !== s.overlay().state.areas.hover) s.overlay().set({ areas: { ...s.overlay().state.areas, hover } });
    }
    editor.requestRender();
  }

  function areaDown(x: number, y: number, sx: number, sy: number) {
    const corner = cornerAt(x, y);
    drag = corner ? { kind: 'corner', ...corner } : { kind: 'draw', start: [x, y], sx, sy, moved: false };
  }

  function areaUp(x: number, y: number) {
    const d = drag;
    drag = null;
    if (!d) return;
    const geo = editor.model!.geo;
    if (d.kind === 'corner') {
      resizeArea(d.id, rectBetween(geo, d.fixed, [x, y]));
      show(null);
      return;
    }
    if (land()) {
      show(null);
      if (!d.moved) {
        useEditor.getState().notify(t('Drag a frame over the land to settle'));
        return;
      }
      const frame = rectBetween(geo, d.start, [x, y]);
      const no = landProblem(frame);
      if (no) useEditor.getState().notify(no, 'error');
      else useEditor.getState().set({ landPending: frame, dialog: 'land' });
      return;
    }
    const r = d.moved ? rectBetween(geo, d.start, [x, y]) : frameAt(x, y);
    // a frame too small to see: first go near it (unless the view is as near as it goes)
    const cam = editor.renderer!.camera;
    if (Math.max(r.w, r.h) * editor.zoom < AREA_DOT_PX * 2 && cam.zoom < cam.maxZoom * 0.99) {
      flyTo(r, 0.25);
      show(frameAt(x, y));
      return;
    }
    const c = check(r);
    if (c.problem) {
      useEditor.getState().notify(problemText(c, r), 'error');
      return;
    }
    // a drawn frame's size is the size of the next one
    if (d.moved) {
      const { wKm, hKm } = rectKm(geo, r);
      useEditor.getState().set({ areaSize: { wKm, hKm } });
    }
    show(null);
    useEditor.getState().set({ areaPending: c.rect ?? r, dialog: 'area' });
  }

  /** Alt + the mouse wheel: a bigger or smaller frame. */
  function areaWheel(dy: number) {
    const st = useEditor.getState();
    const k = Math.exp(-dy * 0.002);
    const most = PLACE_MAX_KM;
    const long = Math.max(st.areaSize.wKm, st.areaSize.hKm);
    const f = clamp(long * k, AREA_MIN_KM, most) / long;
    st.set({ areaSize: { wKm: Math.max(AREA_MIN_KM, st.areaSize.wKm * f), hKm: Math.max(AREA_MIN_KM, st.areaSize.hKm * f) } });
  }

  function areaCancel() {
    drag = null;
    show(null);
  }

  return { cursor: areaCursor, move: areaMove, down: areaDown, up: areaUp, wheel: areaWheel, cancel: areaCancel };
}

export type AreaTool = ReturnType<typeof areaTool>;
