import { uid } from '../core/math';
import type { Building, Scale } from './buildings';
import { runOf } from './buildingRules';
import { partsOf, RoadIndex, type RoadRank } from './roadLinks';
import { routeRoad, wornWay, type RouteLand } from './roadRoute';
import type { RoadClass, RoadSurface } from './types';
import { lineOf, type PlannedStreet } from './villageStreets';

/*
 * The roads a settlement just planned is joined to its neighbours by, on a world's map and on a
 * drawn one alike: which neighbours, by what rank of road, and the way each road takes over the
 * land. What the land is (its heights, its water, its fields, what is built and what roads run)
 * the map tells through LinkLand.
 */

/**
 * How a settlement is joined by road to its neighbours. A village: to its `most` nearest, none
 * farther off than `farKm`. A town is where the roads of its country meet: beside its nearest
 * neighbours, every settlement within `gatherKm` comes to it (a market town's villages lay
 * within some ten kilometres, a ring of half a dozen about it), `gatherMost` of them at most;
 * and their roads run together on the way, so that three to five enter the town itself.
 */
export interface Links {
  most: number;
  farKm: number;
  gatherKm: number;
  gatherMost: number;
  /** A village goes to its market: the nearest town within this many km is joined to it, whichever its nearest neighbours are. */
  townKm: number;
}
export const VILLAGE_LINKS: Links = { most: 2, farKm: 40, gatherKm: 0, gatherMost: 0, townKm: 8 };
export const TOWN_LINKS: Links = { most: 4, farKm: 40, gatherKm: 8, gatherMost: 8, townKm: 0 };
/** A city draws roads from farther off and from more: it is the chief place of a country, not of a parish or two. */
export const CITY_LINKS: Links = { most: 6, farKm: 60, gatherKm: 14, gatherMost: 12, townKm: 0 };

/**
 * A road led between settlements, by its rank (see roadLinks.ts): a track between villages, worn
 * by carts and a cart broad; an earth road to a town, on which two carts pass; a highway between
 * towns, broader and gravelled.
 */
export const LINK_ROADS: Record<RoadRank, { roadClass: RoadClass; widthM: number; surface: RoadSurface }> = {
  1: { roadClass: 'trail', widthM: 3, surface: 'dirt' },
  2: { roadClass: 'road', widthM: 5, surface: 'dirt' },
  3: { roadClass: 'highway', widthM: 7, surface: 'gravel' },
};

/** A way is found on a lattice of so many steps from end to end, a step no shorter and no longer than this, metres. */
const LINK_STEPS = 160;
const LINK_STEP_LEAST_M = 25;
const LINK_STEP_MOST_M = 250;

/** The roads led from a settlement to its neighbours: the new roads, each with its rank; the stretches of roads already there raised to a greater rank (by the road, from one of its points to another); and how many neighbours it is joined to. */
export interface Linked {
  roads: { street: PlannedStreet; rank: RoadRank }[];
  raised: Map<string, { from: number; to: number; rank: number }[]>;
  joined: number;
}

/** The land a settlement's roads are led over, as its map tells it. */
export interface LinkLand {
  /** The settlements a road may be led to: a hamlet or larger (no road is led to a hut alone), and whether each is a town. */
  neighbours: { x: number; y: number; town: boolean }[];
  /** The roads there are: each with its rank, whether it was led between settlements, and its points. */
  roads: { id: string; rank: RoadRank; link: boolean; pts: [number, number][] }[];
  /** A road's own points, as a stretch of it raised is counted by; none: it cannot be raised. */
  pointsOf(id: string): [number, number][] | undefined;
  /** All that stands, the new settlement's buildings with it: a road goes round a house. */
  buildings: Iterable<Building>;
  heightAt(x: number, y: number): number;
  waterAt(x: number, y: number): 'dry' | 'river' | 'open';
  /** Whether a point is ploughed: a road goes round a field where the way round is not much longer. */
  fieldAt(x: number, y: number): boolean;
  /** A way within this of a road keeps to it, metres, however fine the lattice it is found on; none: within a step or so. */
  roadReachM?: number;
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
 * greater takes the way of a lesser led before, that stretch of the lesser is raised. `town`: the
 * settlement is one. Points are of the map (`s` says how many metres a unit is).
 */
export function leadRoads(plan: { streets: PlannedStreet[]; gates?: [number, number][] }, centre: [number, number], s: Scale, land: LinkLand, links: Links, town: boolean, seed: string): Linked {
  const near = land.neighbours
    .map((v) => ({ ...v, far: Math.hypot((v.x - centre[0]) * s.mx, (v.y - centre[1]) * s.my) / 1000 }))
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
  for (const r of land.roads) known.add({ id: r.id, rank: r.rank, link: r.link }, r.pts, 10);
  const SQUARE = 64 / s.mx;
  const built = new Map<number, Building[]>();
  for (const b of land.buildings) {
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
  const mains = plan.streets.filter((st) => st.main);
  // (from its gates, where it has them: a road does not begin within a wall)
  const ends: [number, number][] = plan.gates?.length ? plan.gates : mains.length ? mains.flatMap((st) => [st.points[0], st.points[st.points.length - 1]]) : [centre];
  const led: { pts: [number, number][] }[] = [];
  const rnd = runOf(seed + '-roads');
  for (const n of take) {
    const there: [number, number] = [n.x, n.y];
    // (from the street's end that looks that way, or from a road just led that passes nearer; to the neighbour's road nearest us, within its village)
    let from = ends.reduce((a, b) => (m(b, there) < m(a, there) ? b : a));
    for (const l of led) for (const p of l.pts) if (m(p, there) < m(from, there)) from = p;
    let to = there;
    for (const r of land.roads) for (const p of r.pts) if (m(p, there) < 500 && m(p, from) < m(to, from)) to = p;
    const stepM = Math.min(LINK_STEP_MOST_M, Math.max(LINK_STEP_LEAST_M, m(from, to) / LINK_STEPS));
    const reachM = Math.max(0.7 * stepM, land.roadReachM ?? 0);
    const route: RouteLand = { heightAt: land.heightAt, waterAt: land.waterAt, roadAt: (x, y) => known.near(x, y, reachM) !== null, builtAt, fieldAt: land.fieldAt, mx: s.mx, my: s.my };
    const way = routeRoad(route, from, to, stepM / s.mx);
    if (!way) continue;
    out.joined++;
    const parts = partsOf(way, known, reachM, 1.7 * stepM);
    for (const piece of parts.fresh) {
      const street: PlannedStreet = { id: uid('v-'), points: wornWay(route, piece, stepM / s.mx, rnd), widthM: LINK_ROADS[n.rank].widthM, main: n.rank > 1 };
      out.roads.push({ street, rank: n.rank });
      const line = lineOf(street, s);
      led.push(line);
      known.add({ id: street.id, rank: n.rank, link: false }, line.pts, 10);
    }
    // (a lesser road led before, whose way this one takes: that stretch of it is raised)
    for (const a of parts.along) {
      const pts = land.pointsOf(a.road.id);
      if (!pts || !a.road.link || a.road.rank >= n.rank) continue;
      const at = (q: [number, number]) => pts.reduce((best, pt, i) => (m(pt, q) < m(pts[best], q) ? i : best), 0);
      const from = at(a.from);
      const to = at(a.to);
      if (from !== to) out.raised.set(a.road.id, [...(out.raised.get(a.road.id) ?? []), { from, to, rank: n.rank }]);
    }
  }
  return out;
}
