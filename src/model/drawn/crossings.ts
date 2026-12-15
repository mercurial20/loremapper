import { riverHalf } from './fields';
import { wayOf } from './lines';
import { boxOf, meets, type DrawnDoc, type DrawnLine, type Pt } from './types';

/*
 * Where roads cross rivers. A road comes to a river square and goes over where it is, so its
 * bridge is as short as the river is broad; it does not cross aslant, nor go along in the water.
 */

/** A road comes straight to a bridge from so far, metres and shares of the river's breadth. */
const STRAIGHT = [10, 0.35];

interface Crossing {
  /** After which of the road's points, and how far along it, metres. */
  i: number;
  along: number;
  at: Pt;
  /** Across the river, the way the road goes. */
  over: Pt;
  half: number;
  /** The line crossed. */
  line: string;
}

/** The places where a way over the points given crosses lines, rivers or any other, in their order. */
export function crossingsOf(pts: Pt[], rivers: DrawnLine[], gapOf: (l: DrawnLine) => number): Crossing[] {
  const out: Crossing[] = [];
  const box = boxOf(pts);
  for (const l of rivers) {
    for (const run of wayOf(l, box, gapOf(l)) ?? []) {
      const rb = boxOf(run.pts);
      let along = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, ay] = pts[i];
        const [ex, ey] = [pts[i + 1][0] - ax, pts[i + 1][1] - ay];
        const len = Math.hypot(ex, ey);
        if (meets(boxOf([pts[i], pts[i + 1]]), rb))
          for (let k = 1; k < run.pts.length; k++) {
            const [cx, cy] = run.pts[k - 1];
            const [fx, fy] = [run.pts[k][0] - cx, run.pts[k][1] - cy];
            const den = ex * fy - ey * fx;
            if (!den) continue;
            const u = ((cx - ax) * fy - (cy - ay) * fx) / den;
            const v = ((cx - ax) * ey - (cy - ay) * ex) / den;
            if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
            // (which way the river goes there: by some of its way about, for it wriggles)
            const [p, q] = [run.pts[Math.max(0, k - 3)], run.pts[Math.min(run.pts.length - 1, k + 2)]];
            const d = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
            const side = Math.sign(ex * -(q[1] - p[1]) + ey * (q[0] - p[0])) || 1;
            out.push({ i, along: along + u * len, at: [ax + u * ex, ay + u * ey], over: [(-(q[1] - p[1]) / d) * side, ((q[0] - p[0]) / d) * side], half: riverHalf(l, run.t[k]), line: l.id });
          }
        along += len;
      }
    }
  }
  return out.sort((a, b) => a.along - b.along);
}

/** A road's points with those by each river it crosses set so that it goes over square. */
export function squared(doc: DrawnDoc, pts: Pt[], width: number): Pt[] {
  const rivers = Object.values(doc.lines).filter((l) => l.kind === 'river');
  if (!rivers.length || pts.length < 2) return pts;
  const found = crossingsOf(pts, rivers, (l) => Math.max(0.5, l.width / 3));
  if (!found.length) return pts;
  const reach = pts.map(() => 0);
  for (let i = 1; i < pts.length; i++) reach[i] = reach[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  const total = reach[pts.length - 1];
  // ---- each bridge with the straight way to it; those that would lie one over another are left to the first
  const spans: { from: number; to: number; pts: Pt[] }[] = [];
  for (const c of found) {
    const near = c.half + width + STRAIGHT[0] * 0.4;
    const far = near + STRAIGHT[0] + STRAIGHT[1] * 2 * c.half;
    const room = far * 1.5;
    if (c.along < far * 1.1 || total - c.along < far * 1.1 || c.along - room < (spans.at(-1)?.to ?? -Infinity)) continue;
    const on = (d: number): Pt => [c.at[0] + c.over[0] * d, c.at[1] + c.over[1] * d];
    spans.push({ from: c.along - room, to: c.along + room, pts: [on(-far), on(-near), on(near), on(far)] });
  }
  const out: Pt[] = [];
  let s = 0;
  pts.forEach((p, i) => {
    while (s < spans.length && reach[i] > spans[s].from) {
      out.push(...spans[s].pts);
      s++;
    }
    const last = spans[s - 1];
    if (!last || reach[i] >= last.to || i === pts.length - 1) out.push(p);
  });
  return out;
}
