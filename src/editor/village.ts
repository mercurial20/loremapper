import { smoothstep, uid } from '../core/math';
import { BIOMES } from '../core/planet';
import { t } from '../i18n';
import { N_ } from '../i18n/mark';
import { buildingsOf, type Building, type Scale } from '../model/buildings';
import { runOf, type RoadLine } from '../model/buildingRules';
import { makeName } from './generation/placeNames';
import { history } from '../model/history';
import { mapSpan } from '../model/names';
import { routeRoad } from '../model/roadRoute';
import { isOpenWater } from '../terrain/lakes';
import { riverDistance } from '../terrain/riverField';
import type { PathFeature } from '../model/types';
import { lineOf, planFields, planVillage, type PlannedStreet, type TownForm, type VillageEnv, type VillageForm, type VillagePlan } from '../model/village';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import type { AreaLand } from '../terrain/areaLand';
import type { TileChange } from '../terrain/TerrainModel';
import type { RasterArray } from '../terrain/TileGrid';
import { areaLands } from './areaLands';
import { chiefOf, settlementsOf, withName } from '../model/settlements';
import { planOf, type Plot } from '../model/plots';
import { biomeIdAt, chooseSite, chooseSites, CITY_NEED, METROPOLIS_NEED, surroundings, TOWN_NEED, VILLAGE_NEED, withBuildings, type Survey } from '../model/site';
import { planTown } from '../model/town';
import { allBuildings, groundAt, roadLines, scaleAt, wetAt, withAll, withAllPlots } from './buildings';
import { editor } from './Editor';
import { flyTo, flyToSettlement } from './areas';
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
/** The village's open ground reaches this far from a street's edge and from a house or its plot, metres. */
const YARD_BY_ROAD_M = 14;
const YARD_BY_HOUSE_M = 22;

/** A street of the plan as a road of the map, of the street's true breadth: an earth road; `paved`: a town's street, cobbled (its lanes gravelled). */
function roadOf(st: PlannedStreet, paved = false): PathFeature {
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
    surface: paved ? (st.main ? 'stone' : 'gravel') : 'dirt',
    widthM: st.widthM,
  };
}

/**
 * How a settlement is joined by road to its neighbours. A village: to its `most` nearest, none
 * farther off than `farKm`. A town is where the roads of its country meet: beside its nearest
 * neighbours, every settlement within `gatherKm` comes to it (a market town's villages lay
 * within some ten kilometres, a ring of half a dozen about it), `gatherMost` of them at most;
 * and their roads run together on the way, so that three to five enter the town itself.
 */
/** A road bridges a river no broader than twice this, metres: where a point of the river lies farther than this from its bank, no bridge is built. */
const BRIDGE_HALF_M = 55;

interface Links {
  most: number;
  farKm: number;
  gatherKm: number;
  gatherMost: number;
  /** A village goes to its market: the nearest town within this many km is joined to it, whichever its nearest neighbours are. */
  townKm: number;
}
const VILLAGE_LINKS: Links = { most: 2, farKm: 40, gatherKm: 0, gatherMost: 0, townKm: 8 };
const TOWN_LINKS: Links = { most: 4, farKm: 40, gatherKm: 8, gatherMost: 8, townKm: 0 };
/** A city draws roads from farther off and from more: it is the chief place of a country, not of a parish or two. */
const CITY_LINKS: Links = { most: 6, farKm: 60, gatherKm: 14, gatherMost: 12, townKm: 0 };

/** What a town's site needs, by how large the town is to be. */
const needOf = (size: 'town' | 'city' | 'metropolis') => (size === 'metropolis' ? METROPOLIS_NEED : size === 'city' ? CITY_NEED : TOWN_NEED);

/**
 * The roads from a settlement just planned to its neighbours (see Links): each led over the land
 * from the end of one of its main streets, or from a road just led from it that passes nearer
 * (roads to neighbours that lie the same way run together and part on the way), to the
 * neighbour's nearest road (see routeRoad: round hills, off open water, over a river only where
 * it must). None where a road already joins the two. A neighbour is a hamlet or larger: no road
 * is led to a hut alone.
 */
function linkRoads(plan: VillagePlan, centre: [number, number], s: Scale, roads: RoadLine[], links: Links): PlannedStreet[] {
  const world = editor.model!;
  const near = settlementsOf(useDoc.getState().doc.areas, scaleAt)
    .filter((v) => v.count >= 3)
    .map((v) => ({ x: v.x, y: v.y, town: v.size === 'town', far: Math.hypot((v.x - centre[0]) * s.mx, (v.y - centre[1]) * s.my) / 1000 }))
    .filter((v) => v.far <= links.farKm)
    .sort((a, b) => a.far - b.far);
  const market = near.find((v) => v.town && v.far <= links.townKm);
  const take = near.filter((v, i) => i < links.most || (v.far <= links.gatherKm && i < links.gatherMost) || v === market);
  const m = (a: [number, number], b: [number, number]) => Math.hypot((a[0] - b[0]) * s.mx, (a[1] - b[1]) * s.my);
  const land = {
    heightAt: (x: number, y: number) => world.heightAt(x, y),
    // (a river is bridged where it is narrow: one broader than a bridge spans is water a road goes round, as it goes round a lake)
    waterAt: (x: number, y: number) => {
      if (isOpenWater(world, x, y)) return 'open' as const;
      const bank = editor.rivers ? riverDistance(editor.rivers.grid, world.geo.wrapX(x), y) * world.geo.kmPerCellY * 1000 : 1;
      return bank < -BRIDGE_HALF_M ? ('open' as const) : bank < 0 ? ('river' as const) : ('dry' as const);
    },
    mx: s.mx,
    my: s.my,
  };
  const mains = plan.streets.filter((st) => st.main);
  const ends: [number, number][] = mains.length ? mains.flatMap((st) => [st.points[0], st.points[st.points.length - 1]]) : [centre];
  const out: PlannedStreet[] = [];
  const led: RoadLine[] = [];
  for (const n of take) {
    const there: [number, number] = [n.x, n.y];
    // (from the street's end that looks that way, or from a road just led that passes nearer; to the neighbour's road nearest us, within its village)
    let from = ends.reduce((a, b) => (m(b, there) < m(a, there) ? b : a));
    for (const l of led) for (const p of l.pts) if (m(p, there) < m(from, there)) from = p;
    let to = there;
    for (const r of roads) for (const p of r.pts) if (m(p, there) < 500 && m(p, from) < m(to, from)) to = p;
    // (a road that runs by both already joins them)
    if ([...roads, ...led].some((r) => r.pts.some((p) => m(p, from) < 300) && r.pts.some((p) => m(p, to) < 300))) continue;
    const way = routeRoad(land, from, to, 1);
    if (!way) continue;
    const street: PlannedStreet = { id: uid('v-'), points: way.filter((_, i) => i % 2 === 0 || i === way.length - 1), widthM: 5, main: true };
    out.push(street);
    led.push(lineOf(street, s));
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
  // (neither beyond the place nor over water. All of a strip's ground is painted, a bump in it
  // too: a strip was planned off ground too steep to plough, and what grew there is gone)
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      if (!soil[k] && !yard[k]) continue;
      if (!land.holds(wx(i), wy(j)) || !reach(wx(i), wy(j))) soil[k] = yard[k] = 0;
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

/** What generating a settlement took last, ms by its step: survey, plan, roads, fields, commit, ground. For whoever asks where the time goes. */
export const lastTimes: Record<string, number> = {};

/** A step of a long piece of work shown to the user (see the store's `busy`), and the screen given a moment to show it: the work that follows holds the page. */
async function shown(step: string): Promise<void> {
  useEditor.getState().set({ busy: step });
  await new Promise((done) => setTimeout(done, 24));
}

/** How many pieces of work are holding the page: the user's clicks on what would begin another are not taken while one is (see `working`). */
let held = 0;

/** Work that holds the page, shown as busy from its first step to its end: none other is begun meanwhile (a second click on Generate, half a minute on, made a second town). Returns `idle` where work is going on already. */
async function working<T>(idle: T, work: () => Promise<T>): Promise<T> {
  if (held) return idle;
  held++;
  try {
    return await work();
  } finally {
    held--;
    useEditor.getState().set({ busy: null });
  }
}

/** A settlement planned and not yet built: where, of what kind, and its plan (see prepareSettlement, buildSettlement). */
export interface Prepared {
  areaId: string;
  what: 'village' | 'town';
  town: boolean;
  size: 'town' | 'city' | 'metropolis';
  label: string;
  land: AreaLand;
  env: VillageEnv;
  plan: VillagePlan;
  centre: [number, number];
  s: Scale;
  roads: RoadLine[];
}

/**
 * A village or a town planned in a place (see model/village.ts and model/town.ts for the
 * plans), nothing of it built yet. Where it stands is chosen from the lie of the place (see
 * model/site.ts): level dry ground with water at hand, apart from the settlements that are
 * there; `at`: or about this point, for whoever knows better; `form`: of this form (see
 * model/villageStreets.ts) and not the one its ground asks for; `shuffle`: another plan for the
 * same site, by another run of chances; `known`: the place as surveyed already. Null: there was
 * no room (and it is said why, unless `quiet`).
 */
async function prepareSettlement(areaId: string, what: 'village' | 'town', at?: [number, number], form?: VillageForm | TownForm, how: { apartM?: number; quiet?: boolean; shuffle?: number; known?: { sv: Survey; land: AreaLand } } = {}): Promise<Prepared | null> {
  const town = what === 'town';
  const size = useEditor.getState().townSize;
  const label = town ? t('Generate a town') : t('Generate a village');
  const st = useEditor.getState();
  const area = useDoc.getState().doc.areas[areaId];
  const shuffle = how.shuffle ?? 0;
  if (!area || !editor.model) return null;
  let t0 = performance.now();
  // (the place is surveyed; its fine land is read for the lie of the ground and painted with the fields)
  const read = how.known ?? (await surveyPlace(areaId));
  if (!read) return null;
  const { sv, land } = read;
  lastTimes.survey = Math.round(performance.now() - t0);
  t0 = performance.now();
  const count = Object.values(useDoc.getState().doc.areas).reduce((sum, a) => sum + (a.kind === 'village' ? 1 : 0), 0);
  const site = at ? { x: at[0], y: at[1] } : chooseSite(sv, { ...(town ? needOf(size) : VILLAGE_NEED), ...(how.apartM ? { apartM: how.apartM } : {}) }, `${areaId}-${count}`);
  if (!site) {
    if (!how.quiet) st.notify(
      town
        ? t('No room for a town in this place: it needs level dry ground some 600 m across with land about it, apart from the settlements that are there. A place of 3 km and more suits a town.')
        : t('No room for a village in this place: it needs level dry ground some hundreds of metres across, apart from the settlements that are there.'),
      'error',
    );
    return null;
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
    seed: `${areaId}-${count}-${Math.round(centre[0] * 64)}-${Math.round(centre[1] * 64)}${shuffle ? `-${shuffle}` : ''}`,
    groundAt,
    wetAt,
    inPlace,
    roads,
    buildings: allBuildings(),
    newId: () => uid('v-'),
    about: surroundings(sv, site.x, site.y),
    biomeAt: (x, y) => biomeIdAt(sv, x, y),
    form,
    size: town ? size : undefined,
  };
  const plan = town ? planTown(env) : planVillage(env);
  lastTimes.plan = Math.round(performance.now() - t0);
  if (!plan) {
    if (!how.quiet) st.notify(town ? t('No room for a town here: it needs dry ground that is not too steep, some hundreds of metres of it, inside the place.') : t('No room for a village here: it needs dry ground that is not too steep, some hundreds of metres of it, inside the place.'), 'error');
    return null;
  }
  return { areaId, what, town, size, label, land, env, plan, centre, s, roads };
}

/**
 * A settlement that was planned, built: its streets and houses into the document, roads to its
 * neighbours, its fields, its ground painted, all as one step of the history. Returns how many
 * buildings it has.
 */
async function buildSettlement(p: Prepared, how: { quiet?: boolean; fly?: boolean } = {}): Promise<number> {
  const { areaId, town, size, label, land, env, plan, centre, s, roads } = p;
  const began = performance.now();
  const depth = history.depth;
  const named = Object.keys(buildingsOf(useDoc.getState().doc.areas[areaId])).length > 0;
  let t0 = performance.now();
  const lap = (name: string) => {
    lastTimes[name] = Math.round(performance.now() - t0);
    t0 = performance.now();
  };
  // ---- the streets and the houses: the document's
  const links = linkRoads(plan, centre, s, roads, town ? (size === 'town' ? TOWN_LINKS : CITY_LINKS) : VILLAGE_LINKS);
  // (all that is made at this stroke bears one mark: the whole can be taken away or made anew: see editor/settlements.ts)
  const set = uid('set-');
  for (const b of plan.buildings) b.set = set;
  for (const q of plan.plots) q.set = set;
  const streets = Object.fromEntries([...plan.streets.map((p) => [p.id, { ...roadOf(p, town), settlement: set }] as const), ...links.map((p) => [p.id, { ...roadOf(p), settlement: set }] as const)]);
  lap('roads');
  await shown(t('Laying out the fields…'));
  t0 = performance.now();
  // (the common fields, once every road is known: a field gives way to a road)
  const own = plan.streets.map((p) => lineOf(p, s));
  const fields = planFields(env, plan, [...roads, ...own, ...links.map((p) => lineOf(p, s))]);
  lap('fields');
  await shown(t('Building…'));
  t0 = performance.now();
  useDoc.getState().commit(label, (doc) => {
    let areas = withAllPlots(withAll(doc.areas, plan.buildings), [...plan.plots, ...fields.strips.map((q) => ({ ...q, set }))]);
    // (the first settlement of a place bears the place's name; one made beside it, a town's village, is given a name of its own)
    const chief = named ? chiefOf(plan.buildings.filter((b) => b.kind !== 'castle')) : undefined;
    if (chief) areas = { ...areas, [areaId]: withName(areas[areaId], chief.id, makeName('town', runOf(env.seed + '-name'))) };
    return { paths: { ...doc.paths, ...streets }, areas: { ...areas, [areaId]: { ...areas[areaId], kind: areas[areaId].kind === 'relief' || (town && areas[areaId].kind === 'village') ? (town ? 'city' : 'village') : areas[areaId].kind } } };
  });
  lap('commit');
  // ---- the village's ground: the place's own land
  const change = paintFields(land, plan, fields.reach, own, [...plan.buildings, ...plan.plots.filter((p) => p.use !== 'jetty').map(planOf)], fields.strips);
  if (change) areaLands.strokeEnded(land, change, label);
  lap('ground');
  // (the two are one act: undone and done again together)
  if (history.depth === depth + 2) history.joinTop(2, label);
  const st = useEditor.getState();
  const told = { n: plan.buildings.length, m: links.length };
  if (!how.quiet) st.notify(
    town
      ? links.length
        ? t('A town of {n} buildings was made, {m} roads led to it from its neighbours: all of it can be changed by hand', told)
        : t('A town of {n} buildings was made: its streets, houses and fields can be changed by hand', told)
      : links.length
        ? t('A village of {n} houses was made, joined by road to {m} of its neighbours: all of it can be changed by hand', told)
        : t('A village of {n} houses was made: its streets, houses and fields can be changed by hand', told),
  );
  // (the view is brought to the village: it stands where the land said, not where the view was)
  lastTimes.total = Math.round(performance.now() - began);
  if (how.fly !== false && !how.quiet) {
    const made = settlementsOf({ [areaId]: useDoc.getState().doc.areas[areaId] }, scaleAt).find((v) => plan.buildings.some((b) => b.id === v.chief.id));
    if (made) flyToSettlement(made);
  }
  return plan.buildings.length;
}

/**
 * A village or a town generated in a place: planned (see prepareSettlement) and built (see
 * buildSettlement) at once, shown as busy the while. Returns how many buildings it has; 0:
 * there was no room for one, or other work was going on.
 */
export async function generateSettlement(areaId: string, what: 'village' | 'town', at?: [number, number], form?: VillageForm | TownForm, how: { apartM?: number; quiet?: boolean; fly?: boolean; known?: { sv: Survey; land: AreaLand } } = {}): Promise<number> {
  const run = async () => {
    if (!how.quiet) await shown(what === 'town' ? t('Planning the town…') : t('Planning the village…'));
    const p = await prepareSettlement(areaId, what, at, form, how);
    return p ? buildSettlement(p, { quiet: how.quiet, fly: how.fly ?? !at }) : 0;
  };
  // (a part of a larger piece of work, a town's villages, is not held up by the whole)
  return how.quiet ? run() : working(0, run);
}

/** A village generated in a place (see generateSettlement). */
export const generateVillage = (areaId: string, at?: [number, number], form?: VillageForm) => generateSettlement(areaId, 'village', at, form);

/** A town generated in a place (see generateSettlement). */
export const generateTown = (areaId: string, at?: [number, number], form?: TownForm) => generateSettlement(areaId, 'town', at, form);

/** A town's villages stand this far apart at least, metres; and a place has one to so many square kilometres, six at most. */
const COUNTRY_APART_M = 1500;
const COUNTRY_KM2 = 6;

/**
 * A town with its country, generated in a place: the town where the place suits one best, then
 * villages about it, as many as the place has room for (a market town had a ring of half a dozen
 * within a morning's walk), each on its own site and joined by road to the town and to its
 * neighbours. One step of the history. Returns how many villages were made beside the town; -1:
 * there was no room for the town.
 */
export async function generateCountry(areaId: string): Promise<number> {
  const st = useEditor.getState();
  const area = useDoc.getState().doc.areas[areaId];
  if (!area) return -1;
  return working(-1, async () => {
    const depth = history.depth;
    await shown(t('Planning the town…'));
    // (the place is surveyed once: its ground does not change as it is built on, only what stands on it)
    const read = await surveyPlace(areaId);
    if (!read) return -1;
    const town = await prepareSettlement(areaId, 'town', undefined, undefined, { quiet: true, known: read });
    if (!town || !(await buildSettlement(town, { quiet: true }))) {
      st.notify(t('No room for a town in this place: it needs level dry ground some 600 m across with land about it, apart from the settlements that are there. A place of 3 km and more suits a town.'), 'error');
      return -1;
    }
    const s = scaleAt(area.y + area.h / 2);
    const most = Math.max(1, Math.min(st.townSize === 'town' ? 6 : 10, Math.round((area.w * s.mx * area.h * s.my) / 1e6 / COUNTRY_KM2)));
    let villages = 0;
    while (villages < most) {
      await shown(t('Building village {n} of {m}…', { n: villages + 1, m: most }));
      const village = await prepareSettlement(areaId, 'village', undefined, undefined, { apartM: COUNTRY_APART_M, quiet: true, known: { sv: withBuildings(read.sv, allBuildings()), land: read.land } });
      if (!village || !(await buildSettlement(village, { quiet: true }))) break;
      villages++;
    }
    if (history.depth > depth + 1) history.joinTop(history.depth - depth, t('Generate a town and its villages'));
    st.notify(t('A town and {m} villages about it were made, joined by roads: all of it can be changed by hand', { m: villages }));
    flyTo({ x: area.x, y: area.y, w: area.w, h: area.h }, 0.9);
    return villages;
  });
}

/** How many sites are offered for a settlement, and how near an offered site's mark a click is its own, px. */
const SITES_OFFERED = 4;
const SITE_HIT_PX = 18;

/**
 * The choosing of a settlement's site begun: the place is surveyed and its best sites are
 * offered, each with what speaks for it (see model/site.ts), marked on the map; the next click
 * chooses one of them, or any point of the place (see pickSite). The view is brought to the
 * whole place, so that the offers are all seen.
 */
export async function offerSites(areaId: string, what: 'village' | 'town'): Promise<void> {
  const st = useEditor.getState();
  if (held) return;
  const area = useDoc.getState().doc.areas[areaId];
  const read = await surveyPlace(areaId);
  if (!area || !read) return;
  const { sv } = read;
  const count = Object.values(useDoc.getState().doc.areas).reduce((sum, a) => sum + (a.kind === 'village' ? 1 : 0), 0);
  const sites = chooseSites(sv, what === 'town' ? needOf(st.townSize) : VILLAGE_NEED, `${areaId}-${count}`, SITES_OFFERED).map((site) => {
    const about = surroundings(sv, site.x, site.y);
    const [i, j] = sv.at(site.x, site.y).map(Math.round);
    const why: string[] = [];
    const water = Math.min(about.stillM, about.riverM);
    if (about.stillM < 400) why.push(N_('by the lake'));
    else if (about.riverM < 350) why.push(N_('by the river'));
    else why.push(water < 1100 ? N_('water a walk off') : N_('far from water'));
    if (sv.toRoad[j * sv.cols + i] <= 150) why.push(N_('on the road'));
    const land = Object.entries(about.land).sort((a, b) => b[1] - a[1])[0];
    const ground: Record<string, string> = { forest: N_('in the forest'), steppe: N_('on the steppe'), farm: N_('on fertile land'), grass: N_('on open grass') };
    if (land && land[1] >= 0.45 && ground[land[0]]) why.push(ground[land[0]]);
    why.push(about.slope > 0.06 ? N_('on a slope') : N_('on level ground'));
    return { x: site.x, y: site.y, why: why.slice(0, 3) };
  });
  if (!sites.length) {
    st.notify(
      what === 'town'
        ? t('No room for a town in this place: it needs level dry ground some 600 m across with land about it, apart from the settlements that are there. A place of 3 km and more suits a town.')
        : t('No room for a village in this place: it needs level dry ground some hundreds of metres across, apart from the settlements that are there.'),
      'error',
    );
    return;
  }
  st.set({ sitePick: { area: areaId, what, sites } });
  flyTo({ x: area.x, y: area.y, w: area.w, h: area.h }, 0.85);
}

/** The settlement whose plan is shown and not yet built (see previewSettlement): what the store's `planPreview` tells of. */
let previewed: Prepared | null = null;
export const previewedPlan = (): Prepared | null => previewed;

/**
 * A settlement planned at a point of a place and its plan shown on the map, nothing built: the
 * user looks at it, asks for another plan of the same site (`shuffle`: which), tries another
 * place, or has it built (see buildPreviewed). The view is brought to the plan.
 */
export async function previewSettlement(areaId: string, what: 'village' | 'town', at: [number, number], shuffle = 0): Promise<void> {
  await working(undefined, async () => {
    await shown(what === 'town' ? t('Planning the town…') : t('Planning the village…'));
    const p = await prepareSettlement(areaId, what, at, undefined, { shuffle });
    const st = useEditor.getState();
    previewed = p;
    st.set({ sitePick: null, planPreview: p ? { area: areaId, what, at, shuffle, buildings: p.plan.buildings.length } : null });
    if (!p) return;
    // (the view to the plan: all of it, with a little about it)
    let reach = 80;
    for (const b of p.plan.buildings) reach = Math.max(reach, Math.hypot((b.x - at[0]) * p.s.mx, (b.y - at[1]) * p.s.my));
    const w = (2 * (reach + 60)) / p.s.mx;
    const h = (2 * (reach + 60)) / p.s.my;
    flyTo({ x: at[0] - w / 2, y: at[1] - h / 2, w, h }, 0.92);
  });
}

/** The settlement whose plan is shown, built as planned (see previewSettlement). */
export async function buildPreviewed(): Promise<void> {
  const p = previewed;
  if (!p) return;
  await working(undefined, async () => {
    previewed = null;
    useEditor.getState().set({ planPreview: null });
    await shown(t('Building…'));
    await buildSettlement(p, { fly: false });
  });
}

/** The plan shown is given up: nothing is built. */
export function dropPreview(): void {
  previewed = null;
  useEditor.getState().set({ planPreview: null });
}

/**
 * A site chosen for the settlement being generated (see offerSites): the offered site whose mark
 * the click fell on, or the point clicked itself where it lies in the place (a site of the
 * user's own). `offer`: the site of that place in the offers, chosen from the bar and not on
 * the map. The settlement is planned there and its plan shown (see previewSettlement).
 */
export async function pickSite(x: number, y: number, offer?: number): Promise<void> {
  const st = useEditor.getState();
  const pick = st.sitePick;
  if (!pick) return;
  const area = useDoc.getState().doc.areas[pick.area];
  const zoom = editor.renderer?.camera.zoom ?? 1;
  const hit = offer !== undefined ? pick.sites[offer] : pick.sites.find((site) => Math.hypot(site.x - x, site.y - y) * zoom <= SITE_HIT_PX);
  const at: [number, number] | null = hit ? [hit.x, hit.y] : area && x >= area.x && y >= area.y && x <= area.x + area.w && y <= area.y + area.h ? [x, y] : null;
  if (!at) {
    st.notify(t('Click within the place: a settlement is generated in the place you are in.'), 'error');
    return;
  }
  // (its plan is shown first: it is built when the user says so)
  await previewSettlement(pick.area, pick.what, at);
}
