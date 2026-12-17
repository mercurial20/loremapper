import { isWall, isWallJoint } from '../../model/buildings';
import type { DrawnPlace, StreetPlan } from '../../model/drawn/types';
import type { DrawnStyle } from './styles';

/** Strokes in local metres, compiled once. The planner sends the street net
 * first, then the houses while it lays out the surrounding countryside. */
export function streetPlan(place: DrawnPlace, draft: StreetPlan) {
  const { x, y } = place;
  const lanes = new Path2D();
  const mains = new Path2D();
  for (const s of draft.streets) {
    const line = s.main ? mains : lanes;
    s.pts.forEach(([a, b], i) => i ? line.lineTo(a - x, b - y) : line.moveTo(a - x, b - y));
  }

  const roofs = new Path2D();
  const walls = new Path2D();
  for (const b of draft.buildings) {
    const path = isWall(b) || isWallJoint(b) ? walls : roofs;
    const cs = Math.cos(b.rot);
    const sn = Math.sin(b.rot);
    const u = cs * b.w;
    const v = sn * b.w;
    const a = -sn * b.d;
    const c = cs * b.d;
    const left = b.x - x - (u + a) / 2;
    const top = b.y - y - (v + c) / 2;
    path.moveTo(left, top);
    path.lineTo(left + u, top + v);
    path.lineTo(left + u + a, top + v + c);
    path.lineTo(left + a, top + c);
    path.closePath();
  }

  function paint(ctx: CanvasRenderingContext2D, style: DrawnStyle, x0: number, y0: number, px: number) {
    ctx.save();
    ctx.setTransform(1 / px, 0, 0, 1 / px, (x - x0) / px, (y - y0) / px);
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.globalAlpha = 0.72;
    ctx.strokeStyle = style.road;
    ctx.lineWidth = Math.max(3, px);
    ctx.stroke(lanes);
    ctx.lineWidth = Math.max(6, px * 1.6);
    ctx.stroke(mains);
    ctx.strokeStyle = style.roadFill;
    ctx.lineWidth *= 0.55;
    ctx.stroke(mains);
    ctx.fillStyle = style.roofs.tile[1];
    ctx.fill(roofs);
    ctx.strokeStyle = style.ink;
    ctx.lineWidth = px * 0.75;
    ctx.stroke(roofs);
    ctx.fillStyle = style.walls.shade;
    ctx.fill(walls);
    ctx.restore();
  }
  return { place, paint };
}
