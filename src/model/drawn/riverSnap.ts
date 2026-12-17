import { nearestOn, pointOn, wayOf } from './lines';
import { riverHalf } from './fields';
import type { Ground } from './ground';
import type { DrawnDoc, DrawnLine, Pt } from './types';

/*
 * Where a drawn river runs. Rivers end in water: a mouth left near the sea, a lake or another
 * river is led on into it, a course drawn on into the water is cut where it is in it, one drawn
 * from its mouth up is turned about, one that meets another river joins it there, and one drawn
 * through a lake is two: one into it and one out of it. The rules are those of a world's rivers
 * (terrain/riverSnap.ts), told by the painted ground alone, for a drawn map knows no heights.
 */

export interface RiverNeeds {
  ground: Ground;
  /** Whether water at a point is the sea's, where a river ends; a lake it may leave again. */
  isSea: (p: Pt) => boolean;
  /** How far an end is drawn to water, metres. */
  radius: number;
  /** The river's breadth, metres. */
  width: number;
  /** Not this one: the river itself. */
  but?: string;
  /** It goes the way it was given. */
  asGiven?: boolean;
  /** Planning a continent uses the terrain resolution, including for a narrow stream. */
  resolution?: number;
}

export interface Course {
  pts: Pt[];
  /** The river it runs into. */
  into?: string;
  /** How broad that one is where they meet, metres. */
  broad?: number;
  /** It comes out of a lake, as broad as it went in. */
  fromLake?: boolean;
}

export type RiverTarget = { kind: 'water'; at: Pt; d: number } | { kind: 'river'; at: Pt; d: number; line: DrawnLine; t: number };

const apart = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const between = (a: Pt, b: Pt, k: number): Pt => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];

/** How far in the water a mouth lies: past all the shore may be moved when it is seen nearer. */
const inWater = (n: RiverNeeds) => n.ground.step * 1.2 + n.width * 0.25;
/** How finely the rivers' ways are told. */
const fine = (n: RiverNeeds, l: DrawnLine) => Math.max(n.resolution ?? 0.5, Math.min(n.ground.step, l.width / 2));

const riversOf = (doc: DrawnDoc, n: RiverNeeds) => Object.values(doc.lines).filter((l) => l.kind === 'river' && l.id !== n.but);

/** Where the way from dry land to the water comes to the shore. */
function shoreOn({ ground }: RiverNeeds, dry: Pt, wet: Pt): Pt {
  let [lo, hi] = [0, 1];
  for (let i = 0; i < 12; i++) {
    const m = (lo + hi) / 2;
    if (ground.at(...between(dry, wet, m)) < 0) hi = m;
    else lo = m;
  }
  return between(dry, wet, hi);
}

/** From a point at the shore on to where the water is deep enough for a mouth, or as deep as it is there. */
function intoDeep(n: RiverNeeds, from: Pt): Pt {
  const { ground } = n;
  const deep = -inWater(n);
  let at = from;
  let f = ground.at(...at);
  for (let k = 0; k < 24 && f > deep; k++) {
    let best = at;
    for (let a = 0; a < 12; a++) {
      const q: Pt = [at[0] + Math.cos((a / 6) * Math.PI) * ground.step * 0.6, at[1] + Math.sin((a / 6) * Math.PI) * ground.step * 0.6];
      const v = ground.at(...q);
      if (v < f) [f, best] = [v, q];
    }
    if (best === at) break;
    at = best;
  }
  return at;
}

/** What a river's end at `p` would be led into: the nearest water, or the nearest river. Null: nothing is near. */
export function riverTarget(doc: DrawnDoc, p: Pt, n: RiverNeeds): RiverTarget | null {
  const { ground, radius } = n;
  let best: RiverTarget | null = null;
  for (const l of riversOf(doc, n)) {
    const on = nearestOn(l, p[0], p[1], fine(n, l), radius + l.width / 2);
    // (within its banks is on it)
    if (on && (!best || on.d < best.d) && on.d <= radius + riverHalf(l, on.t)) best = { kind: 'river', at: on.at, d: on.d, line: l, t: on.t };
  }
  if (ground.at(...p) < 0) return !best || best.d > radius * 0.25 ? { kind: 'water', at: p, d: 0 } : best;
  for (let r = 1; r <= 8; r++) {
    const rr = (radius * r) / 8;
    const count = Math.max(12, r * 6);
    let near: { at: Pt; d: number } | null = null;
    for (let k = 0; k < count; k++) {
      const a = (k / count) * Math.PI * 2;
      const q: Pt = [p[0] + Math.cos(a) * rr, p[1] + Math.sin(a) * rr];
      if (ground.at(...q) >= 0) continue;
      const at = shoreOn(n, p, q);
      const d = apart(at, p);
      if (!near || d < near.d) near = { at, d };
    }
    if (near) return !best || near.d < best.d ? { kind: 'water', ...near } : best;
  }
  return best;
}

/** Where a way first meets another river, past `skip` metres of it: after which of its points, and where on that river. */
function meeting(doc: DrawnDoc, pts: Pt[], n: RiverNeeds, skip: number): { i: number; along: number; at: Pt; line: DrawnLine; t: number } | null {
  let best: ReturnType<typeof meeting> = null;
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of pts) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  for (const l of riversOf(doc, n))
    for (const run of wayOf(l, { x0, y0, x1, y1 }, fine(n, l)) ?? []) {
      let along = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, ay] = pts[i];
        const [ex, ey] = [pts[i + 1][0] - ax, pts[i + 1][1] - ay];
        const len = Math.hypot(ex, ey);
        if (best && along > best.along) break;
        for (let k = 1; k < run.pts.length; k++) {
          const [cx, cy] = run.pts[k - 1];
          const [fx, fy] = [run.pts[k][0] - cx, run.pts[k][1] - cy];
          const den = ex * fy - ey * fx;
          if (!den) continue;
          const u = ((cx - ax) * fy - (cy - ay) * fx) / den;
          const v = ((cx - ax) * ey - (cy - ay) * ex) / den;
          if (u < 0 || u > 1 || v < 0 || v > 1) continue;
          const s = along + u * len;
          if (s < skip || (best && s >= best.along)) continue;
          best = { i, along: s, at: [ax + u * ex, ay + u * ey], line: l, t: run.t[k - 1] + (run.t[k] - run.t[k - 1]) * v };
        }
        along += len;
      }
    }
  return best;
}

/** The first place along a way where the ground changes to water, or from water to land. */
function change(pts: Pt[], n: RiverNeeds, toWater: boolean, from = 0): { i: number; along: number; at: Pt } | null {
  const { ground } = n;
  let along = 0;
  let prev = pts[from];
  for (let i = from; i < pts.length - 1; i++) {
    const len = apart(pts[i], pts[i + 1]);
    const steps = Math.max(1, Math.ceil(len / (ground.step * 0.7)));
    for (let k = 1; k <= steps; k++) {
      const q = between(pts[i], pts[i + 1], k / steps);
      if (ground.at(...q) < 0 === toWater) return { i, along: along + (len * k) / steps, at: toWater ? shoreOn(n, prev, q) : shoreOn(n, q, prev) };
      prev = q;
    }
    along += len;
  }
  return null;
}

const lengthOf = (pts: Pt[]) => pts.reduce((s, p, i) => (i ? s + apart(p, pts[i - 1]) : 0), 0);

/** A way up to a place on it, and no point so near that place that the last bend would be a knot. */
function upTo(pts: Pt[], i: number, gap: number, ...end: Pt[]): Pt[] {
  const out = pts.slice(0, i + 1);
  while (out.length > 1 && apart(out[out.length - 1], end[0]) < gap) out.pop();
  for (const p of end) if (apart(out[out.length - 1], p) > 1e-3) out.push(p);
  return out;
}

/** A river's way as it was drawn, led as rivers run: one course, or more where it goes through lakes. */
export function riverCourses(doc: DrawnDoc, raw: Pt[], n: RiverNeeds): Course[] {
  if (raw.length < 2) return [];
  const { ground, radius } = n;
  let pts = raw;
  // ---- drawn from its mouth: it begins at water and does not end at any, or begins at the sea
  if (!n.asGiven) {
    const from = riverTarget(doc, pts[0], n);
    const to = riverTarget(doc, pts[pts.length - 1], n);
    const sea = (t: RiverTarget | null) => t?.kind === 'water' && n.isSea(intoDeep(n, t.at));
    if (from && (!to || (from.d === 0 && sea(from) && !sea(to)))) pts = pts.slice().reverse();
  }
  const gap = Math.min(radius, lengthOf(pts) * 0.2);
  // ---- out of the lake it begins in
  let fromLake = false;
  if (ground.at(...pts[0]) < 0) {
    const out = change(pts, n, false);
    if (!out) return [];
    pts = [intoDeep(n, out.at), out.at, ...pts.slice(out.i + 1)];
    fromLake = true;
  }
  const start = fromLake ? 1 : 0;
  const wet = change(pts, n, true, start);
  const met = meeting(doc, pts, n, radius * 0.5);
  const course = (way: Pt[], o: Partial<Course> = {}): Course => ({ pts: way, ...(fromLake ? { fromLake } : {}), ...o });
  if (met && (!wet || met.along < wet.along + (start ? apart(pts[0], pts[1]) : 0))) return [course(upTo(pts, met.i, gap * 0.5, met.at), { into: met.line.id, broad: 2 * riverHalf(met.line, met.t) })];
  if (wet) {
    const mouth = intoDeep(n, wet.at);
    const first = course(upTo(pts, wet.i, gap * 0.5, wet.at, mouth));
    if (n.isSea(mouth)) return [first];
    // ---- a lake: drawn on past it, the river leaves it again
    const rest = [wet.at, ...pts.slice(wet.i + 1)];
    // (from within the water: the shore itself is neither)
    rest[0] = mouth;
    const out = change(rest, n, false);
    if (!out) return [first];
    const on = rest.slice(out.i + 1);
    if (lengthOf([out.at, ...on]) < Math.max(radius, n.width * 6)) return [first];
    return [first, ...riverCourses(doc, [intoDeep(n, out.at), ...on], { ...n, asGiven: true })];
  }
  // ---- it ends short of any water: on the way it was going, else to the nearest
  const end = pts[pts.length - 1];
  const near = riverTarget(doc, end, n);
  if (!near) return [course(pts)];
  if (near.kind === 'river') return [course(upTo(pts, pts.length - 1, gap * 0.5, near.at), { into: near.line.id, broad: 2 * riverHalf(near.line, near.t) })];
  const before = pts[pts.length - 2];
  const l = apart(end, before) || 1;
  const ahead: Pt = [end[0] + ((end[0] - before[0]) / l) * radius * 1.5, end[1] + ((end[1] - before[1]) / l) * radius * 1.5];
  const shore = change([end, ahead], n, true)?.at ?? near.at;
  return [course(upTo(pts, pts.length - 1, gap * 0.5, shore, intoDeep(n, shore)))];
}

/** Where a river's end put at a point would lie, and the river it would run into; null: nothing is near. */
export function mouthAt(doc: DrawnDoc, p: Pt, n: RiverNeeds): { at: Pt; into?: string } | null {
  const near = riverTarget(doc, p, n);
  if (!near) return null;
  return near.kind === 'river' ? { at: near.at, into: near.line.id } : { at: near.d > 0 ? intoDeep(n, near.at) : p };
}

/** The map after some rivers were changed, with the mouths of those that run into them brought along. `was`: the map before. */
export function withTributaries(was: DrawnDoc, d: DrawnDoc, changed: ReadonlySet<string>): DrawnDoc {
  let lines: DrawnDoc['lines'] | null = null;
  for (const id in d.lines) {
    const v = d.lines[id];
    if (!v.into || changed.has(id) || !changed.has(v.into)) continue;
    const [a, b] = [was.lines[v.into], d.lines[v.into]];
    if (!a || !b || a === b) continue;
    const mouth = v.pts[v.pts.length - 1];
    const gap = Math.max(0.5, a.width / 2);
    const on = nearestOn(a, mouth[0], mouth[1], gap, a.width + gap * 2);
    if (!on) continue;
    lines ??= { ...d.lines };
    lines[id] = { ...v, pts: [...v.pts.slice(0, -1), pointOn(b, on.t, gap)] };
  }
  return lines ? { ...d, lines } : d;
}
