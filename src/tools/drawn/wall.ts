import { fenceOfKind, track } from '../../analytics';
import { uid } from '../../core/math';
import { buildingsNear, plotsNear, refusalText, whyNot, withBuilt } from '../../editor/drawn/build';
import { say } from '../../i18n/drawn';
import { isFenceRun, isWall, kindOf, type Building } from '../../model/buildings';
import { FLAT } from '../../model/drawn/places';
import { fenceAnchor, fenceReach } from '../../model/fences';
import { anchorAt, sameAnchor, wallStep, type WallAnchor } from '../../model/walls';
import { useDrawn } from '../../store/drawn';
import { snaps } from '../reach';
import { CLICK_PX, type At, type Tool } from './tool';

/*
 * The Build tool with a wall in hand: a wall is laid from corner to corner, as on a world's map
 * (see tools/buildingWall.ts). The first click sets where it begins, each one after lays it on to
 * there, with a tower at each corner if that is asked; a click on a tower, a gatehouse or the end
 * of a wall joins it to that. It is done with a click where it last came to, with Enter or Esc,
 * and of itself when it comes round to its beginning. A fence is laid the same way, with no towers.
 */

let from: WallAnchor | null = null;
let began: WallAnchor | null = null;
let corners = 0;

const S = useDrawn.getState;
const show = (list: Building[] | null, ok = true) => S().setBuild({ ghost: list?.length ? { list, ok } : null });
const fence = () => isFenceRun(S().build.shape);
const towered = () => S().build.towers && !fence();

function anchor(a: At): WallAnchor {
  const free: WallAnchor = { x: a.x, y: a.y, joint: null, end: null };
  const near = buildingsNear(a.x, a.y, 160);
  if (!fence()) return a.alt ? free : anchorAt(a.x, a.y, near, FLAT);
  const on = S().build.snapFences;
  if (on && a.alt) return free;
  return fenceAnchor(a.x, a.y, near, plotsNear(a.x, a.y, 20), FLAT, fenceReach(S().mpp), snaps(on, a.alt));
}
/** Would a click at a point have the fence in hand take hold of something there? */
export function fenceTakesHold(a: At): boolean {
  if (!fence()) return false;
  const to = anchor(a);
  return to.x !== a.x || to.y !== a.y;
}

/** Is a wall or a fence in hand, and is one being laid? */
export const wallInHand = () => {
  const { build } = S();
  return build.mode === 'houses' && build.inHand && !build.picked.length && (isWall(build.shape) || isFenceRun(build.shape));
};
export const layingWall = () => !!from;

export function endWall(): boolean {
  const was = !!from;
  from = began = null;
  corners = 0;
  if (was) show(null);
  return was;
}

function step(to: WallAnchor) {
  const { build } = S();
  const got = wallStep(from!, to, FLAT, build.shape, towered(), corners, () => uid('bld-'));
  if (!got) return null;
  for (const b of got.made) {
    const why = whyNot(b, got.made.filter((o) => o !== b));
    if (why) return { ...got, no: refusalText(why, b) };
  }
  return { ...got, no: null };
}

function hover(a: At) {
  const to = anchor(a);
  const { build } = S();
  if (from) {
    const got = step(to);
    return show(got?.made ?? null, !got?.no);
  }
  // (not begun: the tower it would begin with)
  show(towered() && !to.joint && !to.end ? [{ id: 'ghost', x: to.x, y: to.y, ...kindOf('tower')!.shape, kind: 'tower', rot: build.shape.rot, cover: build.shape.cover }] : null);
}

function click(a: At) {
  const to = anchor(a);
  if (!from) {
    from = began = to;
    corners = 0;
    return;
  }
  const got = step(to);
  // (a click where it last came to: it is done)
  if (!got) return void endWall();
  if (got.no) return S().notify(got.no, 'error');
  S().apply(fence() ? say('Fence') : say('Wall'), (d) => withBuilt(d, got.made));
  if (!corners) track('building_edit', fence() ? { action: 'fence', fence: fenceOfKind(S().build.shape.kind) } : { action: 'wall' });
  corners++;
  if (began && sameAnchor(to, began, FLAT) && corners > 1) return void endWall();
  from = got.next;
}

let press: At | null = null;
let run = false;
/** What the Build tool does with a wall in hand. A drag lays one run, from the press to the release. */
export const wallTool: Required<Pick<Tool, 'down' | 'drag' | 'up' | 'hover'>> = {
  down(a) {
    press = a;
    run = false;
    click(a);
  },
  drag(a) {
    if (!press || (!run && Math.hypot(a.sx - press.sx, a.sy - press.sy) < CLICK_PX)) return;
    run = true;
    if (from) hover(a);
  },
  up(a) {
    if (run && from) click(a);
    press = null;
    if (from) hover(a);
  },
  hover,
};

// (a wall put down, or another tool taken up, ends the one being laid)
useDrawn.subscribe((s) => {
  if (from && (s.tool !== 'build' || !wallInHand())) endWall();
});
