import { WALL_KIND, holds, isWall, isWallJoint, kindOf, toPlan, toWorld, type Building, type BuildingShape, type Scale } from './buildings';
import { nearestOnRoad, type RoadLine } from './buildingRules';

/*
 * A wall built by hand. A town's wall is lengths of wall between towers, with a gatehouse where
 * a road goes through (see town.ts, which plans one); here are the rules by which one is laid
 * from corner to corner with the pointer: where a length begins and ends, what it is joined to,
 * and what becomes of a wall into which a tower or a gatehouse is set.
 */

/** No length of wall is longer than this, metres (a longer run is laid in several), nor is one laid shorter than the least. */
export const WALL_PIECE_M = 70;
export const WALL_SHORTEST_M = 4;
/** How near a tower, a gatehouse or a wall's end the pointer must be for a wall to be joined to it, metres. */
export const WALL_REACH_M = 6;
/** How near a road a gatehouse is drawn onto it, metres from the road's edge. */
export const GATE_REACH_M = 12;

/** A point of the world, in its cells. */
type Pt = [number, number];

/** Where a length of wall begins or ends: a point, and what stands there to join it to (a tower or a gatehouse, or the bare end of another length); neither: open ground. */
export interface WallAnchor {
  x: number;
  y: number;
  joint: Building | null;
  end: Building | null;
}

/** The two ends of a length of wall. */
export function wallEnds(b: Building, s: Scale): [Pt, Pt] {
  return [toWorld(b, s, -b.w / 2, 0), toWorld(b, s, b.w / 2, 0)];
}

/** How far from a joint's middle a wall running a way from it (radians) begins: where the joint's plan ends that way, so the wall stands against it and not into it. */
export function stopOf(joint: Building, dir: number): number {
  if (joint.figure === 'round') return Math.max(joint.w, joint.d) / 2;
  const a = dir - joint.rot;
  return (joint.w / 2) * Math.abs(Math.cos(a)) + (joint.d / 2) * Math.abs(Math.sin(a));
}

/**
 * The anchor at a point: the tower or gatehouse the point is on or within a couple of metres of
 * (the nearest, its middle the anchor); else the end of a length of wall within reach; else the
 * point itself, on open ground.
 */
export function anchorAt(x: number, y: number, buildings: Iterable<Building>, s: Scale, reach = WALL_REACH_M): WallAnchor {
  const far = (px: number, py: number) => Math.hypot((px - x) * s.mx, (py - y) * s.my);
  let joint: Building | null = null;
  let end: { wall: Building; at: Pt } | null = null;
  for (const b of buildings) {
    if (isWallJoint(b)) {
      if ((holds(b, s, x, y, 2) || far(b.x, b.y) <= reach) && (!joint || far(b.x, b.y) < far(joint.x, joint.y))) joint = b;
    } else if (isWall(b)) {
      for (const at of wallEnds(b, s)) if (far(...at) <= reach && (!end || far(...at) < far(...end.at))) end = { wall: b, at };
    }
  }
  if (joint) return { x: joint.x, y: joint.y, joint, end: null };
  if (end) return { x: end.at[0], y: end.at[1], joint: null, end: end.wall };
  return { x, y, joint: null, end: null };
}

/**
 * The lengths of wall from one point to another, of the given shape: `stops`: how far from each
 * point the wall begins and ends, metres (less than none: it runs past the point). None, where
 * less than the least length is left between them.
 */
export function wallBetween(a: { x: number; y: number }, b: { x: number; y: number }, s: Scale, shape: BuildingShape, newId: () => string, stops: [number, number] = [0, 0]): Building[] {
  const dx = (b.x - a.x) * s.mx;
  const dy = (b.y - a.y) * s.my;
  const len = Math.hypot(dx, dy);
  const from = stops[0];
  const to = len - stops[1];
  if (len < 1e-6 || to - from < WALL_SHORTEST_M) return [];
  const pieces = Math.ceil((to - from) / WALL_PIECE_M);
  const out: Building[] = [];
  for (let p = 0; p < pieces; p++) {
    const at = from + ((to - from) * (p + 0.5)) / pieces;
    out.push({ id: newId(), x: a.x + ((dx / len) * at) / s.mx, y: a.y + ((dy / len) * at) / s.my, ...shape, kind: WALL_KIND, w: (to - from) / pieces, rot: Math.atan2(dy, dx) });
  }
  return out;
}

/**
 * A wall laid on from one anchor to the next, as the pointer lays it corner by corner: the
 * lengths of wall between them and, with `towers`, a tower at either that is on open ground (a
 * square one and a round one in turn, by `index`: how many corners the wall has had). The wall
 * stands against a tower or a gatehouse at its end, and runs half its breadth past the bare end
 * of another length, so the corner is whole. `next`: the anchor the wall goes on from. Null:
 * the two are too near each other for any wall.
 */
export function wallStep(a: WallAnchor, b: WallAnchor, s: Scale, shape: BuildingShape, towers: boolean, index: number, newId: () => string): { made: Building[]; next: WallAnchor } | null {
  const dir = Math.atan2((b.y - a.y) * s.my, (b.x - a.x) * s.mx);
  if (Math.hypot((b.x - a.x) * s.mx, (b.y - a.y) * s.my) < WALL_SHORTEST_M) return null;
  const tower = (at: WallAnchor, n: number): Building | null => {
    if (!towers || at.joint || at.end) return null;
    const kind = n % 2 ? 'roundtower' : 'tower';
    return { id: newId(), x: at.x, y: at.y, ...kindOf(kind)!.shape, kind, rot: dir, cover: shape.cover, ...(shape.tone !== undefined ? { tone: shape.tone } : {}) };
  };
  const first = tower(a, index);
  const last = tower(b, index + 1);
  const stop = (at: WallAnchor, mine: Building | null) => {
    const joint = mine ?? at.joint;
    return joint ? stopOf(joint, dir) : at.end ? -shape.d / 2 : 0;
  };
  const walls = wallBetween(a, b, s, shape, newId, [stop(a, first), stop(b, last)]);
  const joint = last ?? b.joint;
  return { made: [...(first ? [first] : []), ...walls, ...(last ? [last] : [])], next: { x: b.x, y: b.y, joint, end: joint ? null : (walls[walls.length - 1] ?? b.end) } };
}

/**
 * A tower or a gatehouse set onto the wall under a point: its middle on the wall's line where
 * the point is along it, its ridge along the wall (a gatehouse's way through is then across the
 * wall). Null: no wall within `reach` metres of the point.
 */
export function ontoWall(b: Building, buildings: Iterable<Building>, s: Scale, x: number, y: number, reach = 4): Building | null {
  let best: { wall: Building; off: number } | null = null;
  for (const wall of buildings) {
    if (!isWall(wall) || !holds(wall, s, x, y, reach)) continue;
    const off = Math.abs(toPlan(wall, s, x, y)[1]);
    if (!best || off < best.off) best = { wall, off };
  }
  if (!best) return null;
  const u = Math.min(best.wall.w / 2, Math.max(-best.wall.w / 2, toPlan(best.wall, s, x, y)[0]));
  const [wx, wy] = toWorld(best.wall, s, u, 0);
  return { ...b, x: wx, y: wy, rot: best.wall.rot };
}

/**
 * What is left of a length of wall with a tower or a gatehouse set into it: the lengths either
 * side of the joint, each standing against it (one, where the joint is at the wall's end; none,
 * where it takes the whole of a short wall). A piece shorter than the least is not kept.
 */
export function cutWall(wall: Building, joint: Building, s: Scale, newId: () => string): Building[] {
  const [u] = toPlan(wall, s, joint.x, joint.y);
  const stop = stopOf(joint, wall.rot);
  const out: Building[] = [];
  for (const [from, to] of [[-wall.w / 2, Math.min(wall.w / 2, u - stop)], [Math.max(-wall.w / 2, u + stop), wall.w / 2]]) {
    if (to - from < WALL_SHORTEST_M) continue;
    const [x, y] = toWorld(wall, s, (from + to) / 2, 0);
    out.push({ ...wall, id: newId(), x, y, w: to - from });
  }
  return out;
}

/**
 * A gatehouse set astride the road nearest a point: its middle on the road's line, its ridge
 * across the road, so the road goes through its gate. Null: no road within `reach` metres.
 */
export function astrideRoad(b: Building, roads: RoadLine[], s: Scale, x: number, y: number, reach = GATE_REACH_M): Building | null {
  let best: { road: RoadLine; n: NonNullable<ReturnType<typeof nearestOnRoad>> } | null = null;
  for (const road of roads) {
    const n = nearestOnRoad(road, s, x, y, road.halfM + reach);
    if (n && n.d - road.halfM <= reach && (!best || n.d - road.halfM < best.n.d - best.road.halfM)) best = { road, n };
  }
  if (!best) return null;
  return { ...b, x: best.n.x, y: best.n.y, rot: Math.atan2(best.n.ty, best.n.tx) + Math.PI / 2 };
}
