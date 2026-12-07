import { curveNear, sampleSpline } from './curves';
import type { PathFeature, Vec2 } from './types';

/*
 * Snapping a road's points while it is drawn or changed: a point put near another road stands on
 * that road's line, and near its end on the end. So roads meet where they are meant to, with no
 * gap and no stub left past the junction, without the map being brought close to place the point
 * by hand.
 */

export interface RoadSnap {
  /** Where the point stands: on the road's line, or on its end. */
  at: Vec2;
  /** The road it stands on, and which of its ends (none: along it). */
  id: string;
  end: 'start' | 'end' | null;
  /** How far the point was from there. */
  d: number;
}

/**
 * Where a point at `p` would stand among these roads: on the nearest end of one within `radius`
 * (an end is taken before a line: a road carried on from another's end is one way), else on the
 * nearest line. Null when no road is that near. `zoom`: the lines are those the map draws at it.
 * `skip`: the road the point is of. `nearX`: on a map that goes around, the copy of an x nearest
 * to another (see Geo.deltaX).
 */
export function roadSnapAt(roads: Iterable<PathFeature>, p: Vec2, radius: number, zoom: number, skip?: string, nearX: (ref: number, x: number) => number = (_ref, x) => x): RoadSnap | null {
  let end: RoadSnap | null = null;
  let line: RoadSnap | null = null;
  for (const q of roads) {
    if (q.kind !== 'road' || q.id === skip || q.hidden || q.points.length < 2) continue;
    const px = nearX(q.points[0][0], p[0]);
    if (!curveNear(q.points, px, p[1], radius)) continue;
    const back = p[0] - px;
    const first = q.points[0];
    const last = q.points[q.points.length - 1];
    const d0 = Math.hypot(px - first[0], p[1] - first[1]);
    const d1 = Math.hypot(px - last[0], p[1] - last[1]);
    const de = Math.min(d0, d1);
    if (de <= radius && (!end || de < end.d)) {
      const at = d0 <= d1 ? first : last;
      end = { at: [at[0] + back, at[1]], id: q.id, end: d0 <= d1 ? 'start' : 'end', d: de };
    }
    if (end) continue;
    const curve = sampleSpline(q.points, zoom);
    for (let i = 1; i < curve.length; i++) {
      const [ax, ay] = curve[i - 1];
      const dx = curve[i][0] - ax;
      const dy = curve[i][1] - ay;
      const f = Math.max(0, Math.min(1, ((px - ax) * dx + (p[1] - ay) * dy) / Math.max(1e-12, dx * dx + dy * dy)));
      const x = ax + f * dx;
      const y = ay + f * dy;
      const d = Math.hypot(px - x, p[1] - y);
      if (d <= radius && (!line || d < line.d)) line = { at: [x + back, y], id: q.id, end: null, d };
    }
  }
  return end ?? line;
}

/** What a road takes from the road it starts on, when it is to be of the same kind: its class, true width and surface, and how its line is drawn. */
export function roadKindOf(q: PathFeature): Pick<PathFeature, 'roadClass' | 'widthM' | 'surface' | 'width' | 'color' | 'style'> {
  return {
    ...(q.roadClass !== undefined ? { roadClass: q.roadClass } : {}),
    ...(q.widthM !== undefined ? { widthM: q.widthM } : {}),
    ...(q.surface !== undefined ? { surface: q.surface } : {}),
    width: q.width,
    color: q.color,
    style: q.style,
  };
}
