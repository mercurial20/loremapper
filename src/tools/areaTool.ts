import { clamp } from '../core/math';
import { formatLength, type Units } from '../core/units';
import { editor } from '../editor/Editor';
import { formatNumber, t } from '../i18n';
import { AREA_CELLS, AREA_CELLS_FINE, AREA_MIN_KM, checkArea, largestSideKm, rectAround, rectBetween, rectKm, relinkAreas, type AreaCheck, type Rect } from '../model/areas';
import type { DetailArea } from '../model/types';
import { AREA_DOT_PX } from '../render/OverlayLayer';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';

/**
 * The detail area tool. A frame of the size last used follows the pointer; a click places it, a
 * drag draws one of its own size; either asks for confirmation (the area dialog). Alt + the mouse
 * wheel changes the size of the frame. The corners of the active area resize it.
 */

/** How near a corner the pointer must be to take it (px). */
const CORNER_PX = 7;
/** A press that moves less than this (px) is a click. */
const CLICK_PX = 4;

type Drag = { kind: 'draw'; start: [number, number]; sx: number; sy: number; moved: boolean } | { kind: 'corner'; id: string; fixed: [number, number] };

let drag: Drag | null = null;

const model = () => editor.model!;
const overlay = () => editor.layers!.overlay;

/** A length as the interface writes it, keeping a decimal below a metre or two (cells). */
export function formatCell(km: number, units: Units): string {
  if (units === 'metric' && km < 0.002) return `${formatNumber(km * 1000, 2)} ${t('m')}`;
  return formatLength(km, units);
}

/** Bytes as KB, MB or GB. */
export function formatBytes(n: number): string {
  if (n < 1e3) return t('{n} B', { n: Math.round(n) });
  if (n < 1e6) return t('{n} KB', { n: formatNumber(n / 1e3, 0) });
  if (n < 1e9) return t('{n} MB', { n: formatNumber(n / 1e6, n < 1e7 ? 1 : 0) });
  return t('{n} GB', { n: formatNumber(n / 1e9, 1) });
}

/** A rectangle checked as an area, with the loosest grid (the finer one may pass where the coarser does not). */
export function check(r: Rect, self?: string, cells = AREA_CELLS_FINE): AreaCheck {
  const m = model();
  return checkArea(m.geo, m, useDoc.getState().doc.areas, r, cells, self);
}

/** What is wrong with a rectangle as an area, in words (`short`: beside the frame on the map). */
export function problemText(c: AreaCheck, r: Rect, short = false): string {
  switch (c.problem) {
    case 'edge':
      return t('An area must lie on the map');
    case 'cross':
      return short ? t('Crosses the edge of another area') : t('Areas may lie apart or one inside another, not across another’s edge');
    case 'small':
      return t('An area is at least {km} across', { km: formatLength(AREA_MIN_KM, useEditor.getState().units) });
    case 'coarse':
      return c.parent
        ? t('Too big for an area inside “{name}”', { name: c.parent.name })
        : t('Too big: here an area is at most {km} across', { km: formatLength(largestSideKm(model().geo, r.y + r.h / 2, AREA_CELLS_FINE), useEditor.getState().units) });
    case 'holds':
      return t('An area inside it would be no finer than it');
    default:
      return '';
  }
}

function sizeText(r: Rect, c: AreaCheck): string {
  const u = useEditor.getState().units;
  const { wKm, hKm } = rectKm(model().geo, r);
  return `${formatLength(wKm, u)} × ${formatLength(hKm, u)} · ${t('cell {size}', { size: formatCell(c.cellKm, u) })}`;
}

/** The frame the pointer would place. */
function frameAt(x: number, y: number): Rect {
  const { wKm, hKm } = useEditor.getState().areaSize;
  return rectAround(model().geo, x, y, wKm, hKm);
}

function show(r: Rect | null, self?: string) {
  if (!r) {
    overlay().set({ areaDraft: null });
    return;
  }
  const c = check(r, self);
  // (the size of a cell as the area would be made: the usual grid where it will do)
  const usual = c.problem ? c : check(r, self, AREA_CELLS);
  overlay().set({ areaDraft: { ...r, ok: !c.problem, text: c.problem ? problemText(c, r, true) : sizeText(r, usual.problem ? c : usual) } });
}

/** The corner of the active area under the pointer, if any: the opposite corner stays put. */
function cornerAt(x: number, y: number): { id: string; fixed: [number, number] } | null {
  const st = useEditor.getState();
  const a = st.activeArea ? useDoc.getState().doc.areas[st.activeArea] : null;
  // (an area with relief keeps its frame)
  if (!a || a.baked || Math.max(a.w, a.h) * editor.zoom < AREA_DOT_PX) return null;
  const geo = model().geo;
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
  const geo = model().geo;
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

export function areaCursor(x: number, y: number): string {
  if (drag?.kind === 'corner' || cornerAt(x, y)) return 'nwse-resize';
  return 'crosshair';
}

export function areaMove(x: number, y: number, sx: number, sy: number) {
  const geo = model().geo;
  if (drag?.kind === 'corner') {
    show(rectBetween(geo, drag.fixed, [x, y]), drag.id);
  } else if (drag?.kind === 'draw') {
    if (!drag.moved && Math.hypot(sx - drag.sx, sy - drag.sy) >= CLICK_PX) drag.moved = true;
    show(drag.moved ? rectBetween(geo, drag.start, [x, y]) : frameAt(x, y));
  } else {
    // over a corner of the active area the frame steps aside, so the corner can be taken
    show(cornerAt(x, y) ? null : frameAt(x, y));
    const hover = areaAt(x, y)?.id ?? null;
    if (hover !== overlay().state.areas.hover) overlay().set({ areas: { ...overlay().state.areas, hover } });
  }
  editor.requestRender();
}

export function areaDown(x: number, y: number, sx: number, sy: number) {
  const corner = cornerAt(x, y);
  drag = corner ? { kind: 'corner', ...corner } : { kind: 'draw', start: [x, y], sx, sy, moved: false };
}

export function areaUp(x: number, y: number) {
  const d = drag;
  drag = null;
  if (!d) return;
  const geo = model().geo;
  if (d.kind === 'corner') {
    resizeArea(d.id, rectBetween(geo, d.fixed, [x, y]));
    show(null);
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
  useEditor.getState().set({ areaPending: r, dialog: 'area' });
}

/** Alt + the mouse wheel: a bigger or smaller frame. */
export function areaWheel(dy: number) {
  const st = useEditor.getState();
  const k = Math.exp(-dy * 0.002);
  const most = largestSideKm(model().geo, st.cursor?.y ?? model().H / 2, AREA_CELLS_FINE);
  const long = Math.max(st.areaSize.wKm, st.areaSize.hKm);
  const f = clamp(long * k, AREA_MIN_KM, most) / long;
  st.set({ areaSize: { wKm: Math.max(AREA_MIN_KM, st.areaSize.wKm * f), hKm: Math.max(AREA_MIN_KM, st.areaSize.hKm * f) } });
}

export function areaCancel() {
  drag = null;
  show(null);
}

/** The view brought to an area, which then fills `share` of the view's shorter side. */
export function flyTo(r: Rect, share = 0.6) {
  const cam = editor.renderer?.camera;
  if (!cam) return;
  const zoom = (Math.min(cam.viewW, cam.viewH) * share) / Math.max(r.w, r.h);
  cam.centerOn(model().geo.wrapX(r.x + r.w / 2), r.y + r.h / 2, zoom);
  editor.renderer!.viewChanged();
}

/** A new area from a confirmed rectangle. */
export function createArea(r: Rect, name: string, cells: number): string | null {
  const c = check(r, undefined, cells);
  if (c.problem) {
    useEditor.getState().notify(problemText(c, r), 'error');
    return null;
  }
  const id = 'area-' + crypto.randomUUID().slice(0, 8);
  const area: DetailArea = { id, name, kind: 'relief', x: r.x, y: r.y, w: r.w, h: r.h, cells, createdAt: Date.now() };
  useDoc.getState().commit(t('Add detail area'), (doc) => ({ areas: relinkAreas(model().geo, { ...doc.areas, [id]: area }) }));
  useEditor.getState().set({ activeArea: id });
  return id;
}

export function resizeArea(id: string, r: Rect) {
  const a = useDoc.getState().doc.areas[id];
  if (!a) return;
  if (a.baked) {
    useEditor.getState().notify(t('An area with relief keeps its frame'), 'error');
    return;
  }
  const c = check(r, id, a.cells);
  if (c.problem) {
    useEditor.getState().notify(problemText(c, r), 'error');
    return;
  }
  useDoc.getState().commit(t('Resize detail area'), (doc) => ({ areas: relinkAreas(model().geo, { ...doc.areas, [id]: { ...doc.areas[id], x: r.x, y: r.y, w: r.w, h: r.h } }) }));
}

export function renameArea(id: string, name: string) {
  const a = useDoc.getState().doc.areas[id];
  if (!a || !name.trim() || name === a.name) return;
  useDoc.getState().commit(t('Rename detail area'), (doc) => ({ areas: { ...doc.areas, [id]: { ...doc.areas[id], name: name.trim() } } }));
}

export function deleteArea(id: string) {
  if (!useDoc.getState().doc.areas[id]) return;
  useDoc.getState().commit(t('Delete detail area'), (doc) => {
    const { [id]: _gone, ...rest } = doc.areas;
    return { areas: relinkAreas(model().geo, rest) };
  });
  if (useEditor.getState().activeArea === id) useEditor.getState().set({ activeArea: null });
  if (useEditor.getState().insideArea === id) useEditor.getState().set({ insideArea: null });
}

export { AREA_CELLS, AREA_CELLS_FINE };
