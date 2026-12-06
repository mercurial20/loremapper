import { track } from '../analytics';
import { formatLength, type Units } from '../core/units';
import { editor } from './Editor';
import { areaLands } from './areaLands';
import { formatNumber, t } from '../i18n';
import { AREA_CELLS_FINE, AREA_MIN_KM, PLACE_MAX_KM, checkArea, checkPlace, largestSideKm, placeWeight, rectKm, relinkAreas, type AreaCheck, type Rect } from '../model/areas';
import { buildingsOf } from '../model/buildings';
import { AREA_DOT_PX } from '../render/OverlayLayer';
import type { Settlement } from '../model/settlements';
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

/** The view brought to a settlement: its buildings fill most of the view, seen for themselves. */
export function flyToSettlement(s: Settlement) {
  const geo = model().geo;
  const half = Math.max(60, s.reachM + 40);
  const w = (2 * half) / (Math.abs(geo.kmPerCellX(s.y)) * 1000);
  const h = (2 * half) / (geo.kmPerCellY * 1000);
  flyTo({ x: s.x - w / 2, y: s.y - h / 2, w, h }, 0.8);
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

/** From this size (km a side) a place is called heavy: see AreaDialog. */
export const HEAVY_KM = 5;
/** The sizes whose weight is told as examples, and that a place is quickly made (km a side). */
export const EXAMPLES_KM = [2, 3, HEAVY_KM, PLACE_MAX_KM];

/**
 * An area's frame changed. A place on the lattice may have its frame changed whatever was made
 * in it: the work stays where it is in the world, and what the new frame leaves outside is hidden,
 * not removed (see AreaLand.reframe); a place grown to a heavy one is told so, with its weight. An
 * area with a grid of its own keeps its frame once it has relief. True: the frame was changed.
 */
export function resizeArea(id: string, r: Rect): boolean {
  const a = useDoc.getState().doc.areas[id];
  if (!a) return false;
  const st = useEditor.getState();
  if (a.baked && !a.lattice) {
    st.notify(t('An area with relief keeps its frame'), 'error');
    return false;
  }
  const c = check(r, id, a.lattice ? undefined : a.cells);
  if (c.problem) {
    st.notify(problemText(c, r), 'error');
    return false;
  }
  // (a place on the lattice: its frame on whole tiles, its longer side in cells told anew)
  const f = c.rect ?? r;
  if (f.x === a.x && f.y === a.y && f.w === a.w && f.h === a.h) return false;
  const cells = a.lattice ? Math.round(Math.max(f.w, f.h) * a.lattice) : a.cells;
  const geo = model().geo;
  const was = rectKm(geo, a);
  const hidden = areaLands.get(id)?.hiddenTiles ?? 0;
  useDoc.getState().commit(t('Resize detail area'), (doc) => ({ areas: relinkAreas(geo, { ...doc.areas, [id]: { ...doc.areas[id], x: f.x, y: f.y, w: f.w, h: f.h, cells } }) }));
  if (!a.lattice) return true;
  const now = rectKm(geo, f);
  if ((areaLands.get(id)?.hiddenTiles ?? 0) > hidden) st.notify(t('What was made outside the new frame is hidden, not removed: it comes back when the frame is drawn over it again.'));
  else if (Math.max(now.wKm, now.hKm) > HEAVY_KM && Math.max(now.wKm, now.hKm) > Math.max(was.wKm, was.hKm))
    st.notify(
      t('“{name}” is a heavy place now: worked over whole it takes {memory} of memory. Watch the memory yourself; for many such places on a map, keep each to {km} or less.', {
        name: a.name,
        memory: formatBytes(placeWeight(now.wKm, now.hKm, c.cellKm * 1000).memory),
        km: formatLength(HEAVY_KM, st.units),
      }),
    );
  return true;
}

/** The area under a point of the map: the smallest one there (one too small to see is a dot, taken by a touch about it). */
export function areaAt(x: number, y: number): DetailArea | null {
  const geo = model().geo;
  const dot = AREA_DOT_PX / editor.zoom;
  let best: DetailArea | null = null;
  for (const a of Object.values(useDoc.getState().doc.areas)) {
    const dx = geo.deltaX(a.x, x);
    const hit = Math.max(a.w, a.h) < dot ? Math.abs(dx - a.w / 2) < dot / 2 && Math.abs(y - a.y - a.h / 2) < dot / 2 : dx >= 0 && dx <= a.w && y >= a.y && y <= a.y + a.h;
    if (hit && (!best || a.w * a.h < best.w * best.h)) best = a;
  }
  return best;
}

/**
 * A place entered: from now on the tools shape the place and the view is kept to it (see
 * PlaceBar). `via`: the way in (the offer shown when a place is made, a double click on it with
 * Select, its button in the list of places), for the count of what is used.
 */
export function enterArea(id: string, via: 'offer' | 'double_click' | 'panel') {
  if (!useDoc.getState().doc.areas[id]) return;
  useEditor.getState().set({ insideArea: id, activeArea: id, enterOffer: null });
  track('place_entered', { via });
}

export function renameArea(id: string, name: string) {
  const a = useDoc.getState().doc.areas[id];
  if (!a || !name.trim() || name === a.name) return;
  useDoc.getState().commit(t('Rename detail area'), (doc) => ({ areas: { ...doc.areas, [id]: { ...doc.areas[id], name: name.trim() } } }));
}

/**
 * A place deleted, and with it what was made for the settlements that stood in it: their streets
 * and the roads led to them, which lie on the map and not in the place (they bear the mark of
 * the settlement's making, as its buildings do; those made before the marks are told by lying
 * wholly within the place). A road drawn by hand stays.
 */
export function deleteArea(id: string) {
  const area = useDoc.getState().doc.areas[id];
  if (!area) return;
  const sets = new Set<string>();
  for (const b of Object.values(buildingsOf(area))) if (b.set) sets.add(b.set);
  const within = (p: [number, number]) => p[0] >= area.x && p[1] >= area.y && p[0] <= area.x + area.w && p[1] <= area.y + area.h;
  useDoc.getState().commit(t('Delete detail area'), (doc) => {
    const { [id]: _gone, ...rest } = doc.areas;
    const paths = Object.fromEntries(Object.entries(doc.paths).filter(([, p]) => p.kind !== 'road' || !(p.settlement ? sets.has(p.settlement) : p.id.startsWith('v-') && p.points.every((q) => within([q[0], q[1]])))));
    return { areas: relinkAreas(model().geo, rest), ...(Object.keys(paths).length < Object.keys(doc.paths).length ? { paths } : {}) };
  });
  if (useEditor.getState().activeArea === id) useEditor.getState().set({ activeArea: null });
  if (useEditor.getState().insideArea === id) useEditor.getState().set({ insideArea: null });
  if (useEditor.getState().enterOffer === id) useEditor.getState().set({ enterOffer: null });
}
