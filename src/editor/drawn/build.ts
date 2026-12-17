import { track } from '../../analytics';
import { uid } from '../../core/math';
import { say } from '../../i18n/drawn';
import { GAP_M, HAND_GAP_M, refusal, rowAlong, runOf, type Refusal, type RoadLine } from '../../model/buildingRules';
import { BUILDING_MAX_M, corners, eavesM, fitShape, holds, isFence, isWall, roundTurn, type Building, type BuildingShape } from '../../model/buildings';
import { groundField, readField, type Lattice } from '../../model/drawn/fields';
import { FLAT, placeAt, roadsIn } from '../../model/drawn/places';
import { PLAIN_WISH, type Box, type DrawnDoc, type DrawnPlace } from '../../model/drawn/types';
import { planOf, type Plot } from '../../model/plots';
import { snapPlot, type Beside, type Plan } from '../../model/plotSnap';
import { useDrawn, type HouseRef, type PlotShape } from '../../store/drawn';
import { makeName } from '../generation/placeNames';

/*
 * Houses, walls and plots of a drawn map set down and changed by hand. What may stand where is
 * told by the rules the world's maps have (model/buildingRules.ts), with level ground. A house
 * belongs to the settlement whose frame it stands in; where there is none, one is made about it.
 */

const S = useDrawn.getState;
const about = (x: number, y: number, r: number): Box => ({ x0: x - r, y0: y - r, x1: x + r, y1: y + r });

// ------------------------------------------------------------------ what is there

/** The buildings whose middles lie within so many metres of a point. */
export function buildingsNear(x: number, y: number, reach: number, d: DrawnDoc | null = S().doc): Building[] {
  const out: Building[] = [];
  for (const id in d?.places) {
    const p = d!.places[id];
    if (p.x > x + reach || p.y > y + reach || p.x + p.w < x - reach || p.y + p.h < y - reach) continue;
    for (const b of p.buildings) if (Math.abs(b.x - x) < reach && Math.abs(b.y - y) < reach) out.push(b);
  }
  return out;
}

/** The plots any of which may come within so many metres of a point. */
export function plotsNear(x: number, y: number, reach: number, d: DrawnDoc | null = S().doc): Plot[] {
  const out: Plot[] = [];
  for (const id in d?.places) {
    const p = d!.places[id];
    if (p.x > x + reach + 400 || p.y > y + reach + 400 || p.x + p.w < x - reach - 400 || p.y + p.h < y - reach - 400) continue;
    for (const q of p.plots) if (Math.hypot(q.x - x, q.y - y) < reach + Math.hypot(q.w, q.d) / 2) out.push(q);
  }
  return out;
}

/** The roads within so many metres of a point, as buildings see them. */
export const roadsNear = (x: number, y: number, reach: number): RoadLine[] => (S().doc ? roadsIn(S().doc!, about(x, y, reach)) : []);

const WET_M = 160;
const WET_STEP = 2;
let wetness: { ground: DrawnDoc['ground']; lines: DrawnDoc['lines']; g: Lattice; f: Float32Array } | null = null;
/** Is there water at a point? Told from a patch of the map about the last point asked of. */
export function wetAt(x: number, y: number): boolean {
  const { doc } = S();
  if (!doc) return false;
  const { g } = wetness ?? {};
  if (!wetness || !g || wetness.ground !== doc.ground || wetness.lines !== doc.lines || x < g.x0 + 4 || y < g.y0 + 4 || x > g.x0 + (g.nx - 3) * WET_STEP || y > g.y0 + (g.ny - 3) * WET_STEP) {
    const n = Math.ceil((2 * WET_M) / WET_STEP) + 1;
    const at: Lattice = { x0: x - WET_M, y0: y - WET_M, step: WET_STEP, nx: n, ny: n };
    wetness = { ground: doc.ground, lines: doc.lines, g: at, f: groundField(doc, at, { reach: 8, riverFrom: 1 }) };
  }
  return readField(wetness.f, wetness.g, x, y) < 0;
}

const reachOf = (b: Building) => (Math.hypot(b.w, b.d) + BUILDING_MAX_M * Math.SQRT2) / 2 + 2;

/** Why a building may not stand as it is; null: it may. `more`: those set down with it; `but`: those not in its way. */
export function whyNot(b: Building, more: Building[] = [], gap = HAND_GAP_M, but?: ReadonlySet<string>): Refusal | null {
  const others = buildingsNear(b.x, b.y, reachOf(b)).filter((o) => !but?.has(o.id));
  const reach = Math.hypot(b.w, b.d) / 2 + 40;
  return refusal(b, FLAT, more.length ? [...others, ...more] : others, roadsNear(b.x, b.y, reach), () => 0, wetAt, gap);
}

export function refusalText(r: Refusal, b?: Building): string {
  if (r === 'water') return say('A building does not stand in water.');
  if (b && isFence(b)) return r === 'road' ? say('A fence does not cross a road: set a gate on the road and lay the fence up to it.') : say('A fence does not stand in water.');
  if (r === 'road') return b && isWall(b) ? say('A wall does not cross a road: set a gatehouse on the road and build the wall up to it.') : say('A building does not stand on a road.');
  return say('Another building stands here.');
}

/** The building a point of the picture is on: houses are drawn standing up, so one is found by its roof too. */
export function buildingAt(x: number, y: number, pad = 0): { place: string; b: Building } | null {
  const { doc } = S();
  if (!doc) return null;
  const rise = 0.25 + 0.75 * doc.view.tilt;
  let best: { place: string; b: Building } | null = null;
  for (const id in doc.places) {
    const p = doc.places[id];
    if (x < p.x - 60 || y < p.y - 90 || x > p.x + p.w + 60 || y > p.y + p.h + 60) continue;
    for (const b of p.buildings) {
      if (Math.abs(b.x - x) > BUILDING_MAX_M || Math.abs(b.y - y) > BUILDING_MAX_M || (best && b.y < best.b.y)) continue;
      const up = (eavesM(b) + Math.min(b.w, b.d) * 0.3) * rise;
      if ([0, 0.34, 0.67, 1].some((k) => holds(b, FLAT, x, y + up * k, pad))) best = { place: id, b };
    }
  }
  return best;
}

/** The plot under a point: the smallest there, so a garden is found on the field it lies in. */
export function plotAt(x: number, y: number): { place: string; p: Plot } | null {
  const { doc } = S();
  let best: { place: string; p: Plot } | null = null;
  for (const id in doc?.places) {
    const p = doc!.places[id];
    if (x < p.x || y < p.y || x > p.x + p.w || y > p.y + p.h) continue;
    for (const q of p.plots) if ((!best || q.w * q.d < best.p.w * best.p.d) && holds(planOf(q), FLAT, x, y)) best = { place: id, p: q };
  }
  return best;
}

/** A plot as it would lie at its place: against the plots, the houses and the roads it comes near (see model/plotSnap.ts). `but`: the plot that is being moved. */
export function fittedPlot<T extends Plan>(plot: T, but?: string): T {
  const { doc, mpp } = S();
  if (!doc) return plot;
  const reach = Math.min(8, Math.max(1.5, 12 * mpp));
  const far = Math.hypot(plot.w, plot.d) / 2 + reach;
  const houses = buildingsNear(plot.x, plot.y, far + BUILDING_MAX_M / 2, doc).filter((b) => !isWall(b) && !isFence(b));
  const beside: Beside[] = [...houses.map((b) => ({ x: b.x, y: b.y, w: b.w, d: b.d, rot: b.rot, stands: true })), ...plotsNear(plot.x, plot.y, far, doc).filter((q) => q.id !== but)];
  return snapPlot(plot, beside, roadsNear(plot.x, plot.y, far + 20), FLAT, reach);
}

// ------------------------------------------------------------------ setting down, changing, taking away

/** A settlement made by hand reaches so far about its first house, and takes in what is set so near its frame, metres. */
const NEW_M = 300;
const NEAR_M = 250;

/** The settlement a thing at a point is of: the one whose frame it lies in, or the nearest one, its frame made wider; or a new one. */
function homeOf(d: DrawnDoc, x: number, y: number, r: number): DrawnPlace {
  const in_ = placeAt(d, x, y);
  if (in_) return in_;
  let near: { p: DrawnPlace; far: number } | null = null;
  for (const id in d.places) {
    const p = d.places[id];
    const far = Math.hypot(Math.max(0, p.x - x, x - p.x - p.w), Math.max(0, p.y - y, y - p.y - p.h));
    if (far < NEAR_M && (!near || far < near.far)) near = { p, far };
  }
  if (near) {
    const { p } = near;
    const x0 = Math.min(p.x, x - r - 40);
    const y0 = Math.min(p.y, y - r - 40);
    return { ...p, x: x0, y: y0, w: Math.max(p.x + p.w, x + r + 40) - x0, h: Math.max(p.y + p.h, y + r + 40) - y0 };
  }
  return { ...PLAIN_WISH, what: 'village', id: uid('p-'), name: makeName('town'), settled: [], x: x - NEW_M, y: y - NEW_M, w: 2 * NEW_M, h: 2 * NEW_M, buildings: [], plots: [] };
}

/** A map with buildings and plots set down, each in its settlement, and others taken away. */
export function withBuilt(d: DrawnDoc, add: Building[], plots: Plot[] = [], gone: ReadonlySet<string> = new Set()): DrawnDoc {
  const places = { ...d.places };
  if (gone.size)
    for (const id in places) {
      const p = places[id];
      if (p.buildings.some((b) => gone.has(b.id))) places[id] = { ...p, buildings: p.buildings.filter((b) => !gone.has(b.id)), plots: p.plots.filter((q) => !q.house || !gone.has(q.house)) };
    }
  const out = { ...d, places };
  const put = <K extends 'buildings' | 'plots'>(key: K, list: DrawnPlace[K]) => {
    for (const v of list) {
      const p = homeOf(out, v.x, v.y, Math.hypot(v.w, v.d) / 2);
      places[p.id] = { ...p, [key]: [...p[key], v] };
    }
  };
  put('buildings', add);
  put('plots', plots);
  return out;
}

export function addBuilding(at: { x: number; y: number }, shape: BuildingShape): string {
  const id = uid('bld-');
  S().apply(say('Building'), (d) => withBuilt(d, [{ id, x: at.x, y: at.y, ...fitShape(shape) }]));
  return id;
}

export type Patch = HouseRef & { patch: Partial<Omit<Building, 'id'>> };

/** A map with buildings changed. One moved or turned takes the plots that are its own with it. */
export function withPatched(d: DrawnDoc, patches: Patch[]): DrawnDoc {
  const places = { ...d.places };
  for (const id of new Set(patches.map((p) => p.place))) {
    const p = places[id];
    if (!p) continue;
    const of = new Map(patches.filter((q) => q.place === id).map((q) => [q.id, q.patch]));
    const went = new Map<string, { from: Building; to: Building }>();
    const buildings = p.buildings.map((b) => {
      const patch = of.get(b.id);
      if (!patch) return b;
      const next = { ...b, ...patch };
      const to: Building = { ...next, ...fitShape(next) };
      if (to.x !== b.x || to.y !== b.y || to.rot !== b.rot) went.set(b.id, { from: b, to });
      return to;
    });
    const plots = !went.size
      ? p.plots
      : p.plots.map((q) => {
          const w = q.house ? went.get(q.house) : undefined;
          if (!w) return q;
          const turn = w.to.rot - w.from.rot;
          const [c, n] = [Math.cos(turn), Math.sin(turn)];
          const [x, y] = [q.x - w.from.x, q.y - w.from.y];
          return { ...q, x: w.to.x + x * c - y * n, y: w.to.y + x * n + y * c, rot: q.rot + turn };
        });
    places[id] = { ...p, buildings, plots };
  }
  return { ...d, places };
}

// ------------------------------------------------------------------ what is picked

export interface Picked {
  place: string;
  b: Building;
}
const refOf = (p: Picked): HouseRef => ({ place: p.place, id: p.b.id });
const keyOf = (list: Picked[], what: string) => `pick-${list[0]?.b.id}-${list.length}-${what}`;

export function pickedBuildings(): Picked[] {
  const { doc, build } = S();
  const out: Picked[] = [];
  for (const id of new Set(build.picked.map((r) => r.place))) {
    const want = new Set(build.picked.filter((r) => r.place === id).map((r) => r.id));
    for (const b of doc?.places[id]?.buildings ?? []) if (want.has(b.id)) out.push({ place: id, b });
  }
  // (the first picked stays the first: its shape is the one shown)
  const at = new Map(build.picked.map((r, i) => [r.id, i]));
  return out.sort((a, b) => at.get(a.b.id)! - at.get(b.b.id)!);
}

export function pickedPlot(): { place: string; p: Plot } | null {
  const { doc, build } = S();
  const p = build.plot && doc?.places[build.plot.place]?.plots.find((q) => q.id === build.plot!.id);
  return build.plot && p ? { place: build.plot.place, p } : null;
}

export function patchPicked(patch: Partial<Omit<Building, 'id'>>, key: string) {
  const list = pickedBuildings();
  S().apply(say('Building'), (d) => withPatched(d, list.map((p) => ({ ...refOf(p), patch }))), keyOf(list, key));
}

/** Why buildings moved together may not stand where they are put; null: they may. */
export function mayStand(list: Building[], but: ReadonlySet<string> = new Set(list.map((b) => b.id))): Refusal | null {
  for (const b of list) {
    const no = whyNot(b, [], undefined, but);
    if (no) return no;
  }
  return null;
}

export function patchPlot(ref: HouseRef, patch: Partial<Omit<Plot, 'id'>>, key?: string) {
  S().apply(say('Plot'), (d) => withPlot(d, ref, patch), key);
}
export function withPlot(d: DrawnDoc, ref: HouseRef, patch: Partial<Omit<Plot, 'id'>>): DrawnDoc {
  const p = d.places[ref.place];
  return p ? { ...d, places: { ...d.places, [p.id]: { ...p, plots: p.plots.map((q) => (q.id === ref.id ? { ...q, ...patch } : q)) } } } : d;
}

export function addPlot(at: { x: number; y: number }, shape: PlotShape) {
  S().apply(say('Plot'), (d) => withBuilt(d, [], [{ id: uid('plot-'), x: at.x, y: at.y, ...shape }]));
}

/** Takes away the buildings picked, their own plots with them, or the plot picked. True: something was. */
export function removeBuilt(): boolean {
  const { build, apply, setBuild } = S();
  if (build.picked.length) {
    const gone = new Set(build.picked.map((r) => r.id));
    if (gone.size > 1) track('building_edit', { action: 'group_remove' });
    apply(say('Delete'), (d) => withBuilt(d, [], [], gone));
  } else if (build.plot) {
    const { place, id } = build.plot;
    apply(say('Delete'), (d) => (d.places[place] ? { ...d, places: { ...d.places, [place]: { ...d.places[place], plots: d.places[place].plots.filter((q) => q.id !== id) } } } : d));
  } else return false;
  setBuild({ picked: [], plot: null });
  return true;
}

/** Turns what is picked, or with nothing picked what is in hand. */
export function turnInHand(by: number) {
  const { build, setBuild, apply } = S();
  if (build.plot || (build.mode === 'plots' && !build.picked.length)) {
    const mine = pickedPlot();
    const rot = roundTurn((mine?.p.rot ?? build.plotShape.rot) + by);
    if (mine) patchPlot(build.plot!, { rot }, `plot-${mine.p.id}-rot`);
    else setBuild({ plotShape: { ...build.plotShape, rot } });
    return;
  }
  const list = pickedBuildings();
  if (!list.length) return setBuild({ shape: { ...build.shape, rot: roundTurn(build.shape.rot + by) } });
  if (list.length === 1) return patchPicked({ rot: roundTurn(list[0].b.rot + by) }, 'rot');
  // (several: as one about their middle, if they may stand so)
  const xs = list.map((p) => p.b.x);
  const ys = list.map((p) => p.b.y);
  const [cx, cy] = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  const [c, n] = [Math.cos(by), Math.sin(by)];
  const to = list.map(({ b }) => ({ ...b, x: cx + (b.x - cx) * c - (b.y - cy) * n, y: cy + (b.x - cx) * n + (b.y - cy) * c, rot: roundTurn(b.rot + by) }));
  if (!mayStand(to)) apply(say('Move'), (d) => withPatched(d, to.map((b, i) => ({ ...refOf(list[i]), patch: { x: b.x, y: b.y, rot: b.rot } }))), keyOf(list, 'turn'));
}

/** Moves what is picked by so many metres, if it may stand there. */
export function nudge(dx: number, dy: number): boolean {
  const plot = pickedPlot();
  if (plot) {
    patchPlot({ place: plot.place, id: plot.p.id }, { x: plot.p.x + dx, y: plot.p.y + dy }, `plot-${plot.p.id}-nudge`);
    return true;
  }
  const list = pickedBuildings();
  if (!list.length) return false;
  const to = list.map(({ b }) => ({ ...b, x: b.x + dx, y: b.y + dy }));
  if (!mayStand(to)) S().apply(say('Move'), (d) => withPatched(d, to.map((b, i) => ({ ...refOf(list[i]), patch: { x: b.x, y: b.y } }))), keyOf(list, 'nudge'));
  return true;
}

/** Copies of what is picked beside it, with their plots, on the first side where there is room; the copies are picked. */
export function duplicateBuilt(): boolean {
  const list = pickedBuildings();
  const { doc, apply, setBuild, notify } = S();
  if (!list.length || !doc) return false;
  const all = list.flatMap((p) => corners(p.b, FLAT));
  const xs = all.map((p) => p[0]);
  const ys = all.map((p) => p[1]);
  const w = Math.max(...xs) - Math.min(...xs) + 2;
  const h = Math.max(...ys) - Math.min(...ys) + 2;
  for (const [dx, dy] of [[w, 0], [0, h], [-w, 0], [0, -h]]) {
    const ids = new Map(list.map((p) => [p.b.id, uid('bld-')]));
    const copies = list.map(({ b }): Building => ({ ...b, id: ids.get(b.id)!, x: b.x + dx, y: b.y + dy }));
    if (mayStand(copies, new Set())) continue;
    const plots = [...new Set(list.map((p) => p.place))].flatMap((id) => doc.places[id].plots.filter((q) => q.house && ids.has(q.house)).map((q): Plot => ({ ...q, id: uid('plot-'), house: ids.get(q.house!)!, x: q.x + dx, y: q.y + dy })));
    track('building_edit', { action: 'duplicate' });
    apply(say('Duplicate'), (d) => withBuilt(d, copies, plots));
    const now = S().doc!;
    setBuild({ picked: copies.map((b) => ({ place: placeAt(now, b.x, b.y)?.id ?? list[0].place, id: b.id })) });
    return true;
  }
  notify(say('There is no room beside it for a copy.'), 'error');
  return true;
}

/** The row a stretch of road would be built along with: told from the road and the shape alone, so it is shown as it will be. */
export function rowBeside(road: RoadLine, shape: BuildingShape, stretch?: { from: number; to: number; side: 1 | -1 }): Building[] {
  const free = (b: Building, set: Building[]) => !whyNot(b, set, GAP_M);
  let n = 0;
  const id = () => `row-${n++}`;
  return stretch ? rowAlong(road, shape, FLAT, runOf(road.id), id, free, stretch.from, stretch.to, undefined, undefined, undefined, undefined, [stretch.side]) : rowAlong(road, shape, FLAT, runOf(road.id), id, free);
}
