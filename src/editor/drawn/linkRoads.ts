import { uid } from '../../core/math';
import { aroundDoc, nearestTurn } from '../../model/drawn/around';
import { groundField, readField, type Lattice } from '../../model/drawn/fields';
import { wayOf } from '../../model/drawn/lines';
import { FLAT, isOf } from '../../model/drawn/places';
import type { DrawnDoc, DrawnLine, DrawnPlace, Pt, RoadRank as DrawnRank } from '../../model/drawn/types';
import { stripIndex } from '../../model/fieldRoads';
import { CITY_LINKS, leadRoads, LINK_ROADS, TOWN_LINKS, VILLAGE_LINKS, type Links } from '../../model/leadRoads';
import { ranked, type RoadRank } from '../../model/roadLinks';
import { isStead } from '../../model/steads';
import type { Plan } from '../../store/drawn';
import { STEADS } from '../steadKinds';

/*
 * A settlement built by hand on a drawn map is joined by road to its neighbours, as on a world's
 * map (model/leadRoads.ts): by the same rules and over the same kind of way, the drawn land
 * level everywhere, its seas, lakes and broad rivers gone round, a narrow river bridged.
 */

/** A river broader than twice this is water a road goes round, not one it bridges, metres: as on a world's map. */
const BRIDGE_HALF_M = 55;
/** How finely the water is told along the way, metres; and so many steps to a side of a square of it, each worked out when first asked about. */
const WATER_STEP_M = 30;
const SIDE = 32;

/** A way within this of a road keeps to it, metres: the road is known along its way as drawn (see woundOf), so no more than a road's breadth and a little. Farther, and a settlement beside a road would be told joined to it with nothing between. */
const ROAD_REACH_M = 30;

const RANK_OF: Record<DrawnRank, RoadRank> = { trail: 1, road: 2, highway: 3 };
const RANK_WORD: Record<RoadRank, DrawnRank> = { 1: 'trail', 2: 'road', 3: 'highway' };

/** The drawn ground, as a road's way asks about it: open water (a sea, a lake, a river too broad to bridge), a river, or dry land. */
function waterOf(doc: DrawnDoc): (x: number, y: number) => 'dry' | 'river' | 'open' {
  const d = doc.kind === 'planet' ? aroundDoc(doc) : doc;
  const broad = SIDE * WATER_STEP_M;
  const squares = new Map<string, { g: Lattice; open: Float32Array; all: Float32Array }>();
  return (x, y) => {
    if (doc.kind !== 'planet' && (x < 0 || x > doc.w)) return 'open';
    if (y < 0 || y > doc.h) return 'open';
    const [i, j] = [Math.floor(x / broad), Math.floor(y / broad)];
    const key = `${i}/${j}`;
    let s = squares.get(key);
    if (!s) {
      const g: Lattice = { x0: i * broad, y0: j * broad, step: WATER_STEP_M, nx: SIDE + 1, ny: SIDE + 1 };
      const reach = WATER_STEP_M * 3;
      squares.set(key, (s = { g, open: groundField(d, g, { reach, riverFrom: 2 * BRIDGE_HALF_M }), all: groundField(d, g, { reach, riverFrom: 0 }) }));
    }
    if (readField(s.open, s.g, x, y) < 0) return 'open';
    return readField(s.all, s.g, x, y) < 0 ? 'river' : 'dry';
  };
}

/** A way that keeps to a road but for a step aside here and there raises it in stretches with a point or two between them: those gaps are closed, so the road is raised whole along it. */
const GAP_POINTS = 3;
function closed(parts: { from: number; to: number; rank: number }[]): { from: number; to: number; rank: number }[] {
  const out: { from: number; to: number; rank: number }[] = [];
  for (const q of parts.map((r) => ({ from: Math.min(r.from, r.to), to: Math.max(r.from, r.to), rank: r.rank })).sort((a, b) => a.from - b.from)) {
    const last = out[out.length - 1];
    if (last && last.rank === q.rank && q.from - last.to <= GAP_POINTS) last.to = Math.max(last.to, q.to);
    else out.push(q);
  }
  return out;
}

/** How a settlement of this kind is joined to its neighbours. */
function linksOf(one: Plan['one']): Links {
  if (isStead(one.what)) return STEADS[one.what].links;
  if (one.what === 'town' || one.what === 'orda') return one.size === 'town' ? TOWN_LINKS : CITY_LINKS;
  return VILLAGE_LINKS;
}

/** A road's way as it is drawn (straight from point to point, or a smooth curve through them, and winding about it), a point about every this many metres: the way is known by its points, and a generated road has few, kilometres apart. */
const WOUND_STEP_M = 40;
const EVERYWHERE = { x0: -Infinity, y0: -Infinity, x1: Infinity, y1: Infinity };
function woundOf(l: DrawnLine): Pt[] {
  const runs = wayOf(l, EVERYWHERE, WOUND_STEP_M, true);
  return runs?.length ? runs.flatMap((r) => r.pts) : l.pts;
}

/** The middle of some buildings; none: there are none. */
function middleOf(bs: { x: number; y: number }[]): Pt | null {
  if (!bs.length) return null;
  return [bs.reduce((a, b) => a + b.x, 0) / bs.length, bs.reduce((a, b) => a + b.y, 0) / bs.length];
}

/** The places that are not the plan's own, nor the villages of its country. */
const othersOf = (doc: DrawnDoc, plan: Plan): DrawnPlace[] => Object.values(doc.places).filter((p) => p.id !== plan.place.id && !(plan.around ?? []).some((q) => q.place.id === p.id));

/**
 * The plan with its roads to its neighbours: the new roads (each bears the settlement's id, so
 * goes with it when it is taken away), and the roads led before whose way a greater one now
 * takes raised for that stretch. `doc`: the map the plan is to be laid on.
 */
export function withLinks(doc: DrawnDoc, plan: Plan): Plan {
  const one = plan.one;
  // (where it stands: the middle it was set at, or, its ground drawn by hand, the middle of what is built)
  const at = one.at ?? middleOf(plan.place.buildings.filter(isOf(one.id)));
  if (!at) return plan;
  const centre: [number, number] = [at[0], at[1]];
  const links = linksOf(one);
  if (!links.most && !links.gatherMost && !links.townKm) return plan;
  const reach = links.farKm * 1000 + 2000;
  const near = (x: number, y: number) => Math.hypot(nearestTurn(doc, x, centre[0]) - centre[0], y - centre[1]) <= reach;
  const others = othersOf(doc, plan);
  // ---- its neighbours: each settlement of the other places of a hamlet or more, a place built by
  // hand, and a settlement the map was generated with that no one has built yet: it stands on the map as its sign, and roads lead to it
  const neighbours: { x: number; y: number; town: boolean }[] = [];
  const put = (x: number, y: number, town: boolean) => neighbours.push({ x: nearestTurn(doc, x, centre[0]), y, town });
  for (const p of others) {
    for (const s of p.settled) {
      const its = p.buildings.filter(isOf(s.id));
      const mid = s.at ?? middleOf(its);
      if (mid && its.length >= 3) put(mid[0], mid[1], s.what === 'town' || s.what === 'orda');
    }
    if (p.settled.length) continue;
    if (p.buildings.length >= 3) put(p.x + p.w / 2, p.y + p.h / 2, false);
    else if (p.settlement) put(p.x + p.w / 2, p.y + p.h / 2, p.what === 'town' || p.what === 'orda');
  }
  if (!neighbours.length) return plan;
  // ---- the roads there are, the plan's own streets and the roads of its country with them
  const lines: DrawnLine[] = [...Object.values(doc.lines).filter((l) => l.place !== plan.place.id), ...plan.streets, ...(plan.roads ?? []), ...(plan.around ?? []).flatMap((q) => q.streets)];
  const roads = lines.filter((l) => l.kind === 'road' && l.pts.some(([x, y]) => near(x, y)));
  const own = new Map(roads.map((l) => [l.id, l]));
  const turned = (pts: Pt[]): [number, number][] => pts.map(([x, y]) => [nearestTurn(doc, x, centre[0]), y]);
  // (the way is told where it is drawn, not by the chords between its points)
  const ways = new Map(roads.map((l) => [l.id, woundOf(l)]));
  const built = [...others.filter((p) => near(p.x + p.w / 2, p.y + p.h / 2)).flatMap((p) => p.buildings), ...plan.place.buildings];
  const fields = stripIndex(others.flatMap((p) => p.plots.filter((q) => q.use === 'strip')), FLAT);
  const linked = leadRoads(
    { streets: plan.streets.map((l) => ({ id: l.id, points: l.pts as [number, number][], widthM: l.width, main: !!l.main })) },
    centre,
    FLAT,
    {
      neighbours,
      roads: roads.map((l) => ({ id: l.id, rank: RANK_OF[l.rank ?? 'road'], link: !!l.link, pts: turned(ways.get(l.id)!) })),
      pointsOf: (id) => (ways.get(id) ? turned(ways.get(id)!) : undefined),
      buildings: built,
      heightAt: () => 0,
      waterAt: waterOf(doc),
      fieldAt: (x, y) => fields.at(x, y),
      roadReachM: ROAD_REACH_M,
    },
    links,
    one.what === 'town' || one.what === 'orda',
    `${one.id}-${one.seed}`,
  );
  const made: DrawnLine[] = linked.roads.map((r, k) => ({ id: `${one.id}.l${k}`, kind: 'road', pts: r.street.points, width: LINK_ROADS[r.rank].widthM, wind: 0, rank: RANK_WORD[r.rank], link: true }));
  // (a road led before, raised where a greater one takes its way: cut there into roads of their own, the first under its own id)
  const raised: DrawnLine[] = [];
  for (const [id, parts] of linked.raised) {
    const l = own.get(id);
    const pts = ways.get(id);
    if (!l || !pts) continue;
    const base = RANK_OF[l.rank ?? 'road'];
    // (raised, it is laid along the way it was drawn, which winds no more about it)
    const was = { wind: 0 };
    ranked(pts.length, base, closed(parts)).forEach((run, k) => {
      const rank = Math.max(base, run.rank) as RoadRank;
      raised.push({ ...l, ...was, id: k ? uid('l-') : id, pts: pts.slice(run.from, run.to + 1), rank: RANK_WORD[rank], width: rank > base ? LINK_ROADS[rank].widthM : l.width });
    });
  }
  return made.length || raised.length ? { ...plan, roads: [...(plan.roads ?? []), ...raised, ...made] } : plan;
}
