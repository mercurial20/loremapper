import { smoothstep, uid } from '../core/math';
import { BIOMES } from '../core/planet';
import { t } from '../i18n';
import { buildingsOf, type Building, type Scale } from '../model/buildings';
import type { RoadLine } from '../model/buildingRules';
import { history } from '../model/history';
import { mapSpan } from '../model/names';
import { routeRoad } from '../model/roadRoute';
import { isOpenWater } from '../terrain/lakes';
import { riverDistance } from '../terrain/riverField';
import type { PathFeature } from '../model/types';
import { lineOf, planFields, planVillage, type PlannedStreet, type VillageEnv, type VillageForm, type VillagePlan } from '../model/village';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import type { AreaLand } from '../terrain/areaLand';
import type { TileChange } from '../terrain/TerrainModel';
import type { RasterArray } from '../terrain/TileGrid';
import { areaLands } from './areaLands';
import { settlementsOf } from '../model/settlements';
import { planOf, type Plot } from '../model/plots';
import { biomeIdAt, chooseSite, surroundings, VILLAGE_NEED } from '../model/site';
import { allBuildings, groundAt, roadLines, scaleAt, wetAt, withAll, withAllPlots } from './buildings';
import { editor } from './Editor';
import { flyToSettlement } from './areas';
import { surveyPlace } from './site';

/*
 * A village generated in a place: the plan (model/village.ts) made into the map's own things.
 * Its streets are roads, its houses buildings, its plots and fields the place's plots, with
 * fertile land painted under the fields and grass about the houses, all as if made by hand, and one step of the history; each can then be changed by hand.
 */

/** The channels of farmland and of grassland among the biomes' shares. */
const FARM = BIOMES.findIndex((b) => b.id === 'farm');
const GRASS = BIOMES.findIndex((b) => b.id === 'grass');
/** The village's ground is worked out on a lattice this many metres a side, and laid on the biomes' cells smoothly between its points. */
const FIELD_STEP_M = 6;
/** The village's open ground reaches this far from a street's edge and from a house or its plot, metres; fertile land keeps off ground steeper than this. */
const YARD_BY_ROAD_M = 14;
const YARD_BY_HOUSE_M = 22;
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
 * The ground of a village, painted in its place: fertile land under the strips of its fields
 * that are ploughed, and grass by its streets, about its houses and their plots, under its
 * meadows and its paddocks, for a village stands on open ground, whatever grew there; what it
 * does not use is left as it grew. Both are laid softly, their shares fading out over
 * a dozen metres, so their bounds lie as a painted biome's do and not along a ruled line.
 * Returns the change of the place's biomes (already made), or null if nothing was painted.
 */
function paintFields(land: AreaLand, plan: VillagePlan, reach: (x: number, y: number) => boolean, streets: RoadLine[], core: Building[], strips: Plot[]): TileChange | null {
  const s = scaleAt(plan.fields.y);
  const { x: cx, y: cy, rM } = plan.fields;
  // ---- on a lattice of points about the middle: where fertile land lies, and where the village's own open ground
  const n = Math.ceil((2 * rM) / FIELD_STEP_M) + 3 + 2 * Math.ceil(400 / FIELD_STEP_M);
  const half = ((n - 1) * FIELD_STEP_M) / 2;
  let soil: Float32Array = new Float32Array(n * n);
  let yard: Float32Array = new Float32Array(n * n);
  const wx = (i: number) => cx + (i * FIELD_STEP_M - half) / s.mx;
  const wy = (j: number) => cy + (j * FIELD_STEP_M - half) / s.my;
  // (a turned rectangle laid on the lattice with so much about it, and a round)
  const lay = (of: Float32Array, b: { x: number; y: number; w: number; d: number; rot: number }, pad: number) => {
    const u = (b.x - cx) * s.mx + half;
    const v = (b.y - cy) * s.my + half;
    const hw = b.w / 2 + pad;
    const hd = b.d / 2 + pad;
    const r = Math.hypot(hw, hd);
    const c = Math.cos(b.rot);
    const sn = Math.sin(b.rot);
    for (let j = Math.max(0, Math.floor((v - r) / FIELD_STEP_M)); j <= Math.min(n - 1, Math.ceil((v + r) / FIELD_STEP_M)); j++)
      for (let i = Math.max(0, Math.floor((u - r) / FIELD_STEP_M)); i <= Math.min(n - 1, Math.ceil((u + r) / FIELD_STEP_M)); i++) {
        const du = i * FIELD_STEP_M - u;
        const dv = j * FIELD_STEP_M - v;
        if (Math.abs(du * c + dv * sn) <= hw && Math.abs(-du * sn + dv * c) <= hd) of[j * n + i] = 1;
      }
  };
  // (fertile land: under the strips that are ploughed, and a little about them; a meadow is grass)
  for (const p of strips) lay(p.crop === 5 ? yard : soil, p, p.crop === 5 ? 5 : 9);
  // (the village's open ground: by its streets, about its houses and their plots, its paddocks)
  for (const b of core) lay(yard, b, YARD_BY_HOUSE_M);
  for (const r of streets)
    for (let k = 0; k < r.pts.length; k += 2) lay(yard, { x: r.pts[k][0], y: r.pts[k][1], w: 0, d: 0, rot: 0 }, r.halfM + YARD_BY_ROAD_M);
  // (neither beyond the place nor over water, nor fertile land on ground too steep to plough)
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      if (!soil[k] && !yard[k]) continue;
      const x = wx(i);
      const y = wy(j);
      if (!land.holds(x, y) || !reach(x, y)) {
        soil[k] = yard[k] = 0;
        continue;
      }
      if (!soil[k]) continue;
      const g = FIELD_STEP_M / 2;
      if (Math.hypot(groundAt(x + g / s.mx, y) - groundAt(x - g / s.mx, y), groundAt(x, y + g / s.my) - groundAt(x, y - g / s.my)) / (2 * g) > FIELD_STEEP) soil[k] = 0;
    }
  // (softened: each point takes of its neighbours, twice over)
  const soften = (of: Float32Array): Float32Array => {
    const out = new Float32Array(n * n);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        let sum = 0;
        for (let dj = -1; dj <= 1; dj++)
          for (let di = -1; di <= 1; di++) {
            const ni = Math.min(n - 1, Math.max(0, i + di));
            const nj = Math.min(n - 1, Math.max(0, j + dj));
            sum += of[nj * n + ni] * (di ? 1 : 2) * (dj ? 1 : 2);
          }
        out[j * n + i] = sum / 16;
      }
    return out;
  };
  soil = soften(soften(soil));
  yard = soften(soften(yard));
  const at = (of: Float32Array, x: number, y: number): number => {
    const fi = ((x - cx) * s.mx + half) / FIELD_STEP_M;
    const fj = ((y - cy) * s.my + half) / FIELD_STEP_M;
    const i = Math.floor(fi);
    const j = Math.floor(fj);
    if (i < 0 || j < 0 || i >= n - 1 || j >= n - 1) return 0;
    const u = fi - i;
    const v = fj - j;
    return (of[j * n + i] * (1 - u) + of[j * n + i + 1] * u) * (1 - v) + (of[(j + 1) * n + i] * (1 - u) + of[(j + 1) * n + i + 1] * u) * v;
  };
  // ---- laid on the place's biomes: so much of fertile land and of grass as the lattice says, the rest as it was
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
          const ofYard = smoothstep(0.25, 0.75, at(yard, x, y));
          const ofSoil = smoothstep(0.25, 0.75, at(soil, x, y)) * (1 - ofYard);
          if (ofYard + ofSoil < 0.02) continue;
          const o = (j * TS + i) * C;
          const rest = 1 - ofYard - ofSoil;
          let changed = false;
          for (let c = 0; c < C; c++) {
            const old = was ? was[o + c] : 0;
            const to = Math.round(old * rest + 255 * (c === FARM ? ofSoil : c === GRASS ? ofYard : 0));
            if (to === old) continue;
            if (!changed) {
              now ??= was ? was.slice() : g.newTileData();
              changed = true;
            }
            now![o + c] = to;
          }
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
 * A village generated in a place (see model/village.ts for the plan): its streets, its houses
 * and its fields, as one step of the history. Where it stands is chosen from the lie of the
 * place (see model/site.ts): level dry ground with water at hand, apart from the settlements
 * that are there; `at`: or about this point, for whoever knows better; `form`: of this form (see
 * model/villageStreets.ts) and not the one its ground asks for. Returns how many houses
 * it has; 0: there was no room for a village (and it is said why).
 */
export async function generateVillage(areaId: string, at?: [number, number], form?: VillageForm): Promise<number> {
  const st = useEditor.getState();
  const area = useDoc.getState().doc.areas[areaId];
  if (!area || !editor.model) return 0;
  // (the place is surveyed; its fine land is read for the lie of the ground and painted with the fields)
  const read = await surveyPlace(areaId);
  if (!read) return 0;
  const { sv, land } = read;
  const count = Object.values(useDoc.getState().doc.areas).reduce((sum, a) => sum + (a.kind === 'village' ? 1 : 0), 0);
  const site = at ? { x: at[0], y: at[1] } : chooseSite(sv, VILLAGE_NEED, `${areaId}-${count}`);
  if (!site) {
    st.notify(t('No room for a village in this place: it needs level dry ground some hundreds of metres across, apart from the settlements that are there.'), 'error');
    return 0;
  }
  const centre: [number, number] = [site.x, site.y];
  const s = scaleAt(centre[1]);
  // (a house or a street keeps a little off the place's edge, where its land fades into the world's)
  const off = 12 / s.mx;
  const inPlace = (x: number, y: number) => x >= area.x + off && y >= area.y + off && x <= area.x + area.w - off && y <= area.y + area.h - off;
  const roads = roadLines();
  const env: VillageEnv = {
    centre,
    scale: s,
    seed: `${areaId}-${count}-${Math.round(centre[0] * 64)}-${Math.round(centre[1] * 64)}`,
    groundAt,
    wetAt,
    inPlace,
    roads,
    buildings: allBuildings(),
    newId: () => uid('v-'),
    about: surroundings(sv, site.x, site.y),
    biomeAt: (x, y) => biomeIdAt(sv, x, y),
    form,
  };
  const plan = planVillage(env);
  if (!plan) {
    st.notify(t('No room for a village here: it needs dry ground that is not too steep, some hundreds of metres of it, inside the place.'), 'error');
    return 0;
  }
  const depth = history.depth;
  // ---- the streets and the houses: the document's
  const links = linkRoads(areaId, plan, centre, s, roads);
  const streets = Object.fromEntries([...plan.streets, ...links].map((p) => [p.id, roadOf(p)]));
  // (the common fields, once every road is known: a field gives way to a road)
  const own = plan.streets.map((p) => lineOf(p, s));
  const fields = planFields(env, plan, [...roads, ...own, ...links.map((p) => lineOf(p, s))]);
  useDoc.getState().commit(t('Generate a village'), (doc) => {
    const areas = withAllPlots(withAll(doc.areas, plan.buildings), [...plan.plots, ...fields.strips]);
    return { paths: { ...doc.paths, ...streets }, areas: { ...areas, [areaId]: { ...areas[areaId], kind: areas[areaId].kind === 'relief' ? 'village' : areas[areaId].kind } } };
  });
  // ---- the village's ground: the place's own land
  const change = paintFields(land, plan, fields.reach, own, [...plan.buildings, ...plan.plots.filter((p) => p.use !== 'jetty').map(planOf)], fields.strips);
  if (change) areaLands.strokeEnded(land, change, t('Generate a village'));
  // (the two are one act: undone and done again together)
  if (history.depth === depth + 2) history.joinTop(2, t('Generate a village'));
  st.notify(
    links.length
      ? t('A village of {n} houses was made, joined by road to {m} of its neighbours: all of it can be changed by hand', { n: plan.buildings.length, m: links.length })
      : t('A village of {n} houses was made: its streets, houses and fields can be changed by hand', { n: plan.buildings.length }),
  );
  // (the view is brought to the village: it stands where the land said, not where the view was)
  if (!at) {
    const made = settlementsOf({ [areaId]: useDoc.getState().doc.areas[areaId] }, scaleAt).find((v) => plan.buildings.some((b) => b.id === v.chief.id));
    if (made) flyToSettlement(made);
  }
  return plan.buildings.length;
}
