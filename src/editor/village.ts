import { uid } from '../core/math';
import { BIOMES } from '../core/planet';
import { t } from '../i18n';
import { buildingsOf, holds, type Building, type Scale } from '../model/buildings';
import { nearestOnRoad, type RoadLine } from '../model/buildingRules';
import { history } from '../model/history';
import { mapSpan } from '../model/names';
import { routeRoad } from '../model/roadRoute';
import { isOpenWater } from '../terrain/lakes';
import { riverDistance } from '../terrain/riverField';
import type { PathFeature } from '../model/types';
import { lineOf, planVillage, type PlannedStreet, type VillagePlan } from '../model/village';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import type { AreaLand } from '../terrain/areaLand';
import type { TileChange } from '../terrain/TerrainModel';
import type { RasterArray } from '../terrain/TileGrid';
import { areaLands } from './areaLands';
import { planOf } from '../model/plots';
import { allBuildings, groundAt, roadLines, scaleAt, wetAt, withAll, withAllPlots } from './buildings';
import { editor } from './Editor';

/*
 * A village generated in a place: the plan (model/village.ts) made into the map's own things.
 * Its streets are roads, its houses buildings, its fields farmland painted in the place about
 * them, all as if made by hand, and one step of the history; each can then be changed by hand.
 */

/** The channels of farmland and of grassland among the biomes' shares. */
const FARM = BIOMES.findIndex((b) => b.id === 'farm');
const GRASS = BIOMES.findIndex((b) => b.id === 'grass');
/** The fields' mask is worked out on a lattice this many metres a side, and laid on the biomes' cells smoothly between its points. */
const FIELD_STEP_M = 6;
/** Fields keep this far from a street's edge and from a house, metres; and off ground steeper than this. */
const FIELD_OFF_ROAD_M = 5;
const FIELD_OFF_HOUSE_M = 9;
const FIELD_STEEP = 0.16;

/** A street of the plan as a road of the map: an earth road, of the street's true breadth. */
function roadOf(st: PlannedStreet): PathFeature {
  const model = editor.model!;
  const def = useEditor.getState().pathDefaults.road;
  return {
    id: st.id,
    kind: 'road',
    points: st.points,
    width: def.share * mapSpan(model.W, model.H),
    color: def.color,
    style: def.style,
    taper: false,
    name: '',
    hidden: false,
    locked: false,
    roadClass: st.main ? 'road' : 'trail',
    surface: 'dirt',
    widthM: st.widthM,
  };
}

/** A village is joined by road to this many of its nearest neighbours at most, and to none farther off than this, km. */
const LINKS_MOST = 2;
const LINK_FAR_KM = 40;

/**
 * The roads from a village just planned to its neighbours: to the nearest settlements of the
 * map (places of a kind that hold buildings), two at most, each led over the land from the end
 * of the village's main street to the neighbour's nearest road (see routeRoad: round hills, off
 * open water, over a river only where it must). None where a road already joins the two.
 */
function linkRoads(areaId: string, plan: VillagePlan, centre: [number, number], s: Scale, roads: RoadLine[]): PlannedStreet[] {
  const world = editor.model!;
  const near: { x: number; y: number; far: number }[] = [];
  for (const a of Object.values(useDoc.getState().doc.areas)) {
    const bs = Object.values(buildingsOf(a));
    if (a.id === areaId || a.kind === 'relief' || !bs.length) continue;
    const x = bs.reduce((sum, b) => sum + b.x, 0) / bs.length;
    const y = bs.reduce((sum, b) => sum + b.y, 0) / bs.length;
    const far = Math.hypot((x - centre[0]) * s.mx, (y - centre[1]) * s.my) / 1000;
    if (far <= LINK_FAR_KM) near.push({ x, y, far });
  }
  near.sort((a, b) => a.far - b.far);
  const main = plan.streets.find((st) => st.main);
  const m = (a: [number, number], b: [number, number]) => Math.hypot((a[0] - b[0]) * s.mx, (a[1] - b[1]) * s.my);
  const land = {
    heightAt: (x: number, y: number) => world.heightAt(x, y),
    waterAt: (x: number, y: number) => (isOpenWater(world, x, y) ? ('open' as const) : editor.rivers && riverDistance(editor.rivers.grid, world.geo.wrapX(x), y) < 0 ? ('river' as const) : ('dry' as const)),
    mx: s.mx,
    my: s.my,
  };
  const out: PlannedStreet[] = [];
  for (const n of near.slice(0, LINKS_MOST)) {
    const there: [number, number] = [n.x, n.y];
    // (from the end of the main street that looks that way; to the neighbour's road nearest us, within its village)
    const ends: [number, number][] = main ? [main.points[0], main.points[main.points.length - 1]] : [centre];
    const from = ends.reduce((a, b) => (m(b, there) < m(a, there) ? b : a));
    let to = there;
    for (const r of roads) for (const p of r.pts) if (m(p, there) < 500 && m(p, from) < m(to, from)) to = p;
    // (a road that runs by both already joins them)
    if (roads.some((r) => r.pts.some((p) => m(p, from) < 300) && r.pts.some((p) => m(p, to) < 300))) continue;
    const way = routeRoad(land, from, to, 1);
    if (!way) continue;
    out.push({ id: uid('v-'), points: way.filter((_, i) => i % 2 === 0 || i === way.length - 1), widthM: 5, main: true });
  }
  return out;
}

/**
 * The fields about a village, painted in its place as farmland: a round about the village's
 * middle, its edge uneven, less the streets with a strip beside them, the houses with their
 * yards, water, and ground too steep to plough. The streets' sides and the yards are painted as
 * grass: a village stands on open ground, whatever grew there. Returns the change of the place's
 * biomes (already made), or null if nothing was painted.
 */
function paintFields(land: AreaLand, plan: VillagePlan, roads: RoadLine[], buildings: Building[]): TileChange | null {
  const s = scaleAt(plan.fields.y);
  const { x: cx, y: cy, rM } = plan.fields;
  // ---- the mask on a lattice of points about the middle: 1 where a field may lie
  const n = Math.ceil((2 * rM) / FIELD_STEP_M) + 3;
  const half = ((n - 1) * FIELD_STEP_M) / 2;
  const mask = new Float32Array(n * n);
  // (and where the village's own open ground lies: by its streets and about its houses)
  const yard = new Float32Array(n * n);
  const wx = (i: number) => cx + (i * FIELD_STEP_M - half) / s.mx;
  const wy = (j: number) => cy + (j * FIELD_STEP_M - half) / s.my;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = wx(i);
      const y = wy(j);
      const dx = (x - cx) * s.mx;
      const dy = (y - cy) * s.my;
      // (the round's edge wanders: fields reach farther here, less far there)
      const a = Math.atan2(dy, dx);
      const edge = rM * (0.84 + 0.1 * Math.sin(3 * a + 1.3) + 0.06 * Math.sin(7 * a + 0.4));
      if (Math.hypot(dx, dy) > edge || !land.holds(x, y) || wetAt(x, y)) continue;
      if (roads.some((r) => (nearestOnRoad(r, s, x, y)?.d ?? Infinity) < r.halfM + FIELD_OFF_ROAD_M) || buildings.some((b) => holds(b, s, x, y, FIELD_OFF_HOUSE_M))) {
        yard[j * n + i] = 1;
        continue;
      }
      const g = FIELD_STEP_M / 2;
      if (Math.hypot(groundAt(x + g / s.mx, y) - groundAt(x - g / s.mx, y), groundAt(x, y + g / s.my) - groundAt(x, y - g / s.my)) / (2 * g) > FIELD_STEEP) continue;
      mask[j * n + i] = 1;
    }
  const at = (of: Float32Array, x: number, y: number): number => {
    const mask = of;
    const fi = ((x - cx) * s.mx + half) / FIELD_STEP_M;
    const fj = ((y - cy) * s.my + half) / FIELD_STEP_M;
    const i = Math.floor(fi);
    const j = Math.floor(fj);
    if (i < 0 || j < 0 || i >= n - 1 || j >= n - 1) return 0;
    const u = fi - i;
    const v = fj - j;
    return (mask[j * n + i] * (1 - u) + mask[j * n + i + 1] * u) * (1 - v) + (mask[(j + 1) * n + i] * (1 - u) + mask[(j + 1) * n + i + 1] * u) * v;
  };
  // ---- laid on the place's biomes: farmland alone where the mask says, the rest as it was
  const g = land.model.biome;
  const C = g.channels;
  const TS = g.TS;
  const [ax0, ay0] = land.toArea(wx(0), wy(0));
  const [ax1, ay1] = land.toArea(wx(n - 1), wy(n - 1));
  const before = new Map<number, RasterArray | null>();
  const after = new Map<number, RasterArray | null>();
  for (let ty = Math.max(0, Math.floor(ay0 / g.scale / TS)); ty <= Math.min(g.NY - 1, Math.floor(ay1 / g.scale / TS)); ty++)
    for (let tx = Math.max(0, Math.floor(ax0 / g.scale / TS)); tx <= Math.min(g.NX - 1, Math.floor(ax1 / g.scale / TS)); tx++) {
      const was = g.tileAt(tx, ty) ?? null;
      let now: RasterArray | null = null;
      for (let j = 0; j < TS; j++)
        for (let i = 0; i < TS; i++) {
          const [x, y] = land.toWorld((tx * TS + i + 0.5) * g.scale, (ty * TS + j + 0.5) * g.scale);
          const field = at(mask, x, y) >= 0.5;
          if (!field && at(yard, x, y) < 0.5) continue;
          const to = field ? FARM : GRASS;
          const o = (j * TS + i) * C;
          if (was && was[o + to] === 255) continue;
          now ??= was ? was.slice() : g.newTileData();
          for (let c = 0; c < C; c++) now[o + c] = c === to ? 255 : 0;
        }
      if (!now) continue;
      before.set(g.key(tx, ty), was ? was.slice() : null);
      after.set(g.key(tx, ty), now);
    }
  if (!after.size) return null;
  const change: TileChange = { layer: 'biome', before, after };
  land.model.applyTiles(change, 'after');
  return change;
}

/**
 * A village generated in a place, about a point of it (see model/village.ts for the plan): its
 * streets, its houses and its fields, as one step of the history. Returns how many houses it
 * has; 0: there was no room for a village there (and it is said why).
 */
export async function generateVillage(areaId: string, centre: [number, number]): Promise<number> {
  const st = useEditor.getState();
  const area = useDoc.getState().doc.areas[areaId];
  if (!area || !editor.model) return 0;
  // (its fine land is read for the lie of the ground and painted with the fields: opened first)
  const land = await areaLands.open(areaId);
  if (!land) return 0;
  const s = scaleAt(centre[1]);
  // (a house or a street keeps a little off the place's edge, where its land fades into the world's)
  const off = 12 / s.mx;
  const inPlace = (x: number, y: number) => x >= area.x + off && y >= area.y + off && x <= area.x + area.w - off && y <= area.y + area.h - off;
  const roads = roadLines();
  const count = Object.values(useDoc.getState().doc.areas).reduce((sum, a) => sum + (a.kind === 'village' ? 1 : 0), 0);
  const plan = planVillage({
    centre,
    scale: s,
    seed: `${areaId}-${count}-${Math.round(centre[0] * 64)}-${Math.round(centre[1] * 64)}`,
    groundAt,
    wetAt,
    inPlace,
    roads,
    buildings: allBuildings(),
    newId: () => uid('v-'),
  });
  if (!plan) {
    st.notify(t('No room for a village here: it needs dry ground that is not too steep, some hundreds of metres of it, inside the place.'), 'error');
    return 0;
  }
  const depth = history.depth;
  // ---- the streets and the houses: the document's
  const links = linkRoads(areaId, plan, centre, s, roads);
  const streets = Object.fromEntries([...plan.streets, ...links].map((p) => [p.id, roadOf(p)]));
  useDoc.getState().commit(t('Generate a village'), (doc) => {
    const areas = withAllPlots(withAll(doc.areas, plan.buildings), plan.plots);
    return { paths: { ...doc.paths, ...streets }, areas: { ...areas, [areaId]: { ...areas[areaId], kind: areas[areaId].kind === 'relief' ? 'village' : areas[areaId].kind } } };
  });
  // ---- the fields: the place's own land
  const change = paintFields(land, plan, [...roads, ...plan.streets.map((p) => lineOf(p, s))], [...allBuildings(), ...plan.plots.map(planOf)]);
  if (change) areaLands.strokeEnded(land, change, t('Generate a village'));
  // (the two are one act: undone and done again together)
  if (history.depth === depth + 2) history.joinTop(2, t('Generate a village'));
  st.notify(
    links.length
      ? t('A village of {n} houses was made, joined by road to {m} of its neighbours: all of it can be changed by hand', { n: plan.buildings.length, m: links.length })
      : t('A village of {n} houses was made: its streets, houses and fields can be changed by hand', { n: plan.buildings.length }),
  );
  return plan.buildings.length;
}
