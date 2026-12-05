import { uid } from '../core/math';
import { t } from '../i18n';
import { buildingsOf, fitShape, groundUnder, holds, withBuildings, type Building, type BuildingShape, type Scale } from '../model/buildings';
import type { AreaKind, DetailArea } from '../model/types';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import { areaLands } from './areaLands';
import { editor } from './Editor';

/*
 * The buildings of the map's places: where one may stand, which is under the pointer, and what
 * is done to them (placed, changed, removed), each a step of the history.
 */

/** Metres to one of the world's cells at a latitude of the open map. */
export function scaleAt(y: number): Scale {
  const geo = editor.model!.geo;
  return { mx: Math.abs(geo.kmPerCellX(y)) * 1000, my: geo.kmPerCellY * 1000 };
}

/** The place a point of the world lies in (the smallest, where one lies in another), if any. */
export function placeAt(x: number, y: number): DetailArea | null {
  const geo = editor.model!.geo;
  let best: DetailArea | null = null;
  for (const a of Object.values(useDoc.getState().doc.areas)) {
    const dx = geo.deltaX(a.x, x);
    if (dx < 0 || dx >= a.w || y < a.y || y >= a.y + a.h) continue;
    if (!best || a.w * a.h < best.w * best.h) best = a;
  }
  return best;
}

/** The building under a point of the world, with the place it stands in (the one placed last, where two overlap); `pad`: and this many metres about it. */
export function buildingAt(x: number, y: number, pad = 0): { area: string; b: Building } | null {
  let found: { area: string; b: Building } | null = null;
  for (const a of Object.values(useDoc.getState().doc.areas)) for (const b of Object.values(buildingsOf(a))) if (holds(b, scaleAt(b.y), x, y, pad)) found = { area: a.id, b };
  return found;
}

/** The building picked with the Building tool, if it is still there. */
export function pickedBuilding(): { area: string; b: Building } | null {
  const p = useEditor.getState().building;
  const b = p ? buildingsOf(useDoc.getState().doc.areas[p.area])[p.id] : undefined;
  return p && b ? { area: p.area, b } : null;
}

/**
 * The ground under a building: its lowest and highest points and the drop between them (see
 * groundUnder), read from the place's own fine land where the place is open, from the world's
 * otherwise.
 */
export function groundOf(area: string, b: Building) {
  const land = areaLands.get(area);
  const world = editor.model!;
  const heightAt = (x: number, y: number) => {
    if (land?.holds(x, y)) {
      const [ax, ay] = land.toArea(x, y);
      return land.model.heightAt(ax, ay);
    }
    return world.heightAt(x, y);
  };
  return groundUnder(b, scaleAt(b.y), heightAt);
}

function setBuildings(label: string, area: string, change: (all: Record<string, Building>) => Record<string, Building>, mergeKey?: string) {
  useDoc.getState().commit(
    label,
    (doc) => {
      const a = doc.areas[area];
      return a ? { areas: { ...doc.areas, [area]: withBuildings(a, change(buildingsOf(a))) } } : {};
    },
    mergeKey,
  );
}

/** A building placed in a place. Returns its id. */
export function addBuilding(area: string, at: { x: number; y: number }, shape: BuildingShape): string {
  const id = uid('bld-');
  setBuildings(t('Place a building'), area, (all) => ({ ...all, [id]: { id, x: at.x, y: at.y, ...fitShape(shape) } }));
  return id;
}

/** A building changed: moved, turned, or given another shape (`merge`: changes with the same key in a row are one step of the history, as a drag is). */
export function updateBuilding(area: string, id: string, patch: Partial<Omit<Building, 'id'>>, merge?: string) {
  setBuildings(
    t('Change a building'),
    area,
    (all) => {
      const b = all[id];
      if (!b) return all;
      const next = { ...b, ...patch };
      return { ...all, [id]: { ...next, ...fitShape(next) } };
    },
    merge,
  );
}

export function removeBuilding(area: string, id: string) {
  setBuildings(t('Remove a building'), area, (all) => {
    const { [id]: _gone, ...rest } = all;
    return rest;
  });
  const p = useEditor.getState().building;
  if (p?.area === area && p.id === id) useEditor.getState().set({ building: null });
}

/** What a place is (see AreaKind), set as a step of the history. */
export function setPlaceKind(area: string, kind: AreaKind) {
  const a = useDoc.getState().doc.areas[area];
  if (!a || a.kind === kind) return;
  useDoc.getState().commit(t('Change what a place is'), (doc) => (doc.areas[area] ? { areas: { ...doc.areas, [area]: { ...doc.areas[area], kind } } } : {}));
}
