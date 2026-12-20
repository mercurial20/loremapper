import { track } from '../../analytics';
import { plotAt } from '../../editor/drawn/build';
import { changedAll, freePicks, movedThings, pickAll, withThing } from '../../editor/drawn/edit';
import { pickRegion } from '../../editor/drawn/region';
import { carriedMouth } from '../../editor/drawn/riverDraw';
import { catchRoad } from '../../editor/drawn/roadSnap';
import { enterPlace, framed, PLACE_MOST_M } from '../../editor/drawn/settle';
import { say } from '../../i18n/drawn';
import { nearestOn } from '../../model/drawn/lines';
import type { Region } from '../../model/drawn/regions';
import { withTributaries } from '../../model/drawn/riverSnap';
import { seenDoc } from '../../model/drawn/seen';
import type { Box, DrawnDoc, DrawnLine, Pt, Stamp } from '../../model/drawn/types';
import { HOUSES_FROM } from '../../render/drawn/mass';
import type { Grip, Stage } from '../../render/drawn/Stage';
import { picksOf, useDrawn, type HouseRef, type Pick } from '../../store/drawn';
import { snaps } from '../reach';
import { carry, houseAt, letGo, pressHouse, pressPlot } from './build';
import { inside, pickAt } from './pick';
import { CLICK_PX, type At, type Tool } from './tool';
import { useEditor } from '../../store/editorStore';

/*
 * Select on a drawn map, by the same rules as on a world's (see tools/selectTool.ts). A click picks
 * what is under it: a name, a drawing, a line, a house, a place, or the lake, sea, island or land
 * itself; a click on the one thing picked lets it go. What is picked is moved with a drag and
 * changed by its handles and points. A drag from empty ground, or with Ctrl or Cmd from anywhere,
 * frames what is to be picked; Shift adds to what is. The map itself is moved with the middle or
 * the right button, with Space, or with the Pan tool.
 */

const S = useDrawn.getState;
const mpp = () => S().mpp;

/** How near a line's point or a handle the pointer takes hold of it, css pixels. */
const HOLD_PX = 10;
/** A settlement larger than this on the screen is ground to work on, not a sign to take hold of. */
const TOWN_PX = 260;

type Hold =
  /** Things carried from where they were. `again`: the press was on the one thing picked. `one`: the thing pressed, of several. */
  | { by: 'things'; again: boolean; one: Pick | null }
  | { by: 'point'; line: string; at: number; into?: string }
  | { by: 'grip'; grip: Grip }
  | { by: 'built' }
  /** A frame, and what was picked before it; `bare`: let go without moving, it picks the ground itself, or lets `region` go, or picks `place`. */
  | { by: 'frame'; picks: Pick[]; houses: HouseRef[]; bare: boolean; region: Region | null; place: Pick | null };

let hold: Hold | null = null;
let from: At | null = null;
let was: DrawnDoc | null = null;
let moved = false;

const size = (v: { w: number; h: number }) => Math.max(v.w, v.h) / mpp();

/** The point of the one picked line that is under the pointer; -1: none. */
function pointUnder(a: At, st: Stage): number {
  const { doc } = S();
  const free = doc ? freePicks() : [];
  if (free.length !== 1 || picksOf(S()).length !== 1 || free[0].kind !== 'line') return -1;
  let best = -1;
  let d = HOLD_PX;
  doc!.lines[free[0].id].pts.forEach((p, i) => {
    const [x, y] = st.toScreen(...p);
    const q = Math.hypot(x - a.sx, y - a.sy);
    if (q < d) [d, best] = [q, i];
  });
  return best;
}

function gripUnder(a: At, st: Stage): Grip | null {
  const { doc } = S();
  const free = doc ? freePicks() : [];
  if (free.length !== 1 || picksOf(S()).length !== 1) return null;
  return st.grips(doc!, free[0]).find((g) => Math.hypot(g.at[0] - a.sx, g.at[1] - a.sy) < HOLD_PX) ?? null;
}

function withoutPoint(l: DrawnLine, i: number) {
  if (l.pts.length > (l.closed ? 3 : 2)) S().apply(say('Point'), (d) => withTributaries(d, withThing(d, 'line', { ...l, pts: l.pts.filter((_, k) => k !== i) }), new Set([l.id])));
}

const nothingBuilt = () => {
  const { build, setBuild } = S();
  if (build.picked.length || build.plot) setBuild({ picked: [], plot: null });
};

/** Near enough to see houses: the house under the pointer, or the plot, is picked and held. */
function pressBuilt(a: At, st: Stage): boolean {
  if (1 / mpp() < HOUSES_FROM) return false;
  // (a house right under the pointer comes before a road; one some pixels off does not)
  const over = pickAt(st, a, true);
  if (over && over.kind !== 'line') return false;
  const house = houseAt(a);
  if (house && !(over && Math.hypot(house.b.x - a.x, house.b.y - a.y) > Math.hypot(house.b.w, house.b.d) / 2)) {
    pressHouse(a, house);
    track('select_built', { what: 'building' });
  } else {
    const plot = over ? null : plotAt(a.x, a.y);
    if (!plot) return false;
    pressPlot(a, plot);
    track('select_built', { what: 'plot' });
  }
  S().set({ pick: null, group: null, region: null });
  return true;
}

/** A frame is begun; `add`: what it holds is picked beside what is. */
function frame(add: boolean, bare: boolean, place: Pick | null = null) {
  const { build, region } = S();
  hold = { by: 'frame', picks: add ? picksOf(S()) : [], houses: add ? build.picked : [], bare: bare && !add, region, place };
  if (add) return;
  S().set({ pick: null, group: null, region: null });
  nothingBuilt();
}

/** What stands within the frame is picked: the houses, where there are any; else the things of the map. */
function framedPicks(h: Hold & { by: 'frame' }, f: Box) {
  const { doc, setBuild, set } = S();
  if (!doc) return;
  const in_ = (x: number, y: number) => x >= f.x0 && x <= f.x1 && y >= f.y0 && y <= f.y1;
  const d = seenDoc(doc);
  if (1 / mpp() >= HOUSES_FROM) {
    const have = new Set(h.houses.map((r) => r.id));
    const houses = Object.values(d.places).flatMap((p) => p.buildings.filter((b) => in_(b.x, b.y) && !have.has(b.id)).map((b) => ({ place: p.id, id: b.id })));
    if (houses.length) {
      track('select_built', { what: 'frame' });
      set({ pick: null, group: null });
      return setBuild({ picked: [...h.houses, ...houses], plot: null });
    }
  }
  const all: Pick[] = [
    ...Object.values(d.stamps).flatMap((v): Pick[] => (in_(v.x, v.y) ? [{ kind: 'stamp', id: v.id }] : [])),
    ...Object.values(d.labels).flatMap((v): Pick[] => (d.view.labels && in_(v.x, v.y) ? [{ kind: 'label', id: v.id }] : [])),
    ...Object.values(d.places).flatMap((v): Pick[] => (in_(v.x + v.w / 2, v.y + v.h / 2) ? [{ kind: 'place', id: v.id }] : [])),
    ...Object.values(d.lines).flatMap((v): Pick[] => (!v.place && v.pts.every(([x, y]) => in_(x, y)) ? [{ kind: 'line', id: v.id }] : [])),
  ];
  pickAll([...h.picks, ...all.filter((p) => !h.picks.some((q) => q.id === p.id))]);
}

/** A handle is pulled: the thing grows with it, turns after it, or its frame is drawn out. */
function pull({ of, what, heart: [hx, hy] }: Grip, a: At, st: Stage) {
  const d0 = was!;
  if (of.kind === 'place') {
    const p = d0.places[of.id];
    const [cx, cy] = [what === 'nw' || what === 'sw' ? p.x + p.w : p.x, what === 'nw' || what === 'ne' ? p.y + p.h : p.y];
    const b: Box = { x0: Math.min(cx, a.x), y0: Math.min(cy, a.y), x1: Math.max(cx, a.x), y1: Math.max(cy, a.y) };
    if (b.x1 - b.x0 > PLACE_MOST_M || b.y1 - b.y0 > PLACE_MOST_M) return;
    return S().live((d) => withThing(d, 'place', framed(p, b)));
  }
  if (what === 'turn') {
    const rot = Math.atan2(a.sy - hy, a.sx - hx) + Math.PI / 2;
    // (with Shift by fifteen degrees; and upright is easily found again)
    const step = Math.PI / 12;
    const at = a.shift ? Math.round(rot / step) * step : Math.abs(Math.sin(rot)) < 0.05 && Math.cos(rot) > 0 ? 0 : rot;
    return S().live(() => changedAll(d0, [of], () => ({ rot: Math.atan2(Math.sin(at), Math.cos(at)) })));
  }
  const k = Math.hypot(a.sx - hx, a.sy - hy) / Math.max(4, Math.hypot(from!.sx - hx, from!.sy - hy));
  S().live(() => changedAll(d0, [of], (v) => ({ size: Math.max(st.cam.mpp * 3, (v as Stamp).size * k) })));
}

/** A line's point is carried: a road's is drawn to gates and roads, a river's mouth to water, as when they are drawn. */
function carryPoint(h: Hold & { by: 'point' }, a: At) {
  const l = was!.lines[h.line];
  const last = h.at === l.pts.length - 1;
  let magnet: Pt | null = null;
  if (l.kind === 'road' && snaps(useEditor.getState().snap.roads, a.alt)) magnet = catchRoad(a.x, a.y, l.id)?.at ?? null;
  else if (l.kind === 'river' && last) {
    const mouth = a.alt ? null : carriedMouth(l, a.x, a.y);
    magnet = mouth?.at ?? null;
    h.into = mouth?.into;
  }
  S().set({ magnet });
  const { into: _into, ...rest } = l;
  const next: DrawnLine = { ...(l.kind === 'river' && last ? { ...rest, ...(h.into ? { into: h.into } : {}) } : l), pts: l.pts.map((p, i): Pt => (i === h.at ? (magnet ?? [a.x, a.y]) : p)) };
  S().live(() => withTributaries(was!, withThing(was!, 'line', next), new Set([l.id])));
}

const CURSORS: Record<Grip['what'], string> = { size: 'nwse-resize', turn: 'grab', nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize' };

/** What is under the free pointer is marked, and over what can be taken hold of the pointer says so. */
function feel(a: At, st: Stage) {
  const { over, look, pick, set } = S();
  const grip = gripUnder(a, st);
  const point = grip ? -1 : pointUnder(a, st);
  const under = grip || point >= 0 ? null : pickAt(st, a);
  const mine = under && picksOf(S()).some((p) => p.id === under.id);
  const next = grip ? CURSORS[grip.what] : point >= 0 ? 'move' : mine && under!.id === pick?.id && under!.kind === 'label' ? 'move' : null;
  const to = under && !mine && !(under.kind === 'place' && size(S().doc!.places[under.id]) > TOWN_PX) ? under : null;
  if ((to?.id ?? null) !== (over?.id ?? null) || next !== look) set({ over: to, look: next });
}

export const select: Tool = {
  // (a finger drags only what is already picked, or with one of the tool's keys lit; from anywhere else it moves the map)
  holds(a, st) {
    if (a.shift || a.alt || a.ctrl) return true;
    if (gripUnder(a, st) || pointUnder(a, st) >= 0) return true;
    const { build } = S();
    if (build.picked.length || build.plot) {
      const house = houseAt(a);
      if (house && build.picked.some((r) => r.id === house.b.id)) return true;
      if (build.plot && plotAt(a.x, a.y)?.p.id === build.plot.id) return true;
    }
    const p = pickAt(st, a);
    return !!p && picksOf(S()).some((q) => q.id === p.id);
  },
  down(a, st) {
    const { doc } = S();
    from = a;
    was = doc;
    moved = false;
    hold = null;
    if (!doc) return;
    if (S().over) S().set({ over: null });
    const grip = gripUnder(a, st);
    if (grip) return void (hold = { by: 'grip', grip });
    const point = a.shift ? -1 : pointUnder(a, st);
    if (point >= 0) {
      const l = doc.lines[S().pick!.id];
      if (a.alt) return withoutPoint(l, point);
      return void (hold = { by: 'point', line: l.id, at: point, into: l.into });
    }
    if (a.ctrl) return frame(a.shift, false);
    if (pressBuilt(a, st)) return void (hold = { by: 'built' });
    const p = pickAt(st, a);
    // (empty ground, or a settlement come near, which is ground too)
    if (!p || (p.kind === 'place' && size(doc.places[p.id]) > TOWN_PX && !picksOf(S()).some((q) => q.id === p.id))) return frame(a.shift, true, p);
    const had = picksOf(S());
    const mine = had.some((q) => q.id === p.id);
    nothingBuilt();
    if (a.shift) {
      pickAll(mine ? had.filter((q) => q.id !== p.id) : [...had, p]);
      return;
    }
    if (!mine) pickAll([p]);
    hold = { by: 'things', again: mine && had.length === 1, one: mine && had.length > 1 ? p : null };
  },
  drag(a, st) {
    if (!from || !was || !hold) return;
    if (hold.by === 'built') return void carry(a);
    if (!moved && Math.hypot(a.sx - from.sx, a.sy - from.sy) < CLICK_PX) return;
    moved = true;
    if (hold.by === 'frame') return S().set({ frame: { x0: Math.min(a.x, from.x), y0: Math.min(a.y, from.y), x1: Math.max(a.x, from.x), y1: Math.max(a.y, from.y) } });
    if (hold.by === 'grip') return pull(hold.grip, a, st);
    if (hold.by === 'point') return carryPoint(hold, a);
    const free = freePicks();
    const [d0, dx, dy] = [was, a.x - from.x, a.y - from.y];
    if (free.length) S().live(() => withTributaries(d0, movedThings(d0, free, dx, dy), new Set(free.map((p) => p.id))));
  },
  up(a) {
    const h = hold;
    hold = null;
    from = null;
    if (S().magnet) S().set({ magnet: null });
    if (!h) return;
    if (h.by === 'built') return void letGo(true);
    if (h.by === 'frame') {
      const f = S().frame;
      S().set({ frame: null });
      if (f) return framedPicks(h, f);
      if (!h.bare) return;
      if (h.place) return pickAll([h.place]);
      // (the same lake or land once more: it is let go)
      const r = h.region;
      if (r && inside([a.x, a.y], r.rings[0]) && !r.rings.slice(1).some((q) => inside([a.x, a.y], q))) return;
      return pickRegion(a.x, a.y);
    }
    if (moved) return S().commit(h.by === 'grip' ? say('Size and turn') : say('Move'));
    // (a line may have a point wherever it is clicked: that lets it go as well)
    if (h.by === 'point' || (h.by === 'things' && h.again)) S().set({ pick: null, group: null });
    else if (h.by === 'things' && h.one) pickAll([h.one]);
  },
  hover: feel,
  leave: () => (S().over || S().look) && S().set({ over: null, look: null }),
  escape() {
    hold = null;
    if (S().frame) {
      S().set({ frame: null });
      return true;
    }
    if (S().region) {
      S().set({ region: null });
      return true;
    }
    const { build: h } = S();
    if (!h.picked.length && !h.plot) return false;
    nothingBuilt();
    return true;
  },
  /** On a line: a point more, or one less where there is one. On a place: in. */
  twice(a, st) {
    const { doc } = S();
    if (!doc || a.shift || a.ctrl) return;
    const under = pickAt(st, a);
    if (under?.kind === 'line') {
      pickAll([under]);
      const l = doc.lines[under.id];
      if (l.locked) return;
      const i = pointUnder(a, st);
      if (i >= 0) return withoutPoint(l, i);
      const n = nearestOn(l, a.x, a.y, 4 * mpp(), 10 * mpp());
      if (n) S().apply(say('Point'), (d) => withTributaries(d, withThing(d, 'line', { ...l, pts: [...l.pts.slice(0, n.i + 1), [a.x, a.y], ...l.pts.slice(n.i + 1)] }), new Set([l.id])));
      return;
    }
    if (under && under.kind !== 'place') return;
    const place = under ? doc.places[under.id] : Object.values(doc.places).find((p) => a.x >= p.x && a.x <= p.x + p.w && a.y >= p.y && a.y <= p.y + p.h && size(p) > 40);
    if (place && place.id !== S().inside) enterPlace(place.id, 'double_click');
  },
};
