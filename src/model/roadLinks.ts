import type { Scale } from './buildings';

/*
 * The roads led between settlements as one net (in a place; the roads of a whole generated
 * world are roadNet.ts's). A road led to a neighbour does not run beside a road that
 * is there already: it takes that road for as far as their ways agree and leaves it where they
 * part (see roadRoute.ts for how the way is found: a step along a road already there costs a
 * share of a step over open ground). Here the way found is told apart into the stretches that
 * are new road and the roads it runs along, and roads have a rank: a track between villages, a
 * road to a town, a highway between towns. Where a greater road takes the way of a lesser, that
 * stretch of the lesser is raised to the greater's rank.
 */

/** A road's place among roads: 1 a track between villages, 2 a road to a town, 3 a highway between towns. */
export type RoadRank = 1 | 2 | 3;

/** A road as the net knows it. `link`: led between settlements by the generator, so a stretch of it may be raised when a greater road takes its way (a street, or a road drawn by hand, is left as it is). */
export interface KnownRoad {
  id: string;
  rank: RoadRank;
  link: boolean;
}

/** A point of a road. */
export interface RoadPoint {
  x: number;
  y: number;
  road: KnownRoad;
}

/** Points along the roads of a map, kept by squares, to ask which road runs by a point. */
export class RoadIndex {
  private readonly squares = new Map<number, RoadPoint[]>();
  private readonly cell: number;
  private readonly s: Scale;

  /** `cell`: a square's side, map cells; `s`: metres to a map cell. */
  constructor(cell: number, s: Scale) {
    this.cell = cell;
    this.s = s;
  }

  private key(i: number, j: number): number {
    return i * 1048576 + j;
  }

  /** A road's line taken in: of its points, those `everyM` metres apart or more (and its last). */
  add(road: KnownRoad, pts: [number, number][], everyM: number): void {
    let last: [number, number] | null = null;
    pts.forEach((p, n) => {
      if (last && n < pts.length - 1 && Math.hypot((p[0] - last[0]) * this.s.mx, (p[1] - last[1]) * this.s.my) < everyM) return;
      last = p;
      const k = this.key(Math.floor(p[0] / this.cell), Math.floor(p[1] / this.cell));
      const list = this.squares.get(k);
      if (list) list.push({ x: p[0], y: p[1], road });
      else this.squares.set(k, [{ x: p[0], y: p[1], road }]);
    });
  }

  /** The point of a road nearest a point, no farther off than `reachM` metres; null: no road runs by. */
  near(x: number, y: number, reachM: number): RoadPoint | null {
    const ri = Math.ceil(reachM / this.s.mx / this.cell);
    const rj = Math.ceil(reachM / this.s.my / this.cell);
    const i0 = Math.floor(x / this.cell);
    const j0 = Math.floor(y / this.cell);
    let best: RoadPoint | null = null;
    let least = reachM;
    for (let j = j0 - rj; j <= j0 + rj; j++)
      for (let i = i0 - ri; i <= i0 + ri; i++) {
        const list = this.squares.get(this.key(i, j));
        if (!list) continue;
        for (const p of list) {
          const d = Math.hypot((p.x - x) * this.s.mx, (p.y - y) * this.s.my);
          if (d <= least) {
            least = d;
            best = p;
          }
        }
      }
    return best;
  }
}

/** A stretch of a way that runs along a road already there: which road, and from where to where. */
export interface Along {
  road: KnownRoad;
  from: [number, number];
  to: [number, number];
}

/**
 * A way led over the land, told apart: the stretches of it that are new road (`fresh`), each
 * begun and ended on the road it leaves or joins, at that road's own point and not the way's (so
 * the two meet as a fork and do not cross), and the roads already there that it runs along
 * (`along`). A point of the way is on a road where one runs within `reachM` of it; a new stretch
 * is joined to the road's point nearest its end, within `joinM`. A step off a road and straight
 * back onto the same one is no new road.
 */
export function partsOf(way: [number, number][], roads: RoadIndex, reachM: number, joinM: number): { fresh: [number, number][][]; along: Along[] } {
  const hits = way.map((p) => roads.near(p[0], p[1], reachM));
  const fresh: [number, number][][] = [];
  const along: Along[] = [];
  for (let i = 0; i < way.length; ) {
    let j = i;
    if (hits[i]) {
      // (along one road, for as long as the way keeps to it)
      while (j + 1 < way.length && hits[j + 1]?.road.id === hits[i]!.road.id) j++;
      if (j > i) along.push({ road: hits[i]!.road, from: [hits[i]!.x, hits[i]!.y], to: [hits[j]!.x, hits[j]!.y] });
    } else {
      while (j + 1 < way.length && !hits[j + 1]) j++;
      const before = i > 0 ? (roads.near(way[i][0], way[i][1], joinM) ?? hits[i - 1]) : null;
      const after = j < way.length - 1 ? (roads.near(way[j][0], way[j][1], joinM) ?? hits[j + 1]) : null;
      const wobble = j === i && before && after && before.road.id === after.road.id;
      const piece: [number, number][] = [...(before ? [[before.x, before.y] as [number, number]] : []), ...way.slice(i, j + 1), ...(after ? [[after.x, after.y] as [number, number]] : [])];
      if (!wobble && piece.length >= 2) fresh.push(piece);
    }
    i = j + 1;
  }
  return { fresh, along };
}

/**
 * A road of `n` points, parts of it raised (each from one of its points to another, to a rank):
 * its stretches in order, each of one rank throughout, from a point to a point (a stretch ends
 * on the point the next begins on). A part raises a stretch only above what it is.
 */
export function ranked(n: number, base: number, raised: { from: number; to: number; rank: number }[]): { from: number; to: number; rank: number }[] {
  const out: { from: number; to: number; rank: number }[] = [];
  for (let k = 0; k + 1 < n; k++) {
    let rank = base;
    for (const r of raised) if (Math.min(r.from, r.to) <= k && k + 1 <= Math.max(r.from, r.to)) rank = Math.max(rank, r.rank);
    const last = out[out.length - 1];
    if (last && last.rank === rank) last.to = k + 1;
    else out.push({ from: k, to: k + 1, rank });
  }
  return out;
}
