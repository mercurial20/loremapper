import { BIOMES } from '../../core/planet';
import type { RoadLine } from '../../model/buildingRules';
import { biomeOf, SOFTNESS, worldBiome } from '../../model/drawn/biomes';
import { coverSampler, groundField, readField, settlementFields, type Lattice } from '../../model/drawn/fields';
import { wayOf } from '../../model/drawn/lines';
import { chiefOf, FLAT, roadsIn, streetsOf, withoutSettled, withPlace } from '../../model/drawn/places';
import { PLAIN_WISH, type Box, type DrawnDoc, type DrawnLine, type DrawnPlace, type PlaceWish, type Pt, type Settled, type StreetPlan } from '../../model/drawn/types';
import { planSettlement } from '../../model/planSettlement';
import { CAMP_NEED, CASTLE_NEED, chooseSites, CITY_NEED, FARM_NEED, FORT_NEED, METROPOLIS_NEED, MONASTERY_NEED, surroundings, survey, TOWN_NEED, VILLAGE_NEED, type SiteNeed, type Survey } from '../../model/site';
import { isEncampment, type SettlementKind } from '../../model/steads';
import { become, styleOf } from '../../model/styles';
import { drawnAny, drawnGround } from '../../model/territory';
import { planFields } from '../../model/village';
import { lineOf, type VillageEnv } from '../../model/villageStreets';
import type { Plan, SiteOffer, SiteWhy } from '../../store/drawn';
import { languageOf } from '../../terrain/drawn/names';
import type { Role } from '../../model/drawn/settlement';
import type { Building } from '../../model/buildings';
import { makeName } from '../generation/placeNames';
import { withLinks } from './linkRoads';

/*
 * Lays out a settlement on a drawn map. It is the planner of the world's maps, told that the
 * ground is level and a metre is a cell: where the shore runs, which biomes lie about and what
 * roads come by it reads from what was drawn. All that a world's map lets one choose (its size,
 * its people and faith, its fields, the ground drawn for it) is chosen here alike.
 */

export interface PlanAsk {
  id: number;
  /** A settlement's plan; the same with its roads to its neighbours (one built by hand); or the sites it might stand on. */
  kind: 'plan' | 'linked' | 'sites';
  doc: DrawnDoc;
  /** The place, and what is to be laid out in it. */
  place: DrawnPlace;
  one: Settled;
  preview?: boolean;
}
/** Why there is no plan: no dry land, no room in the ground drawn, a mark of a town's part too far from it. */
export type PlanRefusal = 'water' | 'room' | 'ground' | 'centre' | 'harbour';
export interface PlanProgress {
  id: number;
  preview: StreetPlan;
}
export interface PlanAnswer {
  id: number;
  plan: Plan | null;
  sites?: SiteOffer[];
  refused?: PlanRefusal;
  error?: string;
}

/** What lies within this of its middle tells what a settlement lives by, metres. */
const ABOUT_M = 800;
/** Houses keep so far off the open water's edge, metres: what high water covers (quays and boathouses stand there). */
const SHORE_M = 7;

const TRADES: Partial<Record<Role, string[]>> = {
  seaport: ['warehouse', 'warehouse'], riverport: ['warehouse'], crossing: ['inn', 'stable'],
  caravan: ['stable', 'inn'], pass: ['inn'], mining: ['smithy'], craft: ['smithy', 'warehouse'],
  market: ['markethall'], farming: ['granary'], frontier: ['stable'], oasis: ['stable'],
};

/** Refit an ordinary footprint, never a landmark, wall or ceremonial building. */
function trades(place: DrawnPlace, buildings: Building[]) {
  const s = place.settlement;
  if (!s || (place.what !== 'town' && place.what !== 'village')) return;
  const kinds = TRADES[s.vocation ?? s.role];
  if (!kinds) return;
  const room = buildings.filter((b) => b.kind === 'house' || b.kind === 'barn' || b.kind === 'shed')
    .sort((a, b) => a.w * a.d - b.w * b.d);
  for (const kind of kinds) {
    const b = room.pop();
    if (b) become(b, kind);
  }
}

function plan(full: DrawnDoc, whole: DrawnPlace, one: Settled, progress?: (draft: StreetPlan) => void): Pick<PlanAnswer, 'plan' | 'refused'> {
  // (laid out anew, it is planned on the ground as it would be without it)
  const doc = withoutSettled(withPlace(full, whole), whole.id, one.id);
  const place = doc.places[whole.id];
  const step = Math.max(2, Math.min(8, Math.max(place.w, place.h) / 700));
  const g: Lattice = { x0: place.x - 60, y0: place.y - 60, step, nx: Math.ceil((place.w + 120) / step) + 1, ny: Math.ceil((place.h + 120) / step) + 1 };
  const ground = groundField(doc, g, { reach: 60, riverFrom: 2 });
  const coverAt = coverSampler(doc, g, (id) => SOFTNESS[biomeOf(doc, id)?.edge ?? 'soft']);
  const wetAt = (x: number, y: number) => readField(ground, g, x, y) < 0;
  const biomeAt = (x: number, y: number) => {
    const id = coverAt(x, y);
    return id ? worldBiome(biomeOf(doc, id)) : 'grass';
  };
  const within = (x: number, y: number) => x > place.x + 6 && y > place.y + 6 && x < place.x + place.w - 6 && y < place.y + place.h - 6 && x > 0 && y > 0 && x < doc.w && y < doc.h;

  // ---- its ground as it was drawn by hand, if it was
  const drawn = one.ground && drawnAny(one.ground) ? drawnGround(one.ground, FLAT, within, (x, y) => !wetAt(x, y)) : null;
  if (drawn && one.ground!.built.length && !drawn.parts.length) return { plan: null, refused: 'ground' };
  if (drawn?.away && one.what === 'town') return { plan: null, refused: drawn.away };

  // ---- its middle: where it was set, or the dry ground nearest there with dry ground about it
  const asked: Pt = (one.what === 'town' && one.ground?.centre) || drawn?.parts[0]?.heart || one.at || [place.x + place.w / 2, place.y + place.h / 2];
  // (asked to live by the water, it goes to the shore: a harbour is not made a walk inland)
  const mid = !drawn && (one.form === 'harbour' || one.form === 'waterside') ? (toShore(surveyed(doc, frameOf(place)), asked) ?? asked) : asked;
  const roomy = (x: number, y: number) => within(x, y) && !wetAt(x, y) && [0, 1, 2, 3, 4, 5].every((k) => !wetAt(x + Math.cos(k) * 30, y + Math.sin(k) * 30));
  let centre: Pt | null = drawn?.parts.length || roomy(...mid) ? mid : null;
  for (let r = 15, far = Math.max(place.w, place.h); !centre && r < far; r += 15)
    for (let k = 0, n = Math.ceil(r / 4); !centre && k < n; k++) {
      const a = (k / n) * 2 * Math.PI;
      const q: Pt = [mid[0] + Math.cos(a) * r, mid[1] + Math.sin(a) * r];
      if (roomy(...q)) centre = q;
    }
  if (!centre) return { plan: null, refused: 'water' };
  const [cx, cy] = centre;

  // ---- what lies about it, as far as the world's planner looks, past the place's edge too
  const box = frameOf(place);
  const about = surroundings(surveyed(doc, { x0: cx - ABOUT_M * 1.1, y0: cy - ABOUT_M * 1.1, x1: cx + ABOUT_M * 1.1, y1: cy + ABOUT_M * 1.1 }), cx, cy, ABOUT_M);

  const others = Object.values(doc.places).filter((p) => p.x < box.x1 + 1500 && p.x + p.w > box.x0 - 1500 && p.y < box.y1 + 1500 && p.y + p.h > box.y0 - 1500);
  const roads = roadsIn(doc, box);
  let n = 0;
  const env: VillageEnv = {
    centre,
    scale: FLAT,
    seed: `${one.id}-${one.seed}`,
    groundAt: () => 0,
    wetAt,
    floodAt: (x, y) => {
      const d = readField(ground, g, x, y);
      return d >= 0 && d < SHORE_M;
    },
    inPlace: drawn?.inPlace ?? within,
    roads,
    buildings: others.flatMap((p) => p.buildings),
    fields: others.flatMap((p) => p.plots.filter((q) => q.use === 'strip')),
    newId: () => `${one.id}.${n++}`,
    about,
    biomeAt,
    ...(one.form === 'auto' ? {} : { form: one.form }),
    ...(isEncampment(one.what) ? { size: one.size } : {}),
    ...(one.what === 'town' ? { size: one.size, ...(one.farms ? {} : { country: false }) } : {}),
    ...(one.walls === 'auto' ? {} : { walls: one.walls === 'yes' }),
    camp: one.camp,
    outskirts: one.culture === 'nomad' && one.outskirts,
    style: styleOf(about, isEncampment(one.what) ? 'nomad' : one.culture === 'auto' ? undefined : one.culture, one.faith === 'auto' ? undefined : one.faith),
    drawn: drawn ?? undefined,
  };
  const made = planSettlement(one.what, env, progress && ((streets, buildings) => progress({
    streets: streets.map((s) => ({ pts: s.points, main: s.main, width: s.widthM })),
    buildings: buildings.map(({ x, y, w, d, rot, kind }) => ({ x, y, w, d, rot, kind })),
  })));
  if (!made) return { plan: null, refused: drawn ? 'room' : 'water' };
  if (one.id === place.id) trades(place, made.buildings);
  const { strips } = planFields(env, made, [...roads, ...made.streets.map((s) => lineOf(s, FLAT))]);
  const paved = one.what === 'town';
  const laid: Settled = { ...one, at: centre };
  const settled = whole.settled.some((v) => v.id === one.id) ? whole.settled.map((v) => (v.id === one.id ? laid : v)) : [...place.settled, laid];
  const chief = chiefOf(settled);
  return {
    plan: {
      one: laid,
      place: { ...place, ...(chief ? { what: chief.what, size: chief.size } : {}), settled, buildings: [...place.buildings, ...made.buildings], plots: [...strips, ...place.plots, ...made.plots] },
      streets: [...streetsOf(doc, place.id), ...made.streets.map((s, i): DrawnLine => ({ id: `${one.id}.s${i}`, kind: 'road', pts: s.points, width: s.widthM, wind: 0, place: place.id, main: s.main, ...(paved ? { paved } : {}) }))],
    },
  };
}

// ------------------------------------------------------------------ where it may stand

const NEED: Record<SettlementKind, SiteNeed> = { aul: VILLAGE_NEED, orda: TOWN_NEED, village: VILLAGE_NEED, town: TOWN_NEED, farm: FARM_NEED, fort: FORT_NEED, castle: CASTLE_NEED, monastery: MONASTERY_NEED, camp: CAMP_NEED };
const needOf = (w: Pick<PlaceWish, 'what' | 'size'>) => (w.what === 'town' ? { town: TOWN_NEED, city: CITY_NEED, metropolis: METROPOLIS_NEED }[w.size] : NEED[w.what]);

/** A box of the map surveyed as the world's places are (model/site.ts): level everywhere, its water, biomes and roads as they were drawn.  */
function surveyed(doc: DrawnDoc, box: Box): Survey {
  const step = Math.max(6, Math.max(box.x1 - box.x0, box.y1 - box.y0) / 240);
  const g: Lattice = { x0: box.x0 - step, y0: box.y0 - step, step, nx: Math.ceil((box.x1 - box.x0) / step) + 3, ny: Math.ceil((box.y1 - box.y0) / step) + 3 };
  // (rivers are told as lines: a brook slips between the lattice's points)
  const { ground, cover } = settlementFields({ ...doc, lines: {} }, g, { reach: step * 3, riverFrom: 2 }, (id) => SOFTNESS[biomeOf(doc, id)?.edge ?? 'soft']);
  const kinds = cover.ids.map((id) => BIOMES.findIndex((b) => b.id === worldBiome(biomeOf(doc, id))));
  const plain = BIOMES.findIndex((b) => b.id === 'grass');
  const rivers: RoadLine[] = [];
  for (const id in doc.lines) {
    const l = doc.lines[id];
    if (l.kind === 'river') for (const r of wayOf(l, box, step) ?? []) if (r.pts.length > 1) rivers.push({ id, pts: r.pts, halfM: l.width / 2 });
  }
  return survey({
    frame: { x: box.x0, y: box.y0, w: box.x1 - box.x0, h: box.y1 - box.y0 },
    scale: FLAT,
    groundAt: () => 0,
    waterAt: (x, y) => (x < 0 || y < 0 || x > doc.w || y > doc.h || readField(ground, g, x, y) < 0 ? 'still' : 'dry'),
    biomeAt: (x, y) => {
      let at = plain;
      let most = 0.4;
      cover.share.forEach((s, i) => {
        const v = readField(s, g, x, y);
        if (v > most) {
          most = v;
          at = kinds[i];
        }
      });
      return at;
    },
    rivers,
    roads: roadsIn(doc, box),
    buildings: Object.values(doc.places).flatMap((p) => p.buildings),
  });
}

const frameOf = (p: Box | DrawnPlace): Box => ('x0' in p ? p : { x0: p.x, y0: p.y, x1: p.x + p.w, y1: p.y + p.h });
const GROUNDS = ['forest', 'steppe', 'farm', 'grass'] as const;

/** So far back from the shore the middle of a settlement by the water is set, metres. */
const SHORE_BACK_M = 130;
/** The ground by the sea or a lake nearest a point; null: there is none in what was surveyed, or the point is by the water already. */
function toShore(sv: Survey, [x, y]: Pt): Pt | null {
  const [ci, cj] = sv.at(x, y);
  let best: { d: number; i: number; j: number } | null = null;
  for (let j = 0; j < sv.rows; j++)
    for (let i = 0; i < sv.cols; i++) {
      if (sv.water[j * sv.cols + i] !== 2) continue;
      const d = Math.hypot(i - ci, j - cj) * sv.stepM;
      if (!best || d < best.d) best = { d, i, j };
    }
  if (!best || best.d <= SHORE_BACK_M * 1.5) return null;
  const k = (best.d - SHORE_BACK_M) / best.d;
  return [x + (best.i - ci) * sv.stepM * k, y + (best.j - cj) * sv.stepM * k];
}

/** The best sites of a place for what is to stand in it, and what speaks for each. */
function sitesFor(full: DrawnDoc, whole: DrawnPlace, one: Settled): SiteOffer[] {
  const doc = withoutSettled(withPlace(full, whole), whole.id, one.id);
  const sv = surveyed(doc, frameOf(whole));
  const shore = one.form === 'harbour' || one.form === 'waterside';
  const seen: Pt[] = [];
  const sites = chooseSites(sv, needOf(one), one.id, shore ? 12 : 4).flatMap((site) => {
    if (!shore) return [site];
    // (by the water means on the shore: each site goes down to its nearest, those that come to the same one are one)
    const [x, y] = toShore(sv, [site.x, site.y]) ?? [site.x, site.y];
    if (seen.some((p) => Math.hypot(p[0] - x, p[1] - y) < 400)) return [];
    seen.push([x, y]);
    return [{ ...site, x, y }];
  });
  return sites.slice(0, 4).map((site) => {
    const about = surroundings(sv, site.x, site.y);
    const [i, j] = sv.at(site.x, site.y).map(Math.round);
    const why: SiteWhy[] = [about.stillM < 400 ? 'shore' : about.riverM < 350 ? 'river' : Math.min(about.stillM, about.riverM) < 1100 ? 'near' : 'dry'];
    if (sv.toRoad[j * sv.cols + i] <= 150) why.push('road');
    const land = Object.entries(about.land).sort((a, b) => b[1] - a[1])[0];
    const on = land && land[1] >= 0.45 && GROUNDS.find((k) => k === land[0]);
    if (on) why.push(on);
    return { at: [site.x, site.y], why };
  });
}

// ------------------------------------------------------------------ a town with its country

/** How far about a town its villages are looked for, past its own frame, metres; and how many there may be. */
const COUNTRY_M = 2400;
const VILLAGES = { town: 3, city: 4, metropolis: 5 };
const VILLAGE_SIDE = 1500;

/** A town and its villages, with the roads between them: the roads are laid first, so that the town's streets go out to them. */
function country(full: DrawnDoc, place: DrawnPlace, town: Settled): Pick<PlanAnswer, 'plan' | 'refused'> {
  const alone = plan(full, place, town);
  if (!alone.plan) return alone;
  const [cx, cy] = alone.plan.one.at!;
  const reach = Math.max(place.w, place.h) / 2 + COUNTRY_M;
  const box: Box = { x0: Math.max(0, cx - reach), y0: Math.max(0, cy - reach), x1: Math.min(full.w, cx + reach), y1: Math.min(full.h, cy + reach) };
  // (the villages it had go with it)
  const clear = withoutSettled(withPlace(full, place), place.id, town.id);
  const sv = surveyed(withPlace(clear, alone.plan.place, []), box);
  const far = { town: 1500, city: 2000, metropolis: 2600 }[town.size];
  const sites = chooseSites(sv, VILLAGE_NEED, `${town.id}-${town.seed}`, 12).filter((v) => Math.hypot(v.x - cx, v.y - cy) > far).slice(0, VILLAGES[town.size]);
  // (a road goes dry-shod: over a river there is a bridge, over a bay there is none)
  const dry = (a: Pt, b: Pt) => {
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / sv.stepM);
    for (let k = 1; k < n; k++) {
      const [i, j] = sv.at(a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n).map(Math.round);
      if (sv.water[j * sv.cols + i] === 2) return false;
    }
    return true;
  };
  const roads = sites.flatMap((v, i): DrawnLine[] => {
    if (!dry([cx, cy], [v.x, v.y])) return [];
    const bow = ((i % 2) * 2 - 1) * 0.06;
    return [{ id: `${town.id}.r${i}`, kind: 'road', pts: [[cx, cy], [(cx + v.x) / 2 - (v.y - cy) * bow, (cy + v.y) / 2 + (v.x - cx) * bow], [v.x, v.y]], width: 5, wind: 0.12 }];
  });
  const at: DrawnDoc = { ...clear, lines: { ...clear.lines, ...Object.fromEntries(roads.map((l) => [l.id, l])) } };
  const made = plan(at, clear.places[place.id], { ...town, at: [cx, cy] }).plan ?? alone.plan;
  let now = withPlace(at, made.place, made.streets);
  const around: Plan[] = [];
  const word = languageOf(String(full.wish?.vocabulary ?? ''), town.seed, Object.values(full.places).map((p) => p.name));
  sites.forEach((v, i) => {
    const id = `${town.id}.v${i}`;
    const wish: PlaceWish = { ...PLAIN_WISH, what: 'village', culture: town.culture, faith: town.faith };
    const name = place.settlement ? word(town.culture === 'auto' ? 'west' : town.culture, { ...place.settlement, seed: i, feature: undefined }) : makeName('town');
    const home: DrawnPlace = { ...wish, id, name, x: v.x - VILLAGE_SIDE / 2, y: v.y - VILLAGE_SIDE / 2, w: VILLAGE_SIDE, h: VILLAGE_SIDE, settled: [], buildings: [], plots: [] };
    const one = plan(now, home, { ...wish, id, at: [v.x, v.y], seed: town.seed + i + 1 }).plan;
    if (!one) return;
    around.push(one);
    now = withPlace(now, one.place, one.streets);
  });
  return { plan: { ...made, around, roads } };
}

self.onmessage = (e: MessageEvent<PlanAsk>) => {
  let answer: PlanAnswer = { id: e.data.id, plan: null };
  try {
    const { id, kind, doc, place, one } = e.data;
    const progress = e.data.preview ? (preview: StreetPlan) => (self as unknown as Worker).postMessage({ id, preview } satisfies PlanProgress) : undefined;
    if (kind === 'sites') answer = { id, plan: null, sites: sitesFor(doc, place, one) };
    else {
      const made = one.what === 'town' && one.villages ? country(doc, place, one) : plan(doc, place, one, progress);
      answer = { id, ...made, ...(kind === 'linked' && made.plan ? { plan: withLinks(doc, made.plan) } : {}) };
    }
  } catch (err) {
    answer.error = err instanceof Error ? (err.stack ?? err.message) : String(err);
  }
  (self as unknown as Worker).postMessage(answer);
};
