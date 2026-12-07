import { uid } from '../core/math';
import { t } from '../i18n';
import { withName } from '../model/settlements';
import { buildingsOf, fitShape, groundUnder, holds, isWall, roundTurn, withBuildings, type Building, type BuildingShape, type Scale } from '../model/buildings';
import { GAP_M, HAND_GAP_M, refusal, rowAlong, runOf, type Refusal, type RoadLine } from '../model/buildingRules';
import { sampleSpline } from '../model/curves';
import { planOf, plotsOf, withPlots, type Plot } from '../model/plots';
import { roadWidthM } from '../model/roads';
import type { AreaKind, DetailArea, MapDocument } from '../model/types';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import { isOpenWater } from '../terrain/lakes';
import { riverDistance } from '../terrain/riverField';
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

let roadsOf: { paths: MapDocument['paths']; lines: RoadLine[] } | null = null;

/** The map's roads as buildings see them (see RoadLine): each road's drawn line and half its true breadth. Streets are roads. */
export function roadLines(): RoadLine[] {
  const paths = useDoc.getState().doc.paths;
  if (roadsOf?.paths === paths) return roadsOf.lines;
  // (the line as it is drawn, in steps of a couple of metres where the road's points allow)
  const zoom = 2.5 * editor.model!.geo.kmPerCellY * 1000;
  const lines: RoadLine[] = [];
  for (const p of Object.values(paths)) {
    if (p.kind !== 'road' || p.hidden || p.points.length < 2) continue;
    lines.push({ id: p.id, pts: sampleSpline(p.points, zoom) as [number, number][], halfM: roadWidthM(p) / 2 });
  }
  roadsOf = { paths, lines };
  return lines;
}

let allOf: { areas: MapDocument['areas']; all: Building[] } | null = null;

/** Every building of the map. */
export function allBuildings(): Building[] {
  const areas = useDoc.getState().doc.areas;
  if (allOf?.areas === areas) return allOf.all;
  const all: Building[] = [];
  for (const a of Object.values(areas)) all.push(...Object.values(buildingsOf(a)));
  allOf = { areas, all };
  return all;
}

/** The height of the ground at a point of the world as a building there stands on it: the fine land of the place the point lies in, where that place is open; the world's otherwise. */
export function groundAt(x: number, y: number): number {
  const place = placeAt(x, y);
  const land = place ? areaLands.get(place.id) : undefined;
  if (land?.holds(x, y)) {
    const [ax, ay] = land.toArea(x, y);
    return land.model.heightAt(ax, ay);
  }
  return editor.model!.heightAt(x, y);
}

/** How far a building keeps from a river's water, metres: its bank. */
const BANK_M = 2;

/**
 * Whether a point of the world is water as a building sees it: the sea, a lake, or a river with
 * its bank. In a place that is open the shore is the place's own, as it is drawn there (finer
 * than the world's, and some metres off it); elsewhere the world's.
 */
export function wetAt(x: number, y: number): boolean {
  const world = editor.model!;
  const place = placeAt(x, y);
  const land = place ? areaLands.get(place.id) : undefined;
  if (land?.holds(x, y) ? isOpenWater(land.model, ...land.toArea(x, y)) : isOpenWater(world, x, y)) return true;
  const rivers = editor.rivers;
  return !!rivers && riverDistance(rivers.grid, world.geo.wrapX(x), y) * world.geo.kmPerCellY * 1000 < BANK_M;
}

/**
 * Why a building set down by hand may not stand as it is (see buildingRules.refusal); null: it
 * may. By hand two buildings may stand wall to wall (`gap`: the least gap between them, where
 * another is asked). `more`: buildings about to be placed with it; `but`: buildings that are to
 * go as it is placed, by id (the wall a tower is set into), and are not in its way.
 */
export function whyNot(b: Building, more: Building[] = [], gap = HAND_GAP_M, but?: ReadonlySet<string>): Refusal | null {
  let others: Building[] = allBuildings();
  if (but?.size) others = others.filter((o) => !but.has(o.id));
  if (more.length) others = [...others, ...more];
  return refusal(b, scaleAt(b.y), others, roadLines(), groundAt, wetAt, gap);
}

/** Why a building may not stand, in words (`b`: the building, where what it is changes the advice). */
export function refusalText(r: Refusal, b?: Building): string {
  if (r === 'steep') return t('Too steep here for a building: level the ground first, or turn the building along the slope.');
  if (r === 'overlap') return t('Another building stands here.');
  if (r === 'water') return t('A building does not stand in water.');
  if (b && isWall(b)) return t('A wall does not cross a road: set a gatehouse on the road and build the wall up to it.');
  return t('A building does not stand on a road.');
}

/**
 * A road built along: buildings of about the given shape set in a row on each side of it (see
 * rowAlong). Only where a building may stand (see whyNot) and where the road runs in a place;
 * what is already built stays. One step of the history. Returns how many were placed.
 */
export function buildAlongRoad(road: RoadLine, shape: BuildingShape): number {
  const row = rowBeside(road, shape);
  if (!row.length) return 0;
  placeBuildings(t('Build along a road'), row);
  return row.length;
}

/**
 * The row a road would be built along with (see rowAlong), not yet placed: on both its sides
 * along the whole of it, or, told `from`, `to` (metres along it) and a side, on that side of
 * that stretch alone. The same stretch of the same road gives the same row, so it may be shown
 * as it is drawn out and then placed.
 */
export function rowBeside(road: RoadLine, shape: BuildingShape, stretch?: { from: number; to: number; side: 1 | -1 }): Building[] {
  const s = scaleAt(road.pts[0][1]);
  // (a row keeps the gap of a planned settlement from what stands: it is built at a stroke, not house by house)
  const free = (b: Building, set: Building[]) => !!placeAt(b.x, b.y) && !whyNot(b, set, GAP_M);
  if (!stretch) return rowAlong(road, shape, s, runOf(road.id), () => uid('bld-'), free);
  return rowAlong(road, shape, s, runOf(road.id), () => uid('bld-'), free, stretch.from, stretch.to, undefined, undefined, undefined, undefined, [stretch.side]);
}

/**
 * Buildings set down and taken away at one stroke, one step of the history: a wall with its
 * towers; a tower set into a wall, with what is left of the wall in the wall's place. Those set
 * down stand each in the place it lies in (one that lies in none is left out).
 */
export function changeBuildings(label: string, add: Building[], remove: Building[] = []) {
  const gone = new Set(remove.map((b) => b.id));
  useDoc.getState().commit(label, (doc) => {
    let areas = doc.areas;
    if (gone.size) {
      areas = { ...areas };
      for (const a of Object.values(doc.areas)) {
        const have = buildingsOf(a);
        if (!Object.keys(have).some((id) => gone.has(id))) continue;
        areas[a.id] = withBuildings(a, Object.fromEntries(Object.entries(have).filter(([id]) => !gone.has(id))));
      }
    }
    return { areas: withAll(areas, add) };
  });
}

/** Buildings placed, each in the place it stands in, as one step of the history (those that stand in no place are left out). */
export function placeBuildings(label: string, buildings: Building[]) {
  useDoc.getState().commit(label, (doc) => ({ areas: withAll(doc.areas, buildings) }));
}

/** The map's areas with plots added, each to the place it lies in. */
export function withAllPlots(areas: MapDocument['areas'], plots: Plot[]): MapDocument['areas'] {
  return intoPlaces(areas, plots, plotsOf, withPlots);
}

/** The map's areas with buildings added, each to the place it stands in. */
export function withAll(areas: MapDocument['areas'], buildings: Building[]): MapDocument['areas'] {
  return intoPlaces(areas, buildings, buildingsOf, withBuildings);
}

/**
 * Things put into the places they lie in, each place's own copied once however many it is given
 * (copied anew for every one of them, a great city's two thousand buildings and its fields'
 * strips were a third of a second in the copying alone).
 */
function intoPlaces<T extends { id: string; x: number; y: number }>(
  areas: MapDocument['areas'],
  things: T[],
  of: (area: DetailArea) => Record<string, T>,
  put: (area: DetailArea, all: Record<string, T>) => DetailArea,
): MapDocument['areas'] {
  const given = new Map<string, Record<string, T>>();
  for (const thing of things) {
    const place = placeAt(thing.x, thing.y);
    if (!place || !areas[place.id]) continue;
    let all = given.get(place.id);
    if (!all) given.set(place.id, (all = { ...of(areas[place.id]) }));
    all[thing.id] = thing;
  }
  const out = { ...areas };
  for (const [id, all] of given) out[id] = put(out[id], all);
  return out;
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

/**
 * What the Building tool has in hand turned by an angle (radians, towards the south as the map's
 * y grows): the building picked, or the plot; with none picked, the shape the next one is placed
 * with. All the turns of one picked thing in a row are one step of the history.
 */
export function turnInHand(by: number) {
  const st = useEditor.getState();
  if (st.buildingMode === 'plots') {
    const mine = pickedPlot();
    const rot = roundTurn((mine ? mine.p.rot : st.plotShape.rot) + by);
    st.set({ plotShape: { ...st.plotShape, rot } });
    if (mine) updatePlot(mine.area, mine.p.id, { rot }, `plot-${mine.p.id}-rot`);
    return;
  }
  const mine = pickedBuilding();
  const rot = roundTurn((mine ? mine.b.rot : st.buildingShape.rot) + by);
  st.set({ buildingShape: { ...st.buildingShape, rot } });
  if (mine) updateBuilding(mine.area, mine.b.id, { rot }, `shape-${mine.b.id}-rot`);
}

/** What a place is (see AreaKind), set as a step of the history. */
export function setPlaceKind(area: string, kind: AreaKind) {
  const a = useDoc.getState().doc.areas[area];
  if (!a || a.kind === kind) return;
  useDoc.getState().commit(t('Change what a place is'), (doc) => (doc.areas[area] ? { areas: { ...doc.areas, [area]: { ...doc.areas[area], kind } } } : {}));
}

/** A settlement named, by its chief building (see model/settlements.ts): its mark on the map bears the name. An empty name: it has none of its own again. */
export function nameSettlement(area: string, chief: string, name: string) {
  useDoc.getState().commit(t('Name a settlement'), (doc) => (doc.areas[area] ? { areas: { ...doc.areas, [area]: withName(doc.areas[area], chief, name) } } : {}), `settlement-name-${chief}`);
}

/** The plot under a point of the world, with the place it lies in: the smallest there, so a garden is found on a field it lies in. */
export function plotAt(x: number, y: number): { area: string; p: Plot } | null {
  let found: { area: string; p: Plot } | null = null;
  const place = placeAt(x, y);
  if (!place) return null;
  for (const p of Object.values(plotsOf(place))) if (holds(planOf(p), scaleAt(p.y), x, y) && (!found || p.w * p.d < found.p.w * found.p.d)) found = { area: place.id, p };
  return found;
}

/** The plot picked with the Building tool, if it is still there. */
export function pickedPlot(): { area: string; p: Plot } | null {
  const pick = useEditor.getState().plot;
  const p = pick ? plotsOf(useDoc.getState().doc.areas[pick.area])[pick.id] : undefined;
  return pick && p ? { area: pick.area, p } : null;
}

/** A plot laid on a place by hand. Returns its id. */
export function addPlot(area: string, at: { x: number; y: number }, shape: Omit<Plot, 'id' | 'x' | 'y'>): string {
  const id = uid('plot-');
  useDoc.getState().commit(t('Add a plot'), (doc) => (doc.areas[area] ? { areas: { ...doc.areas, [area]: withPlots(doc.areas[area], { ...plotsOf(doc.areas[area]), [id]: { id, x: at.x, y: at.y, ...shape } }) } } : {}));
  return id;
}

/** A plot changed; `merge`: changes with the same key are one step of the history. */
export function updatePlot(area: string, id: string, patch: Partial<Omit<Plot, 'id'>>, merge?: string) {
  useDoc.getState().commit(
    t('Change a plot'),
    (doc) => {
      const have = plotsOf(doc.areas[area]);
      return have[id] ? { areas: { ...doc.areas, [area]: withPlots(doc.areas[area], { ...have, [id]: { ...have[id], ...patch } }) } } : {};
    },
    merge,
  );
}

/** A plot taken away. */
export function removePlot(area: string, id: string) {
  useDoc.getState().commit(t('Remove a plot'), (doc) => {
    const { [id]: _gone, ...rest } = plotsOf(doc.areas[area]);
    return doc.areas[area] ? { areas: { ...doc.areas, [area]: withPlots(doc.areas[area], rest) } } : {};
  });
  useEditor.getState().set({ plot: null });
}
