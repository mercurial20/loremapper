import { isWall, isWallJoint, type Building, type Scale } from '../../model/buildings';
import { FLAT } from '../../model/drawn/places';
import type { DrawnPlace } from '../../model/drawn/types';
import { stopOf } from '../../model/walls';

/*
 * A town's plan leaves a step between a length of wall and its tower, which nobody sees from
 * right above. Drawn from aside it is a gap in the wall, so here each length is drawn right up
 * to the tower or the gatehouse at its end.
 */

/** How far from a wall's end a tower's side may be for the wall to reach to it, metres. */
const STEP_M = 4;
/** How far a wall goes into what it stands against, so no light comes between them. */
const INTO_M = 0.35;

const joined = new WeakMap<Building[], Building[]>();

/** A place's buildings as they are drawn: its walls brought to their towers. */
export function joinedWalls(p: DrawnPlace): Building[] {
  let list = joined.get(p.buildings);
  if (!list) {
    const joints = p.buildings.filter(isWallJoint);
    list = joints.length ? p.buildings.map((b) => (isWall(b) ? reached(b, joints, FLAT) : b)) : p.buildings;
    joined.set(p.buildings, list);
  }
  return list;
}

export function reached(wall: Building, joints: Building[], scale: Scale): Building {
  const cos = Math.cos(wall.rot);
  const sin = Math.sin(wall.rot);
  let from = -wall.w / 2;
  let to = wall.w / 2;
  for (const j of joints) {
    const dx = (j.x - wall.x) * scale.mx;
    const dy = (j.y - wall.y) * scale.my;
    const along = dx * cos + dy * sin;
    const aside = Math.abs(dy * cos - dx * sin);
    const stop = stopOf(j, wall.rot);
    // (a joint is at a wall's end where the wall's line goes into it)
    if (aside > Math.max(j.w, j.d) / 2) continue;
    if (along > wall.w / 2 && along - stop - wall.w / 2 < STEP_M) to = Math.max(to, along - stop + INTO_M);
    else if (along < -wall.w / 2 && -along - stop - wall.w / 2 < STEP_M) from = Math.min(from, along + stop - INTO_M);
  }
  if (from === -wall.w / 2 && to === wall.w / 2) return wall;
  const mid = (from + to) / 2;
  return { ...wall, x: wall.x + (cos * mid) / scale.mx, y: wall.y + (sin * mid) / scale.my, w: to - from };
}
