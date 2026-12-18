import { track } from '../../analytics';
import { uid } from '../../core/math';
import { addBuilding, addPlot, buildingAt, buildingsNear, fittedPlot, mayStand, pickedBuildings, plotAt, refusalText, roadsNear, rowBeside, turnInHand, whyNot, withBuilt, withPatched, withPlot, type Picked } from '../../editor/drawn/build';
import { say } from '../../i18n/drawn';
import { nearestOnRoad, settleBeside, snapBeside, snapToRoad, type RoadLine } from '../../model/buildingRules';
import { isFenceGate, isGatehouse, isFenceRun, isWallJoint, kindOf, type Building } from '../../model/buildings';
import { FLAT } from '../../model/drawn/places';
import { planOf, type Plot } from '../../model/plots';
import { astrideRoad, cutWall, ontoWall, partedBy, setsInto } from '../../model/walls';
import { HOUSES_FROM } from '../../render/drawn/mass';
import { useDrawn, type HouseRef } from '../../store/drawn';
import { snaps } from '../reach';
import { CLICK_PX, type At, type Tool } from './tool';
import { endWall, fenceTakesHold, layingWall, wallInHand, wallTool } from './wall';
import { useEditor } from '../../store/editorStore';

/*
 * Building by hand on a drawn map, by the same hand a world's map has (see tools/buildingTool.ts).
 * One of three things is so: a building or a plot is in hand, its ghost follows the pointer and a
 * click sets it down; or some are picked, and are moved, turned and changed; or nothing, and a
 * click picks. A house is drawn to a road or a neighbour it comes near (Alt: it stands where it
 * is put); drawn out with the button held it is as long and turned as the stroke; with Shift a
 * row is built along the road; a tower or a gatehouse is set into a wall; a wall is laid from
 * corner to corner. Ctrl or Cmd and a stroke: a frame about what is to be picked.
 */

const S = useDrawn.getState;
const ROAD_REACH_M = 90;
/** Along a road a row is built no farther from the press than this, metres. */
const ROW_REACH_M = 450;

const ghost = (list: Building[] | null, ok = true) => {
  const { build, setBuild } = S();
  if (list?.length || build.ghost) setBuild({ ghost: list?.length ? { list, ok } : null });
};

/** A building as it would stand at a point: drawn to a wall, a road or a neighbour. `into`: the lengths of wall it would part. */
function settled(b: Building, a: At, fresh = true): { b: Building; road: RoadLine | null; into: Building[] } {
  const gate = isFenceGate(b);
  const on = gate ? useEditor.getState().snap.fences : useEditor.getState().snap.buildings;
  const { x, y } = a;
  if ((on && a.alt) || isFenceRun(b)) return { b, road: null, into: [] };
  const near = buildingsNear(x, y, 180);
  const free = (c: Building) => !whyNot(c);
  if (fresh && (gate || isWallJoint(b))) {
    const to = ontoWall(b, near, FLAT, x, y);
    if (to) return { b: to, road: null, into: partedBy(to, near, FLAT) };
  }
  const roads = roadsNear(x, y, ROAD_REACH_M);
  if (gate || isGatehouse(b)) {
    const to = astrideRoad(b, roads, FLAT, x, y);
    if (to) return { b: to, road: null, into: [] };
  }
  if (gate || on === a.alt) return { b, road: null, into: [] };
  const by = snapToRoad(b, roads, FLAT, x, y);
  const start = by ? (settleBeside(by.b, by.road, by.side, by.along, FLAT, free) ?? by.b) : b;
  const beside = snapBeside(start, near, FLAT, !by);
  return { b: beside && free(beside) ? beside : start, road: by?.road ?? null, into: [] };
}

const shaped = (x: number, y: number): Building => ({ id: 'ghost', x, y, ...S().build.shape });

// ------------------------------------------------------------------ picking and carrying

type Held = { kind: 'houses'; a: At; hit: Picked; group: Picked[]; mine: boolean; moved: boolean } | { kind: 'plot'; a: At; ref: HouseRef; p: Plot; mine: boolean; moved: boolean };
let held: Held | null = null;

const refOf = (p: Picked): HouseRef => ({ place: p.place, id: p.b.id });

export function pressHouse(a: At, hit: Picked) {
  const { build, setBuild } = S();
  const mine = build.picked.some((r) => r.id === hit.b.id);
  if (a.shift) {
    setBuild({ picked: mine ? build.picked.filter((r) => r.id !== hit.b.id) : [...build.picked, refOf(hit)], inHand: false, plot: null });
    held = null;
    return;
  }
  setBuild({ ...(mine ? {} : { picked: [refOf(hit)] }), plot: null, inHand: false });
  held = { kind: 'houses', a, hit, group: pickedBuildings(), mine, moved: false };
}

export function pressPlot(a: At, hit: { place: string; p: Plot }) {
  const mine = S().build.plot?.id === hit.p.id;
  S().setBuild({ plot: { place: hit.place, id: hit.p.id }, picked: [], plotInHand: false, inHand: false });
  held = { kind: 'plot', a, ref: { place: hit.place, id: hit.p.id }, p: hit.p, mine, moved: false };
}

/** What is held is carried: it stays where it last could stand. */
export function carry(a: At): boolean {
  if (!held) return false;
  if (!held.moved && Math.hypot(a.sx - held.a.sx, a.sy - held.a.sy) < CLICK_PX) return true;
  const dx = a.x - held.a.x;
  const dy = a.y - held.a.y;
  if (held.kind === 'plot') {
    const { ref, p } = held;
    const to = { ...p, x: p.x + dx, y: p.y + dy };
    const fit = snaps(useEditor.getState().snap.plots, a.alt) ? fittedPlot(to, p.id) : to;
    S().live((d) => withPlot(d, ref, { x: fit.x, y: fit.y, rot: fit.rot }));
  } else {
    const { group, hit } = held;
    const to = group.length === 1 ? [settled({ ...hit.b, x: hit.b.x + dx, y: hit.b.y + dy }, a, false).b] : group.map((p) => ({ ...p.b, x: p.b.x + dx, y: p.b.y + dy }));
    if (mayStand(to)) return true;
    S().live((d) => withPatched(d, group.map((p, i) => ({ ...refOf(p), patch: { x: to[i].x, y: to[i].y, rot: to[i].rot } }))));
  }
  held.moved = true;
  return true;
}

/** What was held is put down. `toggle`: a click on the one picked lets it go, as Select does. */
export function letGo(toggle = false): boolean {
  if (!held) return false;
  const h = held;
  held = null;
  if (h.moved) {
    S().commit(say('Move'));
    if (h.kind === 'houses' && h.group.length > 1) track('building_edit', { action: 'group_move' });
  }
  // (a click on one of several: it alone stays picked)
  else if (h.kind === 'houses' && h.mine && h.group.length > 1) S().setBuild({ picked: [refOf(h.hit)] });
  else if (toggle && h.mine) S().setBuild({ picked: [], plot: null });
  return true;
}

/** The building a click would pick: under the pointer, or a few pixels from it. */
export const houseAt = (a: At) => buildingAt(a.x, a.y) ?? buildingAt(a.x, a.y, 4 * S().mpp);

// ------------------------------------------------------------------ the tool

let press: { a: At; act: 'draw' | 'row' | 'net'; here?: ReturnType<typeof settled>; began?: number; kept?: HouseRef[] } | null = null;
let drawn: Building | null = null;
let row: Building[] | null = null;

const pickAt = (a: At) => {
  const hit = houseAt(a);
  // (a tower in hand over a wall is set into it, not picked up)
  return hit && !a.alt && S().build.inHand && setsInto(S().build.shape, hit.b) ? null : hit;
};
const laysWall = (a: At) => {
  if (!wallInHand()) return false;
  const hit = houseAt(a);
  return !hit || layingWall() || (isFenceRun(S().build.shape) ? fenceTakesHold(a) : isWallJoint(hit.b));
};

/** The plot in hand as it would lie at the pointer. */
const plotInHand = (a: At) => {
  const p = { x: a.x, y: a.y, ...S().build.plotShape };
  return snaps(useEditor.getState().snap.plots, a.alt) ? fittedPlot(p) : p;
};

function setDown(b: Building, into: Building[]) {
  const { notify, apply } = S();
  const no = whyNot(b, [], undefined, new Set(into.map((w) => w.id)));
  if (no) return notify(refusalText(no, b), 'error');
  if (isFenceGate(b)) track('building_edit', { action: 'gate' });
  if (into.length) {
    if (!isFenceGate(b)) track('building_edit', { action: 'joint' });
    const joint = { ...b, id: uid('bld-') };
    apply(say('Building'), (d) => withBuilt(d, [joint, ...into.flatMap((w) => cutWall(w, joint, FLAT, () => uid('bld-')))], [], new Set(into.map((w) => w.id))));
    return;
  }
  const { id: _id, x, y, ...shape } = b;
  addBuilding({ x, y }, shape);
}

export const build: Tool = {
  down(a) {
    const { build: h, mpp, notify, setBuild } = S();
    press = null;
    drawn = null;
    row = null;
    if (a.ctrl) {
      ghost(null);
      press = { a, act: 'net', kept: a.shift ? h.picked : [] };
      return;
    }
    if (h.mode === 'plots') {
      const hit = a.alt && h.plotInHand && !h.plot ? null : plotAt(a.x, a.y);
      // (with a plot in hand a garden may be laid on a field: the field is picked only when nothing is in hand)
      if (hit && !(h.plotInHand && hit.p.use === 'strip' && h.plotShape.use !== 'strip')) return pressPlot(a, hit);
      if (h.plot) return setBuild({ plot: null });
      if (h.plotInHand) {
        const { x, y, ...shape } = plotInHand(a);
        addPlot({ x, y }, shape);
        track('building_edit', { action: 'plot' });
      }
      return;
    }
    if (h.inHand && 1 / mpp < HOUSES_FROM * 0.6) return notify(say('Come nearer to build: from here a house is smaller than a point.'), 'error');
    if (laysWall(a)) return wallTool.down(a, null!);
    const hit = pickAt(a);
    if (hit) {
      ghost(null);
      return pressHouse(a, hit);
    }
    if (h.picked.length) return setBuild({ picked: [] });
    if (!h.inHand) return;
    const here = settled(shaped(a.x, a.y), a);
    if (a.shift && here.road) {
      const road = roadsNear(a.x, a.y, ROW_REACH_M).find((r) => r.id === here.road!.id && (nearestOnRoad(r, FLAT, a.x, a.y)?.d ?? 1e9) < 60);
      if (road) press = { a, act: 'row', here: { ...here, road }, began: nearestOnRoad(road, FLAT, a.x, a.y)!.along };
    }
    press ??= { a, act: 'draw', here };
  },
  drag(a) {
    if (wallInHand() && !press && !held) return wallTool.drag(a, null!);
    if (carry(a) || !press) return;
    const from = press.a;
    if (!drawn && !row && !S().build.net && Math.hypot(a.sx - from.sx, a.sy - from.sy) < CLICK_PX) return;
    if (press.act === 'net') return S().setBuild({ net: { x0: Math.min(a.x, from.x), y0: Math.min(a.y, from.y), x1: Math.max(a.x, from.x), y1: Math.max(a.y, from.y) } });
    if (press.act === 'row') {
      const now = nearestOnRoad(press.here!.road!, FLAT, a.x, a.y);
      if (!now) return;
      row = rowBeside(press.here!.road!, S().build.shape, { from: Math.min(press.began!, now.along), to: Math.max(press.began!, now.along), side: now.side });
      return ghost(row);
    }
    drawn = { ...shaped((from.x + a.x) / 2, (from.y + a.y) / 2), w: Math.max(2, Math.hypot(a.x - from.x, a.y - from.y)), rot: Math.atan2(a.y - from.y, a.x - from.x) };
    ghost([drawn], !whyNot(drawn));
  },
  up(a) {
    if (letGo()) return;
    if (!press) return wallInHand() ? wallTool.up(a, null!) : undefined;
    const p = press;
    press = null;
    const { build: h, doc, setBuild, notify, apply } = S();
    if (p.act === 'net') {
      const n = h.net;
      setBuild({ net: null });
      if (!n || !doc) return;
      const have = new Set(p.kept!.map((r) => r.id));
      const in_ = Object.values(doc.places).flatMap((q) => q.buildings.filter((b) => b.x >= n.x0 && b.x <= n.x1 && b.y >= n.y0 && b.y <= n.y1 && !have.has(b.id)).map((b) => ({ place: q.id, id: b.id })));
      if (in_.length > 1) track('building_edit', { action: 'frame' });
      return setBuild({ picked: [...p.kept!, ...in_], plot: null, inHand: false, mode: 'houses' });
    }
    ghost(null);
    if (p.act === 'row') {
      const list = row ?? rowBeside(p.here!.road!, h.shape);
      if (!list.length) return notify(say('There is no room for houses along this road.'), 'error');
      track('building_edit', { action: 'row' });
      apply(say('A row of houses'), (d) => withBuilt(d, list.map((b) => ({ ...b, id: uid('bld-') }))));
      return notify(say('{n} houses are set along the road.', { n: list.length }));
    }
    setDown(drawn ?? p.here!.b, drawn ? [] : p.here!.into);
    if (drawn) setBuild({ shape: { ...h.shape, w: drawn.w, rot: drawn.rot } });
  },
  hover(a) {
    const { build: h } = S();
    if (h.mode === 'plots') return ghost(h.plotInHand && !h.plot ? [planOf({ id: 'ghost', ...plotInHand(a) })] : null);
    if (laysWall(a)) return wallTool.hover(a, null!);
    if (!h.inHand || h.picked.length || pickAt(a)) return ghost(null);
    const to = settled(shaped(a.x, a.y), a);
    ghost([to.b], !whyNot(to.b, [], undefined, new Set(to.into.map((w) => w.id))));
  },
  leave: () => ghost(null),
  wheel(delta) {
    turned += delta;
    const steps = Math.trunc(turned / 40);
    if (steps) {
      turned -= steps * 40;
      turnInHand(steps * ((5 * Math.PI) / 180));
    }
    return true;
  },
  finish: () => void endWall(),
  escape() {
    const { build: h, setBuild } = S();
    press = null;
    drawn = null;
    row = null;
    // (what is in hand is put down at once, a wall being laid with it: the next click sets nothing)
    const laying = endWall();
    if (!laying && !h.picked.length && !h.plot && !h.inHand && !h.plotInHand) return false;
    setBuild({ inHand: false, plotInHand: false, picked: [], plot: null, ghost: null, net: null });
    return true;
  },
};
let turned = 0;

/** A kind of the pack taken in hand: it is set down with its own shape. */
export function takeKind(id: string) {
  const { build: h, setBuild } = S();
  const k = kindOf(id);
  if (!k) return;
  endWall();
  setBuild({ mode: 'houses', shape: { ...h.shape, ...k.shape, figure: k.shape.figure, kind: id === 'house' ? undefined : id }, picked: [], plot: null, inHand: true });
}
