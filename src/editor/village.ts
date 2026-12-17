import { formatLength } from '../core/units';
import type { TownHistory } from '../model/townHistory';
import { track, type EventProps } from '../analytics';
import { smoothstep, uid } from '../core/math';
import { BIOMES } from '../core/planet';
import { formatNumber, t } from '../i18n';
import { N_ } from '../i18n/mark';
import { buildingsOf, type Building, type Scale } from '../model/buildings';
import { runOf, type RoadLine } from '../model/buildingRules';
import { makeName } from './generation/placeNames';
import { history } from '../model/history';
import { mapSpan } from '../model/names';
import { stripIndex } from '../model/fieldRoads';
import { partsOf, ranked, RoadIndex, type RoadRank } from '../model/roadLinks';
import { routeRoad, wornWay, type RouteLand } from '../model/roadRoute';
import { roadClass } from '../model/roads';
import { isOpenWater } from '../terrain/lakes';
import { riverDistance } from '../terrain/riverField';
import type { PathFeature, RoadClass, RoadSurface } from '../model/types';
import { lineOf, planFields, type PlannedStreet, type TownForm, type VillageEnv, type VillageForm, type VillagePlan } from '../model/village';
import { useDoc } from '../store/docStore';
import { useEditor } from '../store/editorStore';
import type { AreaLand } from '../terrain/areaLand';
import type { TileChange } from '../terrain/TerrainModel';
import type { RasterArray } from '../terrain/TileGrid';
import { areaLands } from './areaLands';
import { chiefOf, settlementsOf, withHistory, withName } from '../model/settlements';
import { planOf, type Plot } from '../model/plots';
import { biomeIdAt, chooseSite, chooseSites, CITY_NEED, METROPOLIS_NEED, surroundings, TOWN_NEED, VILLAGE_NEED, withBuildings, type SiteNeed, type Survey } from '../model/site';
import { isEncampment, isStead, openGroundOf, type SettlementKind } from '../model/steads';
import { planSettlement } from '../model/planSettlement';
import { styleOf, type Culture, type Style } from '../model/styles';
import { acrossM, DRAWN_ACROSS_M, DRAWN_AREA_M2, drawnAny, drawnAreaM2, drawnGround, isMarkKind, MARK_JOIN_M, outlineOf, roundOf, type DrawnSize, type Territory } from '../model/territory';
import { allBuildings, floodTest, groundAt, roadLines, scaleAt, wetAt, withAll, withAllPlots } from './buildings';
import { fieldStrips, partFields } from './fieldRoads';
import { editor } from './Editor';
import { flyTo, flyToSettlement } from './areas';
import { surveyPlace } from './site';
import { STEADS } from './steadKinds';
import { atWork, shown, working } from './working';

/*
 * A village generated in a place: the plan (model/village.ts) made into the map's own things.
 * Its streets are roads, its houses buildings, its plots and fields the place's plots, with
 * fertile land painted under the fields and grass about the houses, all as if made by hand, and one step of the history; each can then be changed by hand.
 */

/** The channels of farmland and of grassland among the biomes' shares. */
const FARM = BIOMES.findIndex((b) => b.id === 'farm');
const GRASS = BIOMES.findIndex((b) => b.id === 'grass');
/** The ground about the houses of a people: a temperate one's is grass, a desert people's bare and dry, a herding people's trodden steppe (see model/styles.ts). */
const YARD_OF: Partial<Record<Culture, number>> = { desert: BIOMES.findIndex((b) => b.id === 'desert'), nomad: BIOMES.findIndex((b) => b.id === 'steppe') };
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

export interface Links {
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
 * A road led between settlements, by its rank (see model/roadLinks.ts): a track between
 * villages, worn by carts and a cart broad; an earth road to a town, on which two carts pass; a
 * highway between towns, broader and gravelled.
 */
const LINK_ROADS: Record<RoadRank, { roadClass: RoadClass; widthM: number; surface: RoadSurface }> = {
  1: { roadClass: 'trail', widthM: 3, surface: 'dirt' },
  2: { roadClass: 'road', widthM: 5, surface: 'dirt' },
  3: { roadClass: 'highway', widthM: 7, surface: 'gravel' },
};
/** A road's rank, by its class. */
const rankOf = (p: PathFeature): RoadRank => (roadClass(p) === 'highway' ? 3 : roadClass(p) === 'road' ? 2 : 1);
/** A settlement's fields give way to the fields that lie within this of its middle, metres: farther than any settlement's fields reach. */
const FIELDS_NEAR_M = 2500;
/** A way is found on a lattice of so many steps from end to end, a step no shorter and no longer than this, metres. */
const LINK_STEPS = 160;
const LINK_STEP_LEAST_M = 25;
const LINK_STEP_MOST_M = 250;

/** The roads led from a settlement to its neighbours: the new roads, each with its rank; the stretches of roads already there raised to a greater rank (by the road, from one of its points to another); and how many neighbours it is joined to. */
interface Linked {
  roads: { street: PlannedStreet; rank: RoadRank }[];
  raised: Map<string, { from: number; to: number; rank: number }[]>;
  joined: number;
}

/**
 * The roads from a settlement just planned to its neighbours (see Links): each led over the land
 * from the end of one of its main streets, or from a road just led from it that passes nearer,
 * (or from its gates, where it has them) to the neighbour's nearest road (see routeRoad: round hills and houses, off open water, over a
 * river only where it must, and along the roads that are there, old or just led, for as far as
 * their ways agree; then drawn as a road is worn, see wornWay). Only where the way leaves the roads that are there is a new road made, and
 * it forks from them and joins them at their own points; a neighbour reached by old roads all
 * the way is joined without one. Roads have a rank (see LINK_ROADS): town to town a highway, a
 * village to a town a road, village to village a track; the greater are led first, and where a
 * greater takes the way of a lesser led before, that stretch of the lesser is raised. A
 * neighbour is a hamlet or larger: no road is led to a hut alone. `town`: the settlement is one.
 */
function linkRoads(plan: VillagePlan, centre: [number, number], s: Scale, roads: RoadLine[], links: Links, town: boolean, seed: string): Linked {
  const world = editor.model!;
  const paths = useDoc.getState().doc.paths;
  const near = settlementsOf(useDoc.getState().doc.areas, scaleAt)
    .filter((v) => v.count >= 3)
    .map((v) => ({ x: v.x, y: v.y, town: v.size === 'town' || v.size === 'city', far: Math.hypot((v.x - centre[0]) * s.mx, (v.y - centre[1]) * s.my) / 1000 }))
    .filter((v) => v.far <= links.farKm)
    .sort((a, b) => a.far - b.far);
  const market = near.find((v) => v.town && v.far <= links.townKm);
  const take = near
    .filter((v, i) => i < links.most || (v.far <= links.gatherKm && i < links.gatherMost) || v === market)
    .map((v) => ({ ...v, rank: (town && v.town ? 3 : town || v.town ? 2 : 1) as RoadRank }))
    // (the greater roads first: a lesser then takes their way, and not they a lesser's)
    .sort((a, b) => b.rank - a.rank || a.far - b.far);
  const out: Linked = { roads: [], raised: new Map(), joined: 0 };
  if (!take.length) return out;
  const m = (a: [number, number], b: [number, number]) => Math.hypot((a[0] - b[0]) * s.mx, (a[1] - b[1]) * s.my);
  // ---- the roads that are there, and the houses a road goes round
  const known = new RoadIndex(60 / s.mx, s);
  for (const r of roads) {
    const p = paths[r.id];
    known.add({ id: r.id, rank: p ? rankOf(p) : 2, link: !!p?.link }, r.pts, 10);
  }
  const SQUARE = 64 / s.mx;
  const built = new Map<number, Building[]>();
  for (const b of [...allBuildings(), ...plan.buildings]) {
    const k = Math.floor(b.x / SQUARE) * 1048576 + Math.floor(b.y / SQUARE);
    const list = built.get(k);
    if (list) list.push(b);
    else built.set(k, [b]);
  }
  const builtAt = (x: number, y: number): boolean => {
    for (let j = -1; j <= 1; j++)
      for (let i = -1; i <= 1; i++)
        for (const b of built.get((Math.floor(x / SQUARE) + i) * 1048576 + Math.floor(y / SQUARE) + j) ?? []) if (Math.hypot((b.x - x) * s.mx, (b.y - y) * s.my) < Math.max(b.w, b.d) / 2 + 6) return true;
    return false;
  };
  // (a river is bridged where it is narrow: one broader than a bridge spans is water a road goes round, as it goes round a lake)
  const waterAt = (x: number, y: number) => {
    if (isOpenWater(world, x, y)) return 'open' as const;
    const bank = editor.rivers ? riverDistance(editor.rivers.grid, world.geo.wrapX(x), y) * world.geo.kmPerCellY * 1000 : 1;
    return bank < -BRIDGE_HALF_M ? ('open' as const) : bank < 0 ? ('river' as const) : ('dry' as const);
  };
  // (the fields that are there, other settlements': a road goes round them where the way round is not much longer)
  const fields = stripIndex(fieldStrips(), s);
  const fieldAt = (x: number, y: number) => fields.at(x, y);
  const mains = plan.streets.filter((st) => st.main);
  // (from its gates, where it has them: a road does not begin within a wall)
  const ends: [number, number][] = plan.gates?.length ? plan.gates : mains.length ? mains.flatMap((st) => [st.points[0], st.points[st.points.length - 1]]) : [centre];
  const led: RoadLine[] = [];
  const rnd = runOf(seed + '-roads');
  for (const n of take) {
    const there: [number, number] = [n.x, n.y];
    // (from the street's end that looks that way, or from a road just led that passes nearer; to the neighbour's road nearest us, within its village)
    let from = ends.reduce((a, b) => (m(b, there) < m(a, there) ? b : a));
    for (const l of led) for (const p of l.pts) if (m(p, there) < m(from, there)) from = p;
    let to = there;
    for (const r of roads) for (const p of r.pts) if (m(p, there) < 500 && m(p, from) < m(to, from)) to = p;
    const stepM = Math.min(LINK_STEP_MOST_M, Math.max(LINK_STEP_LEAST_M, m(from, to) / LINK_STEPS));
    const reachM = 0.7 * stepM;
    const land: RouteLand = { heightAt: (x, y) => world.heightAt(x, y), waterAt, roadAt: (x, y) => known.near(x, y, reachM) !== null, builtAt, fieldAt, mx: s.mx, my: s.my };
    const way = routeRoad(land, from, to, stepM / s.mx);
    if (!way) continue;
    out.joined++;
    const parts = partsOf(way, known, reachM, 1.7 * stepM);
    for (const piece of parts.fresh) {
      const street: PlannedStreet = { id: uid('v-'), points: wornWay(land, piece, stepM / s.mx, rnd), widthM: LINK_ROADS[n.rank].widthM, main: n.rank > 1 };
      out.roads.push({ street, rank: n.rank });
      const line = lineOf(street, s);
      led.push(line);
      known.add({ id: street.id, rank: n.rank, link: false }, line.pts, 10);
    }
    // (a lesser road led before, whose way this one takes: that stretch of it is raised)
    for (const a of parts.along) {
      const p = paths[a.road.id];
      if (!p || !a.road.link || a.road.rank >= n.rank) continue;
      const at = (q: [number, number]) => p.points.reduce((best, pt, i) => (m([pt[0], pt[1]], q) < m([p.points[best][0], p.points[best][1]], q) ? i : best), 0);
      const from = at(a.from);
      const to = at(a.to);
      if (from !== to) out.raised.set(p.id, [...(out.raised.get(p.id) ?? []), { from, to, rank: n.rank }]);
    }
  }
  return out;
}

/** A road led between settlements as a road of the map (see roadOf), of its rank's class, breadth and surface. */
function linkRoadOf(st: PlannedStreet, rank: RoadRank): PathFeature {
  return { ...roadOf(st), ...LINK_ROADS[rank], link: true };
}

/**
 * The map's roads with stretches of some raised to a greater rank (see linkRoads): a road raised
 * for a part of its length is cut there into roads of their own, the first under its own id;
 * each keeps what the whole had but, where raised, the rank's class, breadth and surface.
 */
function raiseRoads(paths: Record<string, PathFeature>, raised: Linked['raised']): Record<string, PathFeature> {
  if (!raised.size) return paths;
  const out = { ...paths };
  for (const [id, parts] of raised) {
    const p = out[id];
    if (!p) continue;
    const base = rankOf(p);
    ranked(p.points.length, base, parts).forEach((run, k) => {
      const piece: PathFeature = { ...p, id: k ? uid('v-') : id, points: p.points.slice(run.from, run.to + 1), ...(run.rank > base ? LINK_ROADS[run.rank as RoadRank] : {}) };
      out[piece.id] = piece;
    });
  }
  return out;
}

/**
 * The ground of a village, painted in its place: fertile land under the strips of its fields
 * that are ploughed, and grass by its streets, about its houses and their plots, under its
 * meadows and its paddocks, for a village stands on open ground, whatever grew there; grass of
 * its common pasture between it and its farthest strip each way (not where its fields were
 * drawn, `pasture` false); what lies beyond is left as it grew. All are laid softly, their shares fading out over
 * a dozen metres, so their bounds lie as a painted biome's do and not along a ruled line.
 * Returns the change of the place's biomes (already made), or null if nothing was painted.
 */
function paintFields(land: AreaLand, plan: Ground, reach: (x: number, y: number) => boolean, streets: RoadLine[], core: Building[], strips: Plot[], yard = GRASS, pasture = true): TileChange | null {
  const ground = groundOf(land, plan, reach, streets, core, strips, 0, pasture);
  // ---- laid on the place's biomes: so much of fertile land and of grass as the lattice says, the rest as it was
  const g = land.model.biome;
  const C = g.channels;
  const TS = g.TS;
  const before = new Map<number, RasterArray | null>();
  const after = new Map<number, RasterArray | null>();
  for (const [tx, ty] of ground.tiles) {
    const was = g.tileAt(tx, ty) ?? null;
    let now: RasterArray | null = null;
    for (let j = 0; j < TS; j++)
      for (let i = 0; i < TS; i++) {
        const [ofSoil, ofYard, ofCommon] = ground.at(...land.toWorld((tx * TS + i + 0.5) * g.scale, (ty * TS + j + 0.5) * g.scale));
        if (ofYard + ofSoil + ofCommon < GROUND_LEAST) continue;
        const o = (j * TS + i) * C;
        const rest = 1 - ofYard - ofSoil - ofCommon;
        let changed = false;
        for (let c = 0; c < C; c++) {
          const old = was ? was[o + c] : 0;
          const to = Math.round(old * rest + 255 * ((c === FARM ? ofSoil : 0) + (c === yard ? ofYard : 0) + (c === GRASS ? ofCommon : 0)));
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

/** Where a settlement's ground lies: its middle and how far it reaches, metres. */
type Ground = { fields: Pick<VillagePlan['fields'], 'x' | 'y' | 'rM'> };
/** Ground with less than this share of a settlement's fertile land and grass is left as it is. */
const GROUND_LEAST = 0.02;
/** How many ways out of a settlement's middle its common pasture is reckoned by: each reaches as far as the farthest strip that way. */
const COMMON_WAYS = 72;
/** The common pasture lies no farther than this from the settlement's fields and houses, metres. */
const COMMON_NEAR_M = 250;

/**
 * The ground of a settlement worked out (see paintFields): how much of a point is its fertile
 * land and how much its open grass (`at`: the two shares, 0 … 1), and the tiles of the place's
 * biomes it may lie in. `more`: all of it taken so many metres broader.
 */
function groundOf(land: AreaLand, plan: Ground, reach: (x: number, y: number) => boolean, streets: RoadLine[], core: Building[], strips: Plot[], more = 0, pasture = true): { at(x: number, y: number): [number, number, number]; tiles: [number, number][] } {
  const s = scaleAt(plan.fields.y);
  const { x: cx, y: cy, rM } = plan.fields;
  // ---- on a lattice of points about the middle: where fertile land lies, and where the village's own open ground
  const n = Math.ceil((2 * rM) / FIELD_STEP_M) + 3 + 2 * Math.ceil(400 / FIELD_STEP_M);
  const half = ((n - 1) * FIELD_STEP_M) / 2;
  let soil: Float32Array = new Float32Array(n * n);
  let yard: Float32Array = new Float32Array(n * n);
  let common: Float32Array = new Float32Array(n * n);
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
  for (const p of strips) lay(p.crop === 5 ? yard : soil, p, (p.crop === 5 ? 5 : 9) + more);
  // (the village's open ground: by its streets, about its houses and their plots, its paddocks)
  for (const b of core) lay(yard, b, YARD_BY_HOUSE_M + more);
  for (const r of streets)
    for (let k = 0; k < r.pts.length; k += 2) lay(yard, { x: r.pts[k][0], y: r.pts[k][1], w: 0, d: 0, rot: 0 }, r.halfM + YARD_BY_ROAD_M + more);
  // (the common pasture: what is not ploughed between the village and its farthest strip, each way from its middle; the
  // ground was cleared outward from the village, and its balks, headlands and fallow are grazed, not grown over with wood)
  const far = new Float32Array(COMMON_WAYS);
  const wayOf = (u: number, v: number) => (((Math.atan2(v, u) / (2 * Math.PI)) * COMMON_WAYS) % COMMON_WAYS + COMMON_WAYS) % COMMON_WAYS;
  for (const p of strips) {
    const u = (p.x - cx) * s.mx;
    const v = (p.y - cy) * s.my;
    const c = Math.cos(p.rot) * (p.w / 2);
    const sn = Math.sin(p.rot) * (p.w / 2);
    for (const [pu, pv] of [[u - c, v - sn], [u, v], [u + c, v + sn]]) {
      const w = Math.floor(wayOf(pu, pv));
      far[w] = Math.max(far[w], Math.hypot(pu, pv) + more);
    }
  }
  // (a way between two with strips, and none of its own, is cleared as far as the nearer of them)
  const reachOf = Float32Array.from(far, (r, w) => Math.max(r, Math.min(far[(w + 1) % COMMON_WAYS], far[(w + COMMON_WAYS - 1) % COMMON_WAYS])));
  // (and only so far from its fields and its houses: not across to fields drawn far off)
  const near = new Float32Array(n * n).fill(Infinity);
  for (let k = 0; k < n * n; k++) if (soil[k] || yard[k]) near[k] = 0;
  const D = FIELD_STEP_M * Math.SQRT2;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      if (i) near[k] = Math.min(near[k], near[k - 1] + FIELD_STEP_M);
      if (j) near[k] = Math.min(near[k], near[k - n] + FIELD_STEP_M, i ? near[k - n - 1] + D : Infinity, i < n - 1 ? near[k - n + 1] + D : Infinity);
    }
  for (let j = n - 1; j >= 0; j--)
    for (let i = n - 1; i >= 0; i--) {
      const k = j * n + i;
      if (i < n - 1) near[k] = Math.min(near[k], near[k + 1] + FIELD_STEP_M);
      if (j < n - 1) near[k] = Math.min(near[k], near[k + n] + FIELD_STEP_M, i < n - 1 ? near[k + n + 1] + D : Infinity, i ? near[k + n - 1] + D : Infinity);
    }
  if (pasture && strips.length)
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const u = i * FIELD_STEP_M - half;
        const v = j * FIELD_STEP_M - half;
        const fw = wayOf(u, v) - 0.5;
        const w0 = (Math.floor(fw) + COMMON_WAYS) % COMMON_WAYS;
        const f = fw - Math.floor(fw);
        if (near[j * n + i] <= COMMON_NEAR_M + more && Math.hypot(u, v) <= reachOf[w0] * (1 - f) + reachOf[(w0 + 1) % COMMON_WAYS] * f) common[j * n + i] = 1;
      }
  // (neither beyond the place nor over water. All of a strip's ground is painted, a bump in it
  // too: a strip was planned off ground too steep to plough, and what grew there is gone)
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      if (!soil[k] && !yard[k] && !common[k]) continue;
      if (!land.holds(wx(i), wy(j)) || !reach(wx(i), wy(j))) soil[k] = yard[k] = common[k] = 0;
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
  common = soften(soften(common));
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
  const g = land.model.biome;
  const [ax0, ay0] = land.toArea(wx(0), wy(0));
  const [ax1, ay1] = land.toArea(wx(n - 1), wy(n - 1));
  const tiles: [number, number][] = [];
  for (let ty = Math.max(0, Math.floor(ay0 / g.scale / g.TS)); ty <= Math.min(g.NY - 1, Math.floor(ay1 / g.scale / g.TS)); ty++)
    for (let tx = Math.max(0, Math.floor(ax0 / g.scale / g.TS)); tx <= Math.min(g.NX - 1, Math.floor(ax1 / g.scale / g.TS)); tx++) tiles.push([tx, ty]);
  return {
    at: (x, y) => {
      const ofYard = smoothstep(0.25, 0.75, at(yard, x, y));
      const ofSoil = smoothstep(0.25, 0.75, at(soil, x, y)) * (1 - ofYard);
      return [ofSoil, ofYard, smoothstep(0.25, 0.75, at(common, x, y)) * (1 - ofYard - ofSoil)];
    },
    tiles,
  };
}

/** The ground of a settlement taken away is let go so much broader than it was painted, metres: its painted edge faded out over some metres, and none of it is to be left as a rim. */
const CLEAR_MORE_M = 12;

/**
 * The ground of a settlement taken away (see editor/settlements.ts), given back: where fertile
 * land and grass were painted for it (see paintFields: under its fields, about its houses and
 * plots, by its streets) the place's own biomes are let go, and the land is the world's again,
 * as it grew; no ghost of its fields is left. What was painted there by hand goes with it. One
 * step of the history, to be joined to the taking away. `at`: the settlement's middle.
 */
export async function clearGround(areaId: string, at: { x: number; y: number }, buildings: Building[], plots: Plot[], streets: RoadLine[], label: string): Promise<void> {
  const land = await areaLands.open(areaId);
  if (!land) return;
  const s = scaleAt(at.y);
  let rM = 100;
  for (const q of [...buildings, ...plots]) rM = Math.max(rM, Math.hypot((q.x - at.x) * s.mx, (q.y - at.y) * s.my) + Math.max(q.w, q.d) / 2);
  const ground = groundOf(land, { fields: { x: at.x, y: at.y, rM } }, () => true, streets, [...buildings, ...plots.filter((q) => q.use !== 'strip' && q.use !== 'jetty').map(planOf)], plots.filter((q) => q.use === 'strip'), CLEAR_MORE_M);
  const g = land.model.biome;
  const TS = g.TS;
  // (a cell of the place's own biomes: its shares and a mark that it is the place's own; see AreaLand.adoptBiomes)
  const each = g.channels + 1;
  const before = new Map<number, Uint8Array | null>();
  const after = new Map<number, Uint8Array | null>();
  for (const [tx, ty] of ground.tiles) {
    const was = land.ownBiomeTile(g.key(tx, ty));
    if (!was) continue;
    let now: Uint8Array | null = null;
    for (let j = 0; j < TS; j++)
      for (let i = 0; i < TS; i++) {
        const o = (j * TS + i) * each;
        if (!was[o + each - 1]) continue;
        const [ofSoil, ofYard, ofCommon] = ground.at(...land.toWorld((tx * TS + i + 0.5) * g.scale, (ty * TS + j + 0.5) * g.scale));
        if (ofYard + ofSoil + ofCommon < GROUND_LEAST) continue;
        now ??= was.slice();
        now.fill(0, o, o + each);
      }
    if (!now) continue;
    // (a tile with no cell of the place's own left holds none)
    let any = false;
    for (let o = each - 1; o < now.length && !any; o += each) any = now[o] !== 0;
    before.set(g.key(tx, ty), was);
    after.set(g.key(tx, ty), any ? now : null);
  }
  if (!after.size) return;
  land.setOwnBiomes(after);
  areaLands.edited(land, [], null, label, { before, after });
}

/**
 * What a settlement's site needs (see model/site.ts), by what it is and whose: a mountain people
 * builds on the height and the hillside, above the level ground it keeps for its fields, so to
 * its village or town a height is worth something; `culture`: of this people and not the one
 * set in the place bar.
 */
function needFor(what: SettlementKind, size: Prepared['size'], culture?: Culture): SiteNeed {
  if (isEncampment(what)) return what === 'orda' ? TOWN_NEED : VILLAGE_NEED;
  const need = isStead(what) ? STEADS[what].need : what === 'town' ? needOf(size) : VILLAGE_NEED;
  const whose = culture ?? useEditor.getState().settleCulture;
  return whose === 'highland' && !isStead(what) ? { ...need, high: 0.7 } : need;
}

/** What generating a settlement took last, ms by its step: survey, plan, roads, fields, commit, ground. For whoever asks where the time goes. */
export const lastTimes: Record<string, number> = {};

/** What is said while a settlement of a kind is planned, and where a place has no site for one. */
function planning(what: SettlementKind) {
  if (isStead(what)) return t(STEADS[what].planning);
  if (isEncampment(what)) return t('Planning the camp…');
  return what === 'town' ? t('Planning the town…') : t('Planning the village…');
}
const noSite = (what: SettlementKind): string =>
  isEncampment(what)
    ? t('No room for the camp. Choose a wider stretch of level, dry ground.')
    : isStead(what)
    ? t(STEADS[what].none)
    : what === 'town'
      ? t('No room for a town in this place: it needs level dry ground some 600 m across with land about it, apart from the settlements that are there. A place of 3 km and more suits a town.')
      : t('No room for a village in this place: it needs level dry ground some hundreds of metres across, apart from the settlements that are there.');

/** A settlement planned and not yet built: where, of what kind, and its plan (see prepareSettlement, buildSettlement). */
export interface Prepared {
  areaId: string;
  what: SettlementKind;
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
 * plans), or what stands alone (a farm, a fort, a castle, a monastery, two armies' camps: see
 * model/steads.ts), nothing of it built yet. Where it stands is chosen from the lie of the place (see
 * model/site.ts): level dry ground with water at hand, apart from the settlements that are
 * there; `at`: or about this point, for whoever knows better; `form`: of this form (see
 * model/villageStreets.ts) and not the one its ground asks for; `shuffle`: another plan for the
 * same site, by another run of chances; `known`: the place as surveyed already; `size`: a town
 * of this size and not the one set in the place bar; `style`: of this people and faith and
 * not those set in the place bar; `drawn`: on ground drawn by hand (see model/territory.ts):
 * it is built within the outlines drawn for that, its middle in the largest of them wherever
 * `at` is, and its fields fill the outlines drawn for them. Null: there was
 * no room (and it is said why, unless `quiet`).
 */
async function prepareSettlement(areaId: string, what: SettlementKind, at?: [number, number], form?: VillageForm | TownForm, how: { apartM?: number; quiet?: boolean; shuffle?: number; known?: { sv: Survey; land: AreaLand }; size?: Prepared['size']; style?: Style; drawn?: Territory; history?: TownHistory } = {}): Promise<Prepared | null> {
  const town = what === 'town';
  const stead = isStead(what) ? STEADS[what] : null;
  const size = how.size ?? useEditor.getState().townSize;
  const label = stead ? t(stead.button) : what === 'aul' ? t('Aul') : what === 'orda' ? t('Khan’s court') : town ? t('Generate a town') : t('Generate a village');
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
  // (a house or a street keeps a little off the place's edge, where its land fades into the world's)
  const off = 12 / scaleAt(area.y + area.h / 2).mx;
  const within = (x: number, y: number) => x >= area.x + off && y >= area.y + off && x <= area.x + area.w - off && y <= area.y + area.h - off;
  // (its ground as drawn, if it was: the parts of its built ground are worked out on dry land)
  const ground = how.drawn && drawnAny(how.drawn) ? drawnGround(how.drawn, scaleAt(area.y + area.h / 2), within, (x, y) => !wetAt(x, y)) : null;
  if (ground && how.drawn!.built.length && !ground.parts.length) {
    if (!how.quiet) st.notify(t('The ground drawn for building holds no dry land within the place: draw it on land.'), 'error');
    return null;
  }
  // (a town's middle or harbour marked far off the built ground drawn: it is not joined to it)
  if (town && ground?.away) {
    const m = formatLength(MARK_JOIN_M / 1000, st.units);
    if (!how.quiet) st.notify(ground.away === 'centre' ? t('The town’s middle is marked too far from the built ground drawn: mark it on it, or no farther than {m} from it.', { m }) : t('The harbour is marked too far from the built ground drawn: mark it by the water no farther than {m} from it, or draw the built ground down to the water.', { m }), 'error');
    return null;
  }
  // (a town's middle marked by hand stands where it was marked)
  const heart = (town && how.drawn?.centre) || ground?.parts[0]?.heart;
  const site = heart ? { x: heart[0], y: heart[1] } : at ? { x: at[0], y: at[1] } : chooseSite(sv, { ...needFor(what, size, how.style?.culture), ...(how.apartM ? { apartM: how.apartM } : {}) }, `${areaId}-${count}`);
  if (!site) {
    if (!how.quiet) st.notify(noSite(what), 'error');
    return null;
  }
  const centre: [number, number] = [site.x, site.y];
  const s = scaleAt(centre[1]);
  const inPlace = ground?.inPlace ?? within;
  const roads = roadLines();
  const about = surroundings(sv, site.x, site.y);
  const layout = town ? st.townForm : what === 'village' ? st.villageForm : 'auto';
  const culture = isEncampment(what) ? 'nomad' : st.settleCulture;
  const env: VillageEnv = {
    centre,
    scale: s,
    seed: `${areaId}-${count}-${Math.round(centre[0] * 64)}-${Math.round(centre[1] * 64)}${shuffle ? `-${shuffle}` : ''}`,
    groundAt,
    wetAt,
    floodAt: floodTest(),
    inPlace,
    roads,
    buildings: allBuildings(),
    // (the fields within a couple of kilometres: a new field is not laid on a neighbour's)
    fields: fieldStrips().filter((p) => Math.abs(p.x - centre[0]) * s.mx < FIELDS_NEAR_M && Math.abs(p.y - centre[1]) * s.my < FIELDS_NEAR_M),
    newId: () => uid('v-'),
    about,
    biomeAt: (x, y) => biomeIdAt(sv, x, y),
    form: form ?? (how.style || layout === 'auto' ? undefined : layout),
    ...(town && !how.style && st.townWalls !== 'auto' ? { walls: st.townWalls === 'yes' } : {}),
    size: town || isEncampment(what) ? size : undefined,
    camp: st.campOptions,
    outskirts: !how.style && st.settleCulture === 'nomad' && st.steppeOutskirts,
    ...(town && how.history ? { history: how.history } : {}),
    ...(town && !st.townFarms ? { country: false } : {}),
    style: how.style ?? styleOf(about, culture === 'auto' ? undefined : culture, st.settleFaith === 'auto' ? undefined : st.settleFaith),
    drawn: ground ?? undefined,
  };
  const plan = planSettlement(what, env);
  lastTimes.plan = Math.round(performance.now() - t0);
  if (!plan) {
    if (!how.quiet && ground?.parts.length) st.notify(t('No room for it in the ground drawn: draw the built ground larger, on dry land that is not too steep.'), 'error');
    else if (!how.quiet) st.notify(stead ? t(stead.none) : town ? t('No room for a town here: it needs dry ground that is not too steep, some hundreds of metres of it, inside the place.') : t('No room for a village here: it needs dry ground that is not too steep, some hundreds of metres of it, inside the place.'), 'error');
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
  const stead = isStead(p.what) ? STEADS[p.what] : null;
  const began = performance.now();
  const depth = history.depth;
  const named = Object.keys(buildingsOf(useDoc.getState().doc.areas[areaId])).length > 0;
  let t0 = performance.now();
  const lap = (name: string) => {
    lastTimes[name] = Math.round(performance.now() - t0);
    t0 = performance.now();
  };
  // ---- the streets and the houses: the document's
  const linked = linkRoads(plan, centre, s, roads, stead ? stead.links : town ? (size === 'town' ? TOWN_LINKS : CITY_LINKS) : VILLAGE_LINKS, town, env.seed);
  const links = linked.roads.map((r) => r.street);
  // (all that is made at this stroke bears one mark: the whole can be taken away or made anew: see editor/settlements.ts)
  const set = uid('set-');
  for (const b of plan.buildings) b.set = set;
  for (const q of plan.plots) q.set = set;
  const streets = Object.fromEntries([...plan.streets.map((p) => [p.id, { ...roadOf(p, town), settlement: set }] as const), ...linked.roads.map((r) => [r.street.id, { ...linkRoadOf(r.street, r.rank), settlement: set }] as const)]);
  lap('roads');
  // (a part of a larger piece of work says nothing of its own steps: the whole tells how far it is)
  if (!how.quiet) await shown(t('Laying out the fields…'));
  t0 = performance.now();
  // (the common fields, once every road is known: a field gives way to a road)
  const own = plan.streets.map((p) => lineOf(p, s));
  const led = links.map((p) => lineOf(p, s));
  const fields = planFields(env, plan, [...roads, ...own, ...led]);
  lap('fields');
  if (!how.quiet) await shown(t('Building…'));
  t0 = performance.now();
  useDoc.getState().commit(label, (doc) => {
    // (the fields that were there give way to the new roads: a neighbour's strips are parted where a road is led over them)
    let areas = withAllPlots(withAll(partFields(doc.areas, [...own, ...led]), plan.buildings), [...plan.plots, ...fields.strips.map((q) => ({ ...q, set }))]);
    // (the first settlement of a place bears the place's name; one made beside it, a town's village, is given a name of its own)
    // (an army's camp bears no name of its own: it is there for a week)
    const chief = named && p.what !== 'camp' ? chiefOf(plan.buildings.filter((b) => b.kind !== 'castle')) : undefined;
    if (chief) areas = { ...areas, [areaId]: withName(areas[areaId], chief.id, makeName('town', runOf(env.seed + '-name'))) };
    // (a town keeps the history it was planned by: its place's card tells it)
    const head = plan.history && chiefOf(plan.buildings.filter((b) => b.kind !== 'castle'));
    if (plan.history && head) areas = { ...areas, [areaId]: withHistory(areas[areaId], head.id, plan.history) };
    return { paths: { ...raiseRoads(doc.paths, linked.raised), ...streets }, areas: { ...areas, [areaId]: { ...areas[areaId], kind: areas[areaId].kind === 'relief' || (town && areas[areaId].kind === 'village') ? (stead ? stead.place : town ? 'city' : 'village') : areas[areaId].kind } } };
  });
  lap('commit');
  // ---- the village's ground: the place's own land
  // (and the ground it keeps open beside: the field between two camps)
  const change = paintFields(land, plan, fields.reach, own, [...plan.buildings, ...[...plan.plots.filter((p) => p.use !== 'jetty'), ...openGroundOf(plan.buildings, s)].map(planOf)], fields.strips, (p.env.style && YARD_OF[p.env.style.culture]) ?? GRASS, !p.env.drawn?.fields.length);
  if (change) areaLands.strokeEnded(land, change, label);
  lap('ground');
  // (the two are one act: undone and done again together)
  if (history.depth === depth + 2) history.joinTop(2, label);
  const st = useEditor.getState();
  const told = { n: plan.buildings.length, m: linked.joined };
  if (!how.quiet) st.notify(
    isEncampment(p.what)
      ? t('Camp created with {n} buildings. You can move each one by hand.', told)
      : stead
      ? t(stead.made, told)
      : town
      ? linked.joined
        ? t('A town of {n} buildings was made, {m} roads led to it from its neighbours: all of it can be changed by hand', told)
        : t('A town of {n} buildings was made: its streets, houses and fields can be changed by hand', told)
      : linked.joined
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
export async function generateSettlement(areaId: string, what: SettlementKind, at?: [number, number], form?: VillageForm | TownForm, how: { apartM?: number; quiet?: boolean; fly?: boolean; known?: { sv: Survey; land: AreaLand }; size?: Prepared['size']; style?: Style; history?: TownHistory } = {}): Promise<number> {
  const run = async () => {
    if (!how.quiet) await shown(planning(what));
    const p = await prepareSettlement(areaId, what, at, form, how);
    return p ? buildSettlement(p, { quiet: how.quiet, fly: how.fly ?? !at }) : 0;
  };
  // (a part of a larger piece of work, a town's villages, is not held up by the whole)
  return how.quiet ? run() : working(0, run);
}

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
    track('settlement_generated', builtAs(town, 'country'));
    st.notify(t('A town and {m} villages about it were made, joined by roads: all of it can be changed by hand', { m: villages }));
    flyTo({ x: area.x, y: area.y, w: area.w, h: area.h }, 0.9);
    return villages;
  });
}

/** What is counted of a settlement built (see analytics.ts): what it is, a town's size and whether it has its farms, whose it is, and whether its people was the user's choice or the land's. */
function builtAs(p: Prepared, what: SettlementKind | 'country'): EventProps<'settlement_generated'> {
  const style = p.env.style;
  return { what, ...(p.town ? { size: p.size, farms: p.env.country === false ? 'no' : 'yes' } : {}), ...(style ? { people: style.culture, faith: style.faith } : {}), by: !isEncampment(what) && useEditor.getState().settleCulture === 'auto' ? 'land' : 'user' };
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
export async function offerSites(areaId: string, what: SettlementKind, drawn?: Territory): Promise<void> {
  const st = useEditor.getState();
  if (atWork()) return;
  const area = useDoc.getState().doc.areas[areaId];
  const read = await surveyPlace(areaId);
  if (!area || !read) return;
  const { sv } = read;
  const count = Object.values(useDoc.getState().doc.areas).reduce((sum, a) => sum + (a.kind === 'village' ? 1 : 0), 0);
  const sites = chooseSites(sv, needFor(what, st.townSize), `${areaId}-${count}`, SITES_OFFERED).map((site) => {
    const about = surroundings(sv, site.x, site.y);
    const [i, j] = sv.at(site.x, site.y).map(Math.round);
    const why: string[] = [];
    if (site.parts.high > 0.6) why.push(N_('on a height'));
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
    st.notify(noSite(what), 'error');
    return;
  }
  // (come back from a plan of drawn ground: the drawing is there to be gone on with)
  st.set({ sitePick: { area: areaId, what, sites, ...(drawn ? { draw: { ...drawn, kind: 'built' as const } } : {}) } });
  track('settlement_plan', { action: 'offered' });
  flyTo({ x: area.x, y: area.y, w: area.w, h: area.h }, 0.85);
}

/** The settlement whose plan is shown and not yet built (see previewSettlement): what the store's `planPreview` tells of. */
let previewed: Prepared | null = null;
export const previewedPlan = (): Prepared | null => previewed;

/**
 * A settlement planned at a point of a place and its plan shown on the map, nothing built: the
 * user looks at it, asks for another plan of the same site (`shuffle`: which), tries another
 * place, or has it built (see buildPreviewed). The view is brought to the plan. `drawn`: on
 * ground drawn by hand (see prepareSettlement); a plan that finds no room there leaves the
 * drawing as it was, to be drawn larger.
 */
export async function previewSettlement(areaId: string, what: SettlementKind, at: [number, number], shuffle = 0, drawn?: Territory): Promise<void> {
  await working(undefined, async () => {
    await shown(planning(what));
    const p = await prepareSettlement(areaId, what, at, undefined, { shuffle, drawn });
    const st = useEditor.getState();
    previewed = p;
    if (!p && drawn) {
      st.set({ planPreview: null });
      return;
    }
    st.set({ sitePick: null, planPreview: p ? { area: areaId, what, at: p.centre, shuffle, buildings: p.plan.buildings.length, ...(drawn ? { drawn } : {}) } : null });
    if (!p) return;
    // (the view to the plan: all of it, with a little about it)
    const round = roundOf([...p.plan.buildings.map((b): [number, number] => [b.x, b.y]), ...(drawn?.fields.flat() ?? [])], p.s);
    const w = (2 * (Math.max(80, round.rM) + 60)) / p.s.mx;
    const h = (2 * (Math.max(80, round.rM) + 60)) / p.s.my;
    flyTo({ x: round.x - w / 2, y: round.y - h / 2, w, h }, 0.92);
  });
}

/** An outline is drawn of points no nearer one another than so many pixels of the screen, and holds ground no less than so many metres across. */
const OUTLINE_POINT_PX = 7;
const OUTLINE_LEAST_M = 30;
/** A town's wall drawn by hand goes round no less than so many metres across. */
const WALL_LEAST_M = 120;

/** The drawing of a settlement's ground begun (see model/territory.ts) in the place of choosing a site, or given up for choosing one. */
export function drawGround(on: boolean): void {
  const st = useEditor.getState();
  const pick = st.sitePick;
  if (!pick) return;
  const { draw: _, ...rest } = pick;
  st.set({ sitePick: on ? { ...pick, draw: pick.draw ?? { kind: 'built', built: [], fields: [] } } : rest });
}

/**
 * A stroke drawn while a settlement's ground is being drawn: closed, it is one more outline of
 * what is being drawn, built ground or fields, or the town's wall (one: drawn again, it is drawn
 * anew). A town's middle, citadel or harbour is marked by a click, and moved by another. Only what
 * of it lies in the place counts (a settlement is made in the place one is in); a stroke too
 * small to hold ground is passed over.
 */
export function addOutline(stroke: [number, number][]): void {
  const st = useEditor.getState();
  const pick = st.sitePick;
  const area = pick && useDoc.getState().doc.areas[pick.area];
  if (!pick?.draw || !area || !editor.renderer) return;
  const s = scaleAt(area.y + area.h / 2);
  const held = stroke.map(([x, y]): [number, number] => [Math.min(area.x + area.w, Math.max(area.x, x)), Math.min(area.y + area.h, Math.max(area.y, y))]);
  const { draw } = pick;
  if (isMarkKind(draw.kind)) {
    const at = held[held.length - 1];
    if (draw.kind !== 'harbour' && wetAt(at[0], at[1])) {
      st.notify(draw.kind === 'centre' ? t('The town’s middle is marked on dry land.') : t('The citadel is marked on dry land.'), 'error');
      return;
    }
    track('settlement_plan', { action: 'mark', mark: draw.kind });
    st.set({ sitePick: { ...pick, draw: { ...draw, [draw.kind]: at } } });
    return;
  }
  const outline = outlineOf(held, s, (OUTLINE_POINT_PX / editor.renderer.camera.zoom) * s.mx, draw.kind === 'wall' ? WALL_LEAST_M : OUTLINE_LEAST_M);
  if (!outline) {
    st.notify(draw.kind === 'wall' ? t('Draw round the town with the button held, where its wall is to go: a closed line some hundreds of metres across at the least, within the place.') : t('Draw round the ground with the button held: a closed outline some tens of metres across at the least, within the place.'), 'error');
    return;
  }
  if (draw.kind === 'wall') {
    track('settlement_plan', { action: 'mark', mark: 'wall' });
    st.set({ sitePick: { ...pick, draw: { ...draw, wall: outline } } });
    return;
  }
  if (draw.kind === 'built' && tooLarge(pick.what, [...draw.built, outline], s)) return;
  st.set({ sitePick: { ...pick, draw: { ...draw, [draw.kind]: [...draw[draw.kind], outline] } } });
}

/** How large a settlement of a kind may be drawn, by the size chosen for a town (see DRAWN_ACROSS_M). */
export function drawnSizeOf(what: SettlementKind): DrawnSize {
  return what === 'town' ? useEditor.getState().townSize : what === 'village' || isEncampment(what) ? 'village' : 'stead';
}

/** Whether built ground drawn is too large for the settlement it is drawn for: if it is, the user is told how large it may be. */
function tooLarge(what: SettlementKind, built: [number, number][][], s: Scale): boolean {
  const most = DRAWN_ACROSS_M[drawnSizeOf(what)];
  const across = acrossM(built, s);
  // (how large it would be, told up to a tenth: never as the most it may be, when it is more)
  const km = (m: number, up = false) => formatNumber((up ? Math.ceil(m / 100) : Math.floor(m / 100)) / 10, 1);
  const mostM2 = DRAWN_AREA_M2[drawnSizeOf(what)];
  const m2 = mostM2 ? drawnAreaM2(built, s) : 0;
  if (mostM2 && m2 > mostM2 && across <= most) {
    useEditor.getState().notify(t('Built ground for this is at most {most} km², and this would be {area} km²: draw it smaller.', { most: formatNumber(mostM2 / 1e6, 0), area: formatNumber(Math.ceil(m2 / 1e5) / 10, 1) }), 'error');
    return true;
  }
  if (across <= most) return false;
  useEditor.getState().notify(what === 'town' && drawnSizeOf(what) !== 'metropolis' ? t('Built ground for this size is at most {most} km across, and this would be {across} km: draw it smaller, or choose a larger town.', { most: km(most), across: km(across, true) }) : t('Built ground for this is at most {most} km across, and this would be {across} km: draw it smaller.', { most: km(most), across: km(across, true) }), 'error');
  return true;
}

/** The outline drawn last, of the kind being drawn, taken away; or the wall, or the mark, of that kind. */
export function dropOutline(): void {
  const st = useEditor.getState();
  const pick = st.sitePick;
  if (!pick?.draw) return;
  const { draw } = pick;
  if (draw.kind === 'built' || draw.kind === 'fields') st.set({ sitePick: { ...pick, draw: { ...draw, [draw.kind]: draw[draw.kind].slice(0, -1) } } });
  else {
    const { [draw.kind]: _, ...rest } = draw;
    st.set({ sitePick: { ...pick, draw: rest } });
  }
}

/**
 * The settlement planned on the ground drawn (see previewSettlement). Built ground drawn: it
 * stands there. Fields alone drawn: it stands where the lie of the place suits it, on the
 * offered site nearest its fields.
 */
export async function previewDrawn(): Promise<void> {
  const st = useEditor.getState();
  const pick = st.sitePick;
  if (!pick?.draw) return;
  const { kind: _, ...drawn } = pick.draw;
  const { built, fields } = drawn;
  if (!drawnAny(drawn)) {
    st.notify(t('Nothing is drawn yet: draw round the ground with the button held.'), 'error');
    return;
  }
  const area = useDoc.getState().doc.areas[pick.area];
  const s = scaleAt(area ? area.y + area.h / 2 : pick.sites[0].y);
  // (the size may have been changed since the ground was drawn)
  if (tooLarge(pick.what, built, s)) return;
  const by = drawn.centre ? { x: drawn.centre[0], y: drawn.centre[1] } : fields.length ? roundOf(fields.flat(), s) : pick.sites[0];
  const site = pick.sites.reduce((a, b) => (Math.hypot((b.x - by.x) * s.mx, (b.y - by.y) * s.my) < Math.hypot((a.x - by.x) * s.mx, (a.y - by.y) * s.my) ? b : a));
  track('settlement_plan', { action: 'site_drawn', ...(built.length || fields.length ? { ground: built.length && fields.length ? 'both' : built.length ? 'built' : 'fields' } : {}) });
  await previewSettlement(pick.area, pick.what, [site.x, site.y], 0, drawn);
}

/** The settlement whose plan is shown, built as planned (see previewSettlement). */
export async function buildPreviewed(): Promise<void> {
  const p = previewed;
  if (!p) return;
  await working(undefined, async () => {
    previewed = null;
    useEditor.getState().set({ planPreview: null });
    await shown(t('Building…'));
    try {
      if (!(await buildSettlement(p, { fly: false }))) return;
    } catch (e) {
      track('operation_failed', { op: 'settle' });
      throw e;
    }
    track('settlement_plan', { action: 'build' });
    track('settlement_generated', builtAs(p, p.what));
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
  track('settlement_plan', { action: hit ? 'site_offered' : 'site_own' });
  // (its plan is shown first: it is built when the user says so)
  await previewSettlement(pick.area, pick.what, at);
}
