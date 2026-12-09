import type { Vec2 } from './types';

/*
 * Guides for a road laid straight, as a city builder's are: the next corner is drawn to a line
 * parallel to a road near it or square to it, to the straight way on from the last piece or
 * square to that, and to the lines a block away from a road near it, on either side (so a street
 * laid beside another leaves room for a block of houses between them); where two of those lines
 * meet near the pointer, to the point they meet at; and where the corner would stand on a road,
 * to where the guide from the last corner crosses that road. All is reckoned in metres about the
 * pointer, the map's cells being of other lengths across and down.
 */

/** A road near, as it is drawn: its line, in the world's cells. */
export interface GuideRoad {
  id: string;
  pts: Vec2[];
}

/** What a guide is: parallel to a road, square to a road or to the last piece, straight on from the last piece, or a block away from a road. */
export type GuideKind = 'parallel' | 'square' | 'straight' | 'block';

/** A guide shown: a stretch of its line, in the world's cells. */
export interface Guide {
  a: Vec2;
  b: Vec2;
  kind: GuideKind;
}

export interface GuideAsk {
  /** The pointer, in the world's cells. */
  pointer: Vec2;
  /** The last corner of the road being laid (none: its first is to be put), and the one before it. */
  from: Vec2 | null;
  prev: Vec2 | null;
  /** The roads about the pointer. */
  roads: GuideRoad[];
  /** How far apart a street is led parallel to another, metres. */
  blockM: number;
  /** Metres a cell across and down, about the pointer. */
  mx: number;
  my: number;
  /** How near a guide the pointer is drawn to it, metres (a few pixels of the screen). */
  nearM: number;
  /** How far from the pointer a road leads the guides, metres. */
  reachM: number;
  /** Where the corner would stand on a road, put near it (see roadSnapAt): the guide from the last corner is then led to where it crosses that road. */
  onRoad?: Vec2 | null;
}

export interface Guided {
  /** Where the corner stands. */
  at: Vec2;
  /** The guides it follows, to show. */
  guides: Guide[];
  /** How long the piece from the last corner is, metres (none: no last corner). */
  lengthM: number | null;
  /** How many blocks away from the road near it the corner stands, where it follows such a line (0: it does not). */
  blocks: number;
  /** The road the corner stands on, where a guide led it there (none: it does not, or it was put on a road near it: see GuideAsk.onRoad). */
  road?: string;
}

/** A line of the reckoning: through `c`, along the unit `u` (metres about the pointer); a block line's road and how many blocks off. */
interface Line {
  c: Vec2;
  u: Vec2;
  kind: GuideKind;
  /** Whether it goes through the last corner. */
  fromCorner: boolean;
  blocks: number;
  /** The road whose own line it is. */
  road?: string;
}

const BLOCKS = [1, 2, 3];
/** Two lines nearer than this in their way (radians) are one: no corner at where they meet. */
const SAME_WAY = (6 * Math.PI) / 180;

const cross = (a: Vec2, b: Vec2) => a[0] * b[1] - a[1] * b[0];
const dot = (a: Vec2, b: Vec2) => a[0] * b[0] + a[1] * b[1];
const perp = (u: Vec2): Vec2 => [-u[1], u[0]];
const unit = (v: Vec2): Vec2 | null => {
  const l = Math.hypot(v[0], v[1]);
  return l > 1e-9 ? [v[0] / l, v[1] / l] : null;
};
/** How far the pointer (the origin) is from a line, and the point of the line nearest it. */
const nearestOn = (l: Line): { d: number; p: Vec2 } => {
  const t = -dot(l.c, l.u);
  const p: Vec2 = [l.c[0] + l.u[0] * t, l.c[1] + l.u[1] * t];
  return { d: Math.hypot(p[0], p[1]), p };
};
/** Where two lines meet (none: they run the same way). */
function meet(a: Line, b: Line): Vec2 | null {
  const den = cross(a.u, b.u);
  if (Math.abs(den) < Math.sin(SAME_WAY)) return null;
  const t = cross([b.c[0] - a.c[0], b.c[1] - a.c[1]], b.u) / den;
  return [a.c[0] + a.u[0] * t, a.c[1] + a.u[1] * t];
}

/**
 * Where the next corner of a road laid straight stands, led by the guides about the pointer (see
 * the file's head), and the guides it follows. Where none is near the pointer it stands at the
 * pointer, or on the road it was put near.
 */
export function guideRoadPoint(q: GuideAsk): Guided {
  const [px, py] = q.pointer;
  const toM = (v: Vec2): Vec2 => [(v[0] - px) * q.mx, (v[1] - py) * q.my];
  const toCell = (v: Vec2): Vec2 => [px + v[0] / q.mx, py + v[1] / q.my];
  const from = q.from ? toM(q.from) : null;
  const lengthOf = (at: Vec2) => (from ? Math.hypot(at[0] - from[0], at[1] - from[1]) : null);

  // (the roads near the pointer: the nearest point of each, and the way it runs there; the nearest first)
  const near: { c: Vec2; u: Vec2; d: number; id: string }[] = [];
  for (const r of q.roads) {
    let best: { c: Vec2; u: Vec2; d: number; id: string } | null = null;
    for (let i = 1; i < r.pts.length; i++) {
      const a = toM(r.pts[i - 1]);
      const b = toM(r.pts[i]);
      const ab: Vec2 = [b[0] - a[0], b[1] - a[1]];
      const u = unit(ab);
      if (!u) continue;
      const len = Math.hypot(ab[0], ab[1]);
      const t = Math.max(0, Math.min(len, -dot(a, u)));
      const c: Vec2 = [a[0] + u[0] * t, a[1] + u[1] * t];
      const d = Math.hypot(c[0], c[1]);
      if (d <= q.reachM && (!best || d < best.d)) best = { c, u, d, id: r.id };
    }
    if (best) near.push(best);
  }
  near.sort((a, b) => a.d - b.d);
  const roads = near.slice(0, 2);

  // (the lines: through the last corner, parallel and square to the roads near and straight on and square to the last piece;
  // a block, two and three away from the nearest road, on either side)
  const lines: Line[] = [];
  const add = (l: Line) => {
    if (lines.some((o) => o.fromCorner === l.fromCorner && o.kind !== 'block' && l.kind !== 'block' && Math.abs(cross(o.u, l.u)) < Math.sin(SAME_WAY))) return;
    lines.push(l);
  };
  if (from) {
    const last = q.prev ? unit([from[0] - toM(q.prev)[0], from[1] - toM(q.prev)[1]]) : null;
    if (last) {
      add({ c: from, u: last, kind: 'straight', fromCorner: true, blocks: 0 });
      add({ c: from, u: perp(last), kind: 'square', fromCorner: true, blocks: 0 });
    }
    for (const r of roads) {
      add({ c: from, u: r.u, kind: 'parallel', fromCorner: true, blocks: 0 });
      add({ c: from, u: perp(r.u), kind: 'square', fromCorner: true, blocks: 0 });
    }
  }
  // (and the roads' own lines: a guide from the last corner that crosses one near the pointer stands on it)
  if (from) for (const r of roads) lines.push({ c: r.c, u: r.u, kind: 'parallel', fromCorner: false, blocks: 0, road: r.id });
  if (roads.length) {
    const r = roads[0];
    const n = perp(r.u);
    for (const k of BLOCKS)
      for (const side of [1, -1]) {
        const off = side * k * q.blockM;
        lines.push({ c: [r.c[0] + n[0] * off, r.c[1] + n[1] * off], u: r.u, kind: 'block', fromCorner: false, blocks: k });
      }
  }

  // (the guide stretches to show: from the last corner to the point and on a little; a block line about the point)
  const shown = (l: Line, at: Vec2): Guide => {
    const reach = Math.max(40, 1.5 * q.blockM);
    if (l.fromCorner && from) {
      const t = dot([at[0] - from[0], at[1] - from[1]], l.u);
      const on = t >= 0 ? 1 : -1;
      return { a: toCell(from), b: toCell([at[0] + l.u[0] * on * reach * 0.4, at[1] + l.u[1] * on * reach * 0.4]), kind: l.kind };
    }
    return { a: toCell([at[0] - l.u[0] * reach, at[1] - l.u[1] * reach]), b: toCell([at[0] + l.u[0] * reach, at[1] + l.u[1] * reach]), kind: l.kind };
  };

  // (put on a road: where the guide from the last corner nearest the point crosses it there)
  if (q.onRoad) {
    const on = toM(q.onRoad);
    const road = roads.find((r) => Math.hypot(r.c[0] - on[0], r.c[1] - on[1]) <= 2 * q.nearM) ?? null;
    let best: { at: Vec2; l: Line; d: number } | null = null;
    if (road)
      for (const l of lines) {
        if (!l.fromCorner) continue;
        const at = meet(l, { c: road.c, u: road.u, kind: 'parallel', fromCorner: false, blocks: 0 });
        const d = at ? Math.hypot(at[0] - on[0], at[1] - on[1]) : Infinity;
        if (at && d <= 2 * q.nearM && (!best || d < best.d)) best = { at, l, d };
      }
    if (best) return { at: toCell(best.at), guides: [shown(best.l, best.at)], lengthM: lengthOf(best.at), blocks: 0 };
    return { at: q.onRoad, guides: [], lengthM: lengthOf(on), blocks: 0 };
  }

  // (the lines the pointer is near, a road's own twice as far; where two of them meet near it, the corner is where they meet)
  const reachOf = (l: Line) => (l.road ? 2 : 1) * q.nearM;
  const close = lines.map((l) => ({ l, ...nearestOn(l) })).filter((c) => c.d <= reachOf(c.l)).sort((a, b) => a.d - b.d);
  if (!close.length) return { at: q.pointer, guides: [], lengthM: lengthOf([0, 0]), blocks: 0 };
  for (let i = 0; i < close.length; i++)
    for (let j = i + 1; j < close.length; j++) {
      const at = meet(close[i].l, close[j].l);
      if (!at || Math.hypot(at[0], at[1]) > (close[i].l.road || close[j].l.road ? 2 : 1.5) * q.nearM) continue;
      const both = [close[i].l, close[j].l];
      const road = both.find((l) => l.road)?.road;
      return { at: toCell(at), guides: both.filter((l) => !l.road).map((l) => shown(l, at)), lengthM: lengthOf(at), blocks: Math.max(...both.map((l) => l.blocks)), ...(road ? { road } : {}) };
    }
  // (a road's own line alone is no guide: the corner is put on a road by putting it near it)
  const lone = close.find((c) => !c.l.road);
  if (!lone) return { at: q.pointer, guides: [], lengthM: lengthOf([0, 0]), blocks: 0 };
  const { l, p } = lone;
  return { at: toCell(p), guides: [shown(l, p)], lengthM: lengthOf(p), blocks: l.blocks };
}
