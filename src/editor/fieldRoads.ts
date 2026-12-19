import { track } from '../analytics';
import { uid } from '../core/math';
import { t } from '../i18n';
import { partStrips } from '../model/fieldRoads';
import type { RoadLine } from '../model/buildingRules';
import { mapSpan } from '../model/names';
import { plotsOf, withPlots, type Plot } from '../model/plots';
import { roadKindOf } from '../model/roadSnap';
import type { MapDocument, PathFeature, Vec2 } from '../model/types';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import { roadLineOf, scaleAt } from './buildings';
import { editor } from './Editor';

/*
 * Roads and the fields that are there: a road made after a field parts it (see
 * model/fieldRoads.ts), whether led to a settlement by the generator or drawn by hand.
 */

let stripsOf: { areas: MapDocument['areas']; strips: Plot[] } | null = null;

/** Every field strip of the map. */
export function fieldStrips(): Plot[] {
  const areas = useDoc.getState().doc.areas;
  if (stripsOf?.areas === areas) return stripsOf.strips;
  const strips: Plot[] = [];
  for (const a of Object.values(areas)) for (const p of Object.values(plotsOf(a))) if (p.use === 'strip') strips.push(p);
  stripsOf = { areas, strips };
  return strips;
}

/**
 * The map's places with their field strips parted for roads led over them: the places the
 * roads pass, each one's strips cut back from the roads' verges. The same places as given,
 * where no road crosses a strip.
 */
export function partFields(areas: MapDocument['areas'], roads: RoadLine[]): MapDocument['areas'] {
  if (!roads.length) return areas;
  // (the box about the roads: a place it does not touch is not looked into)
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of roads)
    for (const [x, y] of r.pts) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  let next = areas;
  for (const a of Object.values(areas)) {
    if (a.x > x1 || a.x + a.w < x0 || a.y > y1 || a.y + a.h < y0) continue;
    const plots = plotsOf(a);
    const strips = Object.values(plots).filter((p) => p.use === 'strip');
    const parted = partStrips(strips, roads, scaleAt(a.y + a.h / 2), () => uid('plot-'));
    if (!parted.size) continue;
    const all: Record<string, Plot> = {};
    for (const p of Object.values(plots)) for (const q of parted.get(p.id) ?? [p]) all[q.id] = q;
    next = { ...next, [a.id]: withPlots(a, all) };
  }
  return next;
}

/** A road drawn by hand, put on the map: the field strips it was drawn over are parted for it, as one step of the history with the road. */
export function addRoad(road: PathFeature, label: string) {
  useDoc.getState().commit(label, (d) => {
    const areas = partFields(d.areas, [roadLineOf(road)]);
    return { paths: { ...d.paths, [road.id]: road }, ...(areas === d.areas ? {} : { areas }) };
  });
}

/**
 * A road drawn by hand through these points, put on the map as the Road tool is set (see
 * EditorState.pathDefaults.road): of its line and width, laid as a curve or with corners, and,
 * begun on another road, of that road's kind if the tool says so. `on`: for each point, the road
 * it was put on (none: put freely). `view`: where it was drawn, on the map or in a place's 3D
 * view. It is selected, as anything just drawn is. Null: fewer than two points, or no map.
 */
export function drawRoad(raw: Vec2[], on: (string | null)[], view: '2d' | '3d' = '2d'): PathFeature | null {
  const road = roadThrough(raw, on);
  if (!road) return null;
  const st = useEditor.getState();
  const startOn = on[0] ?? null;
  const endOn = on[raw.length - 1] ?? null;
  // (a road drawn over fields parts them: it runs between two fields, not over one)
  addRoad(road, t('Draw road'));
  track('road_drawn', { snap: startOn ? (endOn ? 'both' : 'start') : endOn ? 'end' : 'none', kind: startOn && st.pathDefaults.road.inherit ? 'as_joined' : 'own', lay: st.pathDefaults.road.straight ? 'straight' : 'curve', view });
  st.select([{ kind: 'path', id: road.id }]);
  return road;
}

/** The road drawRoad would put on the map through these points, not yet on it: what a view shows while one is being laid. Null: fewer than two points, or no map. */
export function roadThrough(raw: Vec2[], on: (string | null)[]): PathFeature | null {
  const model = editor.model;
  if (!model || raw.length < 2) return null;
  const def = useEditor.getState().pathDefaults.road;
  // (the first point within the map, on one that goes around)
  const shift = model.geo.wrapX(raw[0][0]) - raw[0][0];
  // (a road begun on another may be of that road's kind: its class, true width and surface, and its line's look)
  const startOn = on[0] ?? null;
  const like = startOn && def.inherit ? useDoc.getState().doc.paths[startOn] : undefined;
  return {
    id: uid('path-'),
    kind: 'road',
    points: raw.map(([x, y]) => [x + shift, y] as Vec2),
    width: def.share * mapSpan(model.W, model.H),
    color: def.color,
    style: def.style,
    taper: false,
    name: '',
    hidden: false,
    locked: false,
    ...(like ? roadKindOf(like) : {}),
    ...(def.straight ? { corners: true } : {}),
  };
}
