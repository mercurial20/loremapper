import { uid } from '../core/math';
import { t } from '../i18n';
import { BUILDING_MAX_M, BUILDING_MIN_M, buildingsOf, fitShape, groundUnder, holds, withBuildings, type Building, type BuildingShape, type Scale } from '../model/buildings';
import { GAP_M, besideRoad, pointAlong, refusal, roadLength, type Refusal, type RoadLine } from '../model/buildingRules';
import { sampleSpline } from '../model/curves';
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

/** Whether a point of the world is water as a building sees it: the sea, a lake (of the world, or of the place the point lies in), or a river with its bank. */
export function wetAt(x: number, y: number): boolean {
  const world = editor.model!;
  if (isOpenWater(world, x, y)) return true;
  const place = placeAt(x, y);
  const land = place ? areaLands.get(place.id) : undefined;
  if (land?.holds(x, y) && isOpenWater(land.model, ...land.toArea(x, y))) return true;
  const rivers = editor.rivers;
  return !!rivers && riverDistance(rivers.grid, world.geo.wrapX(x), y) * world.geo.kmPerCellY * 1000 < BANK_M;
}

/** Why a building may not stand as it is (see buildingRules.refusal); null: it may. `more`: buildings about to be placed with it. */
export function whyNot(b: Building, more: Building[] = []): Refusal | null {
  return refusal(b, scaleAt(b.y), more.length ? [...allBuildings(), ...more] : allBuildings(), roadLines(), groundAt, wetAt);
}

/** Why a building may not stand, in words. */
export function refusalText(r: Refusal): string {
  if (r === 'steep') return t('Too steep here for a building: level the ground first, or turn the building along the slope.');
  if (r === 'overlap') return t('Another building stands here.');
  if (r === 'water') return t('A building does not stand in water.');
  return t('A building does not stand on a road.');
}

/** A number in 0 … 1 after another, the same run for the same seed. */
function runOf(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

/** The most buildings one filling of a road places. */
const FILL_MOST = 600;

/**
 * A road built along: buildings of about the given shape set in a row on each side of it, each
 * a step back from the road, their sizes and gaps a little uneven, some turned gable to the
 * road. Only where a building may stand (see whyNot) and where the road runs in a place; what is
 * already built stays. One step of the history. Returns how many were placed.
 */
export function buildAlongRoad(road: RoadLine, shape: BuildingShape): number {
  const s = scaleAt(road.pts[0][1]);
  const length = roadLength(road, s);
  const rnd = runOf(road.id);
  const side = (m: number) => Math.min(BUILDING_MAX_M, Math.max(BUILDING_MIN_M, m));
  const made: { area: string; b: Building }[] = [];
  for (const sideOf of [1, -1] as const) {
    let pos = 2 + rnd() * 6;
    while (pos < length && made.length < FILL_MOST) {
      const w = side(shape.w * (0.8 + 0.45 * rnd()));
      const d = side(shape.d * (0.85 + 0.3 * rnd()));
      // (some stand gable to the road: the plan turned a quarter, its depth along the road)
      const turned = rnd() < 0.18;
      const front = turned ? d : w;
      const at = pointAlong(road, s, pos + front / 2);
      if (!at) break;
      const storeys = Math.max(1, shape.storeys + (rnd() < 0.15 ? 1 : 0));
      const lying = besideRoad({ id: uid('bld-'), x: 0, y: 0, ...shape, storeys, w: front, d: turned ? w : d }, road, s, at, sideOf, rnd() * 2);
      const b: Building = turned ? { ...lying, w, d, rot: lying.rot + Math.PI / 2 } : lying;
      const place = placeAt(b.x, b.y);
      if (!place) {
        pos += 4;
        continue;
      }
      if (whyNot(b, made.map((m) => m.b))) {
        pos += 2;
        continue;
      }
      made.push({ area: place.id, b });
      pos += front + GAP_M + 1 + rnd() * 5;
    }
  }
  if (!made.length) return 0;
  useDoc.getState().commit(t('Build along a road'), (doc) => {
    const areas = { ...doc.areas };
    for (const { area, b } of made) if (areas[area]) areas[area] = withBuildings(areas[area], { ...buildingsOf(areas[area]), [b.id]: b });
    return { areas };
  });
  return made.length;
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
