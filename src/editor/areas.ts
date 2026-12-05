import { formatLength, type Units } from '../core/units';
import { editor } from './Editor';
import { formatNumber, t } from '../i18n';
import { AREA_CELLS_FINE, AREA_MIN_KM, PLACE_MAX_KM, checkArea, checkPlace, largestSideKm, relinkAreas, type AreaCheck, type Rect } from '../model/areas';
import type { DetailArea } from '../model/types';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';

/*
 * Detail areas: what a rectangle must pass to be one, and what is done to them (made, resized,
 * renamed, removed), each an undo step.
 */

const model = () => editor.model!;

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

/**
 * A rectangle checked as a place to be made: on the world's lattice (see model/areas.ts), where it
 * would lie on whole tiles (`rect`). With `cells`: as an area made before, with a grid of its own
 * (such an area's frame being changed).
 */
export function check(r: Rect, self?: string, cells?: number): AreaCheck {
  const m = model();
  const areas = useDoc.getState().doc.areas;
  return cells ? checkArea(m.geo, m, areas, r, cells, self) : checkPlace(m.geo, m, areas, r, self);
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
      // (a place on the lattice within another: their cells are the same)
      if (c.lattice && c.parent?.lattice) return t('“{name}” is a detail place already', { name: c.parent.name });
      return c.parent
        ? t('Too big for an area inside “{name}”', { name: c.parent.name })
        : t('Too big: here an area is at most {km} across', { km: formatLength(largestSideKm(model().geo, r.y + r.h / 2, AREA_CELLS_FINE), useEditor.getState().units) });
    case 'holds':
      return t('An area inside it would be no finer than it');
    case 'big':
      return t('A detail place is at most {km} across', { km: formatLength(PLACE_MAX_KM, useEditor.getState().units) });
    default:
      return '';
  }
}

/** The view brought to an area, which then fills `share` of the view's shorter side. */
export function flyTo(r: Rect, share = 0.6) {
  const cam = editor.renderer?.camera;
  if (!cam) return;
  const zoom = (Math.min(cam.viewW, cam.viewH) * share) / Math.max(r.w, r.h);
  cam.centerOn(model().geo.wrapX(r.x + r.w / 2), r.y + r.h / 2, zoom);
  editor.renderer!.viewChanged();
}

/**
 * A new place from a confirmed rectangle: on the world's lattice, its frame laid on whole tiles.
 * With `cells`: an area with a grid of its own, as they were made before (a larger place about a
 * place made before: see ExpandAreaDialog).
 */
export function createArea(r: Rect, name: string, cells?: number): string | null {
  const c = check(r, undefined, cells);
  if (c.problem) {
    useEditor.getState().notify(problemText(c, r), 'error');
    return null;
  }
  const id = 'area-' + crypto.randomUUID().slice(0, 8);
  const f = c.rect ?? r;
  const area: DetailArea = { id, name, kind: 'relief', x: f.x, y: f.y, w: f.w, h: f.h, cells: cells ?? Math.round(Math.max(f.w, f.h) * c.lattice!), ...(cells ? {} : { lattice: c.lattice }), createdAt: Date.now() };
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
  const c = check(r, id, a.lattice ? undefined : a.cells);
  if (c.problem) {
    useEditor.getState().notify(problemText(c, r), 'error');
    return;
  }
  // (a place on the lattice: its frame on whole tiles, its longer side in cells told anew)
  const f = c.rect ?? r;
  const cells = a.lattice ? Math.round(Math.max(f.w, f.h) * a.lattice) : a.cells;
  useDoc.getState().commit(t('Resize detail area'), (doc) => ({ areas: relinkAreas(model().geo, { ...doc.areas, [id]: { ...doc.areas[id], x: f.x, y: f.y, w: f.w, h: f.h, cells } }) }));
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
