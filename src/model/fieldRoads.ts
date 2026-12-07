import type { Scale } from './buildings';
import type { RoadLine } from './buildingRules';
import type { Plot } from './plots';
import { STRIP_OFF_ROAD_M } from './village';

/*
 * A field gives way to a road. A settlement's own fields are planned after its roads are known
 * (see planFields in village.ts), but a road may be made later: led to a neighbour built
 * afterwards, or drawn by hand. Such a road is led round the fields where the way round is not
 * much longer (see FIELD_COST in roadRoute.ts), and where it does cross them the strips under
 * it are parted here, so that it runs between two fields and not over one.
 */

/** A piece of a strip parted by a road is kept if it is as long as this, metres. */
const PIECE_LEAST_M = 20;
/** A strip and a road are walked along in steps of this, metres; a road's points are looked for in squares of this side. */
const STEP_M = 2;
const SQUARE_M = 48;

/**
 * Field strips parted by roads led over them: each strip a road crosses is cut back from the
 * road's verge on either side, and what is left of it on each side is a strip of its own (the
 * first under the strip's own id), if long enough to plough. Returns the pieces of every strip
 * that was cut, by the strip's id (none: nothing of it is left); a strip no road touches is not
 * among them. `newId`: an id for a new strip.
 */
export function partStrips(strips: Plot[], roads: RoadLine[], s: Scale, newId: () => string): Map<string, Plot[]> {
  const parted = new Map<string, Plot[]>();
  if (!strips.length || !roads.length) return parted;
  // ---- the ground the strips lie on, metres; and the roads' points on it, by square
  let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
  for (const p of strips) {
    const r = (p.w + p.d) / 2 + 20;
    u0 = Math.min(u0, p.x * s.mx - r);
    u1 = Math.max(u1, p.x * s.mx + r);
    v0 = Math.min(v0, p.y * s.my - r);
    v1 = Math.max(v1, p.y * s.my + r);
  }
  const squares = new Map<number, [number, number, number][]>();
  const key = (u: number, v: number) => Math.floor((u - u0) / SQUARE_M) * 65536 + Math.floor((v - v0) / SQUARE_M);
  for (const road of roads) {
    const off = road.halfM + STRIP_OFF_ROAD_M;
    for (let k = 1; k < road.pts.length; k++) {
      const au = road.pts[k - 1][0] * s.mx;
      const av = road.pts[k - 1][1] * s.my;
      const bu = road.pts[k][0] * s.mx;
      const bv = road.pts[k][1] * s.my;
      if (Math.max(au, bu) < u0 || Math.min(au, bu) > u1 || Math.max(av, bv) < v0 || Math.min(av, bv) > v1) continue;
      const len = Math.hypot(bu - au, bv - av);
      for (let d = 0; d <= len; d += STEP_M) {
        const u = au + ((bu - au) * d) / (len || 1);
        const v = av + ((bv - av) * d) / (len || 1);
        if (u < u0 || u > u1 || v < v0 || v > v1) continue;
        const sq = key(u, v);
        const list = squares.get(sq);
        if (list) list.push([u, v, off]);
        else squares.set(sq, [[u, v, off]]);
      }
    }
  }
  if (!squares.size) return parted;
  for (const p of strips) {
    const cu = p.x * s.mx;
    const cv = p.y * s.my;
    // (the roads' points about the strip)
    const reach = (p.w + p.d) / 2 + 12;
    const near: [number, number, number][] = [];
    for (let i = Math.floor((cu - reach - u0) / SQUARE_M); i <= Math.floor((cu + reach - u0) / SQUARE_M); i++)
      for (let j = Math.floor((cv - reach - v0) / SQUARE_M); j <= Math.floor((cv + reach - v0) / SQUARE_M); j++) for (const q of squares.get(i * 65536 + j) ?? []) near.push(q);
    if (!near.length) continue;
    const cs = Math.cos(p.rot);
    const sn = Math.sin(p.rot);
    // ---- along the strip: the stretches clear of every road
    const runs: [number, number][] = [];
    let from: number | null = null;
    let cut = false;
    const n = Math.max(1, Math.ceil(p.w / STEP_M));
    for (let i = 0; i <= n; i++) {
      const at = -p.w / 2 + (p.w * i) / n;
      const u = cu + at * cs;
      const v = cv + at * sn;
      if (!near.some(([ru, rv, off]) => Math.hypot(ru - u, rv - v) < off + p.d / 2)) {
        if (from === null) from = at;
        continue;
      }
      cut = true;
      if (from !== null && at - p.w / n - from >= PIECE_LEAST_M) runs.push([from, at - p.w / n]);
      from = null;
    }
    if (from !== null && p.w / 2 - from >= PIECE_LEAST_M) runs.push([from, p.w / 2]);
    if (!cut) continue;
    parted.set(
      p.id,
      runs.map(([a, b], k) => ({ ...p, id: k === 0 ? p.id : newId(), x: p.x + (((a + b) / 2) * cs) / s.mx, y: p.y + (((a + b) / 2) * sn) / s.my, w: b - a })),
    );
  }
  return parted;
}

/** Field strips that can be asked whether a point lies on one of them: where a road would be led over a field. */
export interface StripIndex {
  at(x: number, y: number): boolean;
}

/** Field strips made ready to be asked whether a point lies on one of them, a couple of metres about each counted in: the ground between a furlong's strips is the field's too. */
export function stripIndex(strips: Plot[], s: Scale): StripIndex {
  const squares = new Map<number, Plot[]>();
  const side = 160;
  const key = (i: number, j: number) => i * 1048576 + j;
  for (const p of strips) {
    const i = Math.floor((p.x * s.mx) / side);
    const j = Math.floor((p.y * s.my) / side);
    const list = squares.get(key(i, j));
    if (list) list.push(p);
    else squares.set(key(i, j), [p]);
  }
  return {
    at(x, y) {
      const u = x * s.mx;
      const v = y * s.my;
      for (let i = Math.floor(u / side) - 1; i <= Math.floor(u / side) + 1; i++)
        for (let j = Math.floor(v / side) - 1; j <= Math.floor(v / side) + 1; j++)
          for (const p of squares.get(key(i, j)) ?? []) {
            const du = u - p.x * s.mx;
            const dv = v - p.y * s.my;
            const cs = Math.cos(p.rot);
            const sn = Math.sin(p.rot);
            if (Math.abs(du * cs + dv * sn) <= p.w / 2 + 3 && Math.abs(-du * sn + dv * cs) <= p.d / 2 + 3) return true;
          }
      return false;
    },
  };
}
