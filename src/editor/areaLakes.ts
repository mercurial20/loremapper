import { t } from '../i18n';
import type { AreaLake as AreaLakeRecord, Vec2 } from '../model/types';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import type { AreaLand, OwnLakes } from '../terrain/areaLand';
import { clearLake, fillBasin, lakeAt, lakeInfo, relevelLake, setLake, touchingLakes, type LakeInfo } from '../terrain/lakes';
import type { TileChange } from '../terrain/TerrainModel';
import { areaLands } from './areaLands';
import { editor } from './Editor';

/*
 * Lakes made inside a detail area. The world's lakes are told on the world's cells, hundreds of
 * metres each; a hollow sculpted in an area, on its grid of metres, is no hollow of the world's.
 * So inside an area the Lake tool works on the area's own grid: the water fills the hollow as the
 * area's ground has it, and the lake is the area's own, kept with it (see AreaLand.adoptLakes).
 * A lake of the world that reaches into the area stays the world's, and is changed as one.
 */

/** A lake made in an area, as selected: the area's land, and a cell of the lake on its grid. */
export interface AreaLake {
  land: AreaLand;
  cell: Vec2;
}

/** The lake made in an area at a place of the world, if there is one (the area must be shown). */
export function areaLakeAt(x: number, y: number): AreaLake | null {
  const land = areaLands.shownAt(x, y);
  if (!land) return null;
  const [ax, ay] = land.toArea(x, y);
  const cells = lakeAt(land.model, ax, ay);
  if (!cells.length) return null;
  const W = land.model.W;
  const cell: Vec2 = [cells[0] % W, (cells[0] / W) | 0];
  return land.ownLakeAt(cell[0], cell[1]) ? { land, cell } : null;
}

/** The figures of a lake made in an area. */
export function areaLakeInfo(lake: AreaLake): LakeInfo | null {
  return lakeInfo(lake.land.model, lake.cell[0], lake.cell[1]);
}

/** Select a lake made in an area: the selection is a place of the world on it (the middle of a cell of its own). */
export function selectAreaLake(lake: AreaLake) {
  const at = lake.land.toWorld(lake.cell[0] + 0.5, lake.cell[1] + 0.5);
  useEditor.getState().set({ selection: [], selectedLake: at, inspect: null, inspectorOpen: true });
}

/**
 * An edit made on an area's grid (changes of its rasters, already applied) as one step of the
 * history: its lake changes become the area's own lakes, its ground changes stay as they are.
 */
export function commitInArea(land: AreaLand, changes: (TileChange | null)[], label: string) {
  const rasters: TileChange[] = [];
  let own: OwnLakes | null = null;
  for (const c of changes) {
    if (!c) continue;
    if (c.layer !== 'lake') {
      rasters.push(c);
      continue;
    }
    const part = land.adoptLakes(c);
    if (!part) continue;
    // (several lake changes in one edit: each tile as it was before the first, and as it is after the last)
    if (!own) own = part;
    else {
      for (const [k, t] of part.before) if (!own.before.has(k)) own.before.set(k, t);
      for (const [k, t] of part.after) own.after.set(k, t);
    }
  }
  areaLands.edited(land, rasters, own, label);
  // (what shows the lakes is worked out again at once: the selection that follows reads the lake's new figures)
  useEditor.getState().set({ lakeRev: useEditor.getState().lakeRev + 1 });
}

/**
 * The Lake tool's click inside the area being worked in. On a lake made in the area: it is
 * selected (or, inverted, drained). On open ground, filling: water fills the hollow there as the
 * area's own ground has it. Returns false where the click is the world's to answer: on a lake of
 * the world, or painting.
 */
export function lakeClickInArea(land: AreaLand, x: number, y: number, remove: boolean): boolean {
  const st = useEditor.getState();
  const model = land.model;
  const [ax, ay] = land.toArea(x, y);
  const here = lakeAt(model, ax, ay);
  if (here.length) {
    const cell: Vec2 = [here[0] % model.W, (here[0] / model.W) | 0];
    if (!land.ownLakeAt(cell[0], cell[1])) return false;
    if (remove) {
      commitInArea(land, [clearLake(model, here)], t('Remove a lake'));
      st.set({ selectedLake: null, inspect: null });
    } else selectAreaLake({ land, cell });
    return true;
  }
  if (remove) return false;
  if (st.lakeMode === 'paint') return false;
  const basin = fillBasin(model, ax, ay);
  if ('reason' in basin) {
    st.notify(basin.reason === 'too-big' ? t('This hollow is too large to fill.') : t('No hollow here: water would run off downhill. Click lower, in a dip, or paint a lake.'));
    return true;
  }
  // (a lake of the area's own already in the hollow, or touching it, joins the new one)
  const joined = touchingLakes(model, basin.cells);
  const mine = [...joined.cells].filter((k) => land.ownLakeAt(k % model.W, (k / model.W) | 0));
  const level = mine.length ? Math.max(basin.level, joined.level) : basin.level;
  commitInArea(land, [setLake(model, [...basin.cells, ...mine], level)], t('Fill a lake'));
  const k = basin.cells[0];
  selectAreaLake({ land, cell: [k % model.W, (k / model.W) | 0] });
  return true;
}

/** Set a lake made in an area to another level (no higher than where it would spill). Returns a cell still under its water, or null if none is. */
export function setAreaLakeLevel(lake: AreaLake, info: LakeInfo, level: number) {
  const model = lake.land.model;
  const v = Math.max(info.floor + 0.1, Math.min(info.spill, level));
  if (v === info.level) return;
  const { change, cells } = relevelLake(model, info.cells, v);
  commitInArea(lake.land, [change], t('Change a lake’s level'));
  // (the selection stays on the water: the cell it was on may have dried out)
  if (!cells.length) {
    useEditor.getState().set({ selectedLake: null, inspect: null });
    return;
  }
  let deepest = cells[0];
  const h = (k: number) => model.height.get(k % model.W, (k / model.W) | 0);
  for (const k of cells) if (h(k) < h(deepest)) deepest = k;
  selectAreaLake({ land: lake.land, cell: [deepest % model.W, (deepest / model.W) | 0] });
}

/** Drain a lake made in an area (its ground stays as it is). */
export function deleteAreaLake(lake: AreaLake, info: LakeInfo) {
  commitInArea(lake.land, [clearLake(lake.land.model, info.cells)], t('Remove a lake'));
  useEditor.getState().set({ selectedLake: null, inspect: null });
}

/** What the world keeps of a lake made in an area (see AreaLake in the model): the record whose place lies on the selected lake's water, and its area. */
export function areaLakeRecord(lake: AreaLake, info: LakeInfo): { areaId: string; record: AreaLakeRecord } | null {
  const land = lake.land;
  const area = useDoc.getState().doc.areas[land.id];
  if (!area?.lakes) return null;
  const cells = new Set(info.cells);
  const W = land.model.W;
  for (const record of area.lakes) {
    const [ax, ay] = land.toArea(record.at[0], record.at[1]);
    if (cells.has(Math.floor(ay) * W + Math.floor(ax))) return { areaId: land.id, record };
  }
  return null;
}

/** Name a lake made in an area (an empty name takes the name off). */
export function nameAreaLake(areaId: string, lakeId: string, name: string) {
  useDoc.getState().amend((doc) => {
    const a = doc.areas[areaId];
    if (!a?.lakes) return {};
    const lakes = a.lakes.map((l) => {
      if (l.id !== lakeId) return l;
      const { name: _was, ...rest } = l;
      return name.trim() ? { ...rest, name: name.trim() } : rest;
    });
    return { areas: { ...doc.areas, [areaId]: { ...a, lakes } } };
  });
}

/** Show a lake made in an area (picked in the list of waters): the view goes to it, its area's land is opened, and it is selected. */
export async function showAreaLake(areaId: string, record: AreaLakeRecord) {
  const rd = editor.renderer;
  if (!rd) return;
  const ring = record.shore[0] ?? [];
  let x0 = record.at[0];
  let x1 = x0;
  let y0 = record.at[1];
  let y1 = y0;
  for (let i = 0; i < ring.length; i += 2) {
    x0 = Math.min(x0, ring[i]);
    x1 = Math.max(x1, ring[i]);
    y0 = Math.min(y0, ring[i + 1]);
    y1 = Math.max(y1, ring[i + 1]);
  }
  const cam = rd.camera;
  cam.centerOn((x0 + x1) / 2, (y0 + y1) / 2, Math.min(cam.viewW / (Math.max(x1 - x0, 1e-3) * 2), cam.viewH / (Math.max(y1 - y0, 1e-3) * 2)));
  rd.viewChanged();
  const land = await areaLands.open(areaId);
  if (!land) return;
  // (selected by a place on its water)
  useEditor.getState().set({ selection: [], selectedLake: [record.at[0], record.at[1]], inspect: null, inspectorOpen: true });
}
