import { pointInPolygon } from '../core/math';
import type { Scale } from './buildings';

/*
 * The ground of a settlement drawn by hand. A settlement is laid out by itself where the lie of
 * the land suits it, a round of fields about it; whoever knows better draws its ground: outlines
 * of where it is built (one, or several: a town on both banks, a village in two ends) and
 * outlines of where its fields lie (a farm of one house may have dozens). Either may be left
 * undrawn, and is then laid out as it always was.
 *
 * A built outline may be of any shape: bent round a hill, long by a winding river. What is made
 * of it here is its middle line, the way through its length that keeps to its midst: the
 * planners lay the main street along it and lanes off it to the outline's edges, so the
 * settlement takes the shape that was drawn.
 */

/** The ground drawn for a settlement, in the world's cells: outlines of its built ground and of its fields; and, for a town, where its parts are (see TownMarks). */
export interface Territory extends TownMarks {
  built: [number, number][][];
  fields: [number, number][][];
}

/**
 * Where a town's parts are, marked by hand as its ground is drawn, the world's cells; what is not
 * marked the town lays out by itself. Its middle, where its market square is; its citadel, where
 * its castle stands; its harbour, the water's edge its quays are laid along and its street down to
 * the water goes to; its wall, the outline the wall goes round (a gate where a street out of the
 * square goes through it, open along broad water as any wall).
 */
export interface TownMarks {
  centre?: [number, number];
  citadel?: [number, number];
  harbour?: [number, number];
  wall?: [number, number][];
}

/** What a stroke draws while a settlement's ground is drawn: an outline of its built ground or of its fields, a town's wall, or a mark of one of a town's parts. */
export type DrawKind = 'built' | 'fields' | 'wall' | 'centre' | 'citadel' | 'harbour';
/** Those that are a point: a click marks it, and another click moves it. */
export const MARK_KINDS = ['centre', 'citadel', 'harbour'] as const;
export const isMarkKind = (k: DrawKind): k is (typeof MARK_KINDS)[number] => (MARK_KINDS as readonly string[]).includes(k);

/** Whether anything is drawn: an outline, or a town's part marked. */
export function drawnAny(t: Territory): boolean {
  return t.built.length + t.fields.length > 0 || !!(t.centre || t.citadel || t.harbour || t.wall);
}

/** A part of a settlement's built ground: an outline and what the planners need of it. */
export interface Part {
  outline: [number, number][];
  /** Its middle line, from one end of its length to the other; fewer than two points: it is too small to have one. */
  spine: [number, number][];
  /**
   * The middle lines of what the first leaves aside: an outline is seldom one band, and a lobe
   * of it the middle line passes by has a line of its own, from the lines laid before it to the
   * lobe's end. With the first they are the outline's frame: no ground of it lies far from them.
   */
  branches: [number, number][][];
  /** The point of the middle line with the most ground about it: where the part's middle is; and which of the line's points it is. */
  heart: [number, number];
  heartAt: number;
  /** How far the outline's edge is from the heart, metres; the middle line's length; how far the outline reaches from the heart at the most; and its ground, m². */
  halfM: number;
  lengthM: number;
  reachM: number;
  areaM2: number;
  /** Whether a point lies on this part's ground: within its outline and, where water cuts the outline in pieces, on this piece of it. */
  holds(x: number, y: number): boolean;
  /**
   * The edge of its ground drawn in by so many metres: the points of that line in order round it, the world's cells (of
   * what is left of the ground so far in from its edge, the piece that holds its deepest point). A wall goes by it: by
   * the ground as it was drawn, round its bends, and along the water where water cuts it. Fewer than three points: the
   * ground is too narrow to have one.
   */
  edge(insetM: number): [number, number][];
}

/** Whether a point lies within any of some outlines. */
export function inOutlines(outlines: [number, number][][], x: number, y: number): boolean {
  for (const o of outlines) if (pointInPolygon(x, y, o)) return true;
  return false;
}

/** An outline is worked out on a lattice of about so many points a side, a point no nearer the next than the first and no farther than the second, metres. */
const LATTICE = 90;
const STEP_LEAST_M = 4;
const STEP_MOST_M = 25;
/** The middle line ends this far short of the outline's tip, metres (less in a narrow outline); and its points lie about this far apart. */
const END_OFF_M = 20;
const POINT_M = 26;
/** Ground this far from every middle line by the way within the outline, metres, has a branch laid to it; and an outline has so many branches at the most. */
const BRANCH_FROM_M = 150;
const BRANCHES_MOST = 8;
/** Where water cuts an outline in pieces, a piece of less ground than this, m², is no part of the settlement (the largest is, whatever its size). */
const PIECE_LEAST_M2 = 3000;

/**
 * A drawn outline as the parts of a settlement's built ground it makes (see Part), the largest
 * the first. `dry`: whether a point can be built on (not water). An outline drawn across a river
 * is cut by it in pieces, and each piece of any size is a part of its own, with its own middle
 * line: what was drawn on both banks is built on both. None: the outline holds no ground.
 */
export function piecesOf(outline: [number, number][], s: Scale, dry: (x: number, y: number) => boolean = () => true, joins: Join[] = []): Part[] {
  if (outline.length < 3) return [];
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of outline) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  for (const j of joins)
    for (const [x, y] of [j.from, j.to]) {
      x0 = Math.min(x0, x - j.rM / s.mx);
      y0 = Math.min(y0, y - j.rM / s.my);
      x1 = Math.max(x1, x + j.rM / s.mx);
      y1 = Math.max(y1, y + j.rM / s.my);
    }
  /** Whether a point lies within the outline or a round joined to it. */
  const within = (x: number, y: number) => pointInPolygon(x, y, outline) || joins.some((j) => inJoin(j, s, x, y));
  const wM = (x1 - x0) * s.mx;
  const hM = (y1 - y0) * s.my;
  if (!(wM > 0) || !(hM > 0)) return [];
  const step = Math.min(STEP_MOST_M, Math.max(STEP_LEAST_M, Math.sqrt(wM * hM) / LATTICE));
  // (a rim of points outside it all round: the edge is told from within)
  const nx = Math.ceil(wM / step) + 3;
  const ny = Math.ceil(hM / step) + 3;
  const wx = (i: number) => x0 + ((i - 1) * step) / s.mx;
  const wy = (j: number) => y0 + ((j - 1) * step) / s.my;
  const inside = new Uint8Array(nx * ny);
  for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) if (within(wx(i), wy(j)) && dry(wx(i), wy(j))) inside[j * nx + i] = 1;

  // ---- the pieces of its ground
  const piece = new Int32Array(nx * ny);
  const sizes: number[] = [0];
  const stack: number[] = [];
  for (let k = 0, id = 0; k < inside.length; k++) {
    if (!inside[k] || piece[k]) continue;
    id++;
    let size = 0;
    piece[k] = id;
    stack.push(k);
    while (stack.length) {
      const c = stack.pop()!;
      size++;
      for (const n of [c - 1, c + 1, c - nx, c + nx]) {
        if (!inside[n] || piece[n]) continue;
        piece[n] = id;
        stack.push(n);
      }
    }
    sizes.push(size);
  }
  const ids = sizes.map((_, id) => id).filter((id) => id > 0).sort((a, b) => sizes[b] - sizes[a]);
  return ids.filter((id, i) => i === 0 || sizes[id] * step * step >= PIECE_LEAST_M2).map((id) => made(id, sizes[id]));

  /** One piece of the outline's ground as a part. */
  function made(best: number, bestSize: number): Part {
    const own = (k: number) => piece[k] === best;

    // ---- how far each point is from the edge, metres: two passes over the lattice, a step along 1 and a step aslant √2
    const far = new Float32Array(nx * ny);
    for (let k = 0; k < far.length; k++) far[k] = own(k) ? Infinity : 0;
    const pass = (k: number, a: number, b: number, c: number, d: number) => {
      if (!far[k]) return;
      far[k] = Math.min(far[k], far[k + a] + step, far[k + b] + step, far[k + c] + step * Math.SQRT2, far[k + d] + step * Math.SQRT2);
    };
    for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) pass(j * nx + i, -1, -nx, -nx - 1, -nx + 1);
    for (let j = ny - 2; j > 0; j--) for (let i = nx - 2; i > 0; i--) pass(j * nx + i, 1, nx, nx + 1, nx - 1);
    let deep = 0;
    let most = 0;
    for (let k = 0; k < far.length; k++)
      if (far[k] > most) {
        most = far[k];
        deep = k;
      }

    // ---- the two ends of its length: the point farthest from its deepest by the way within it, and the point farthest from that
    const NEAR = [-1, 1, -nx, nx, -nx - 1, -nx + 1, nx - 1, nx + 1];
    /** The ways from a point to every other within the piece, a step costing its length times `cost`: how far each is, and the point each was come to from. */
    const ways = (from: number[], cost: (k: number) => number): { gone: Float64Array; by: Int32Array } => {
      const gone = new Float64Array(nx * ny).fill(Infinity);
      const by = new Int32Array(nx * ny).fill(-1);
      // (a heap of points by how far they were when put in it; a point come to by a shorter way is put in again, and its older entry passed over.
      // The points set out from are all as far, none: put in as they come, they are a heap)
      const heapK: number[] = from.slice();
      const heapD: number[] = from.map(() => 0);
      for (const k of from) gone[k] = 0;
      const swap = (a: number, b: number) => {
        [heapK[a], heapK[b]] = [heapK[b], heapK[a]];
        [heapD[a], heapD[b]] = [heapD[b], heapD[a]];
      };
      while (heapK.length) {
        const c = heapK[0];
        const d = heapD[0];
        const lastK = heapK.pop()!;
        const lastD = heapD.pop()!;
        if (heapK.length) {
          heapK[0] = lastK;
          heapD[0] = lastD;
          for (let i = 0; ; ) {
            const l = 2 * i + 1;
            const r = l + 1;
            let m = i;
            if (l < heapK.length && heapD[l] < heapD[m]) m = l;
            if (r < heapK.length && heapD[r] < heapD[m]) m = r;
            if (m === i) break;
            swap(i, m);
            i = m;
          }
        }
        if (d > gone[c]) continue;
        for (let n = 0; n < 8; n++) {
          const k = c + NEAR[n];
          if (!own(k)) continue;
          const to = d + (n < 4 ? step : step * Math.SQRT2) * cost(k);
          if (to >= gone[k]) continue;
          gone[k] = to;
          by[k] = c;
          heapK.push(k);
          heapD.push(to);
          for (let i = heapK.length - 1; i > 0; ) {
            const p = (i - 1) >> 1;
            if (heapD[i] >= heapD[p]) break;
            swap(i, p);
            i = p;
          }
        }
      }
      return { gone, by };
    };
    const farthest = (gone: Float64Array): number => {
      let at = -1;
      for (let k = 0; k < gone.length; k++) if (own(k) && gone[k] < Infinity && (at < 0 || gone[k] > gone[at])) at = k;
      return at;
    };
    const one = farthest(ways([deep], () => 1).gone);
    const other = farthest(ways([one], () => 1).gone);
    // ---- the middle line: the way from end to end that keeps off the edge (a step near the edge costs many in the midst)
    const midst = (k: number) => (most / Math.max(far[k], step / 2)) ** 1.5;
    const { by } = ways([one], midst);
    const walk: number[] = [];
    for (let k = other; k >= 0; k = by[k]) walk.push(k);
    const at = (k: number): [number, number] => [wx(k % nx), wy(Math.floor(k / nx))];
    const mOf = (p: [number, number], q: [number, number]) => Math.hypot((p[0] - q[0]) * s.mx, (p[1] - q[1]) * s.my);
    // (short of the outline's tips: a street does not run to the very edge)
    const off = Math.min(END_OFF_M, most * 0.7);
    /**
     * A walk's last stretch set right. The farthest point of an outline is a corner of it, and the walk comes out of the
     * corner aslant before it finds the midst: that climb is cut off, and the walk carried on from the midst straight the
     * way it was going, to where the edge is near. So a line ends in the middle of its outline's end, not in a corner.
     */
    const ended = (cells: number[]): number[] => {
      let e = cells.length - 1;
      let gone = 0;
      while (e > 0 && far[cells[e - 1]] > far[cells[e]]) {
        gone += mOf(at(cells[e - 1]), at(cells[e]));
        // (a climb is as long as it is high, or little more: a walk that rises slowly is in an outline that widens, and is left)
        if (gone > 1.7 * far[cells[e - 1]]) break;
        e--;
      }
      const before = cells[Math.max(0, e - 6)];
      if (before === cells[e]) {
        const kept = cells.slice();
        while (kept.length > 1 && far[kept[kept.length - 1]] < off) kept.pop();
        return kept;
      }
      const kept = cells.slice(0, e + 1);
      const i0 = cells[e] % nx;
      const j0 = Math.floor(cells[e] / nx);
      const di = i0 - (before % nx);
      const dj = j0 - Math.floor(before / nx);
      const len = Math.hypot(di, dj);
      for (let t = 1; ; t++) {
        const k = Math.round(j0 + (dj / len) * t) * nx + Math.round(i0 + (di / len) * t);
        if (!own(k) || far[k] < off) break;
        if (k !== kept[kept.length - 1]) kept.push(k);
      }
      while (kept.length > 1 && far[kept[kept.length - 1]] < off) kept.pop();
      return kept;
    };
    const cut = ended(ended(walk).reverse()).reverse();

    /** A walk over the lattice as a line: its points every so far along it, smoothed (the walk goes by the lattice's steps); and how far from the edge each is. */
    const lineOf = (cells: number[]): { line: [number, number][]; depth: number[] } => {
      let line: [number, number][] = [];
      const depth: number[] = [];
      let run = POINT_M;
      for (let i = 0; i < cells.length; i++) {
        if (i) run += mOf(at(cells[i]), at(cells[i - 1]));
        if (run < POINT_M && i < cells.length - 1) continue;
        // (the last point: not on top of the one before)
        if (i === cells.length - 1 && line.length > 1 && run < POINT_M / 2) {
          line.pop();
          depth.pop();
        }
        line.push(at(cells[i]));
        depth.push(far[cells[i]]);
        run = 0;
      }
      for (let turn = 0; turn < 2 && line.length > 2; turn++) line = line.map((p, i) => (i === 0 || i === line.length - 1 ? p : [(line[i - 1][0] + 2 * p[0] + line[i + 1][0]) / 4, (line[i - 1][1] + 2 * p[1] + line[i + 1][1]) / 4]));
      return { line, depth };
    };
    const { line, depth } = lineOf(cut);
    let lengthM = 0;
    for (let i = 1; i < line.length; i++) lengthM += mOf(line[i], line[i - 1]);

    // ---- its branches: while ground lies far from every line laid, a line to the farthest of it, from the lines laid, by the midst
    const branches: [number, number][][] = [];
    const frame = walk.slice();
    while (branches.length < BRANCHES_MOST && line.length > 1) {
      const plain = ways(frame, () => 1).gone;
      const tip = farthest(plain);
      if (tip < 0 || plain[tip] < BRANCH_FROM_M) break;
      const back = ways(frame, midst).by;
      const cells: number[] = [];
      for (let k = tip; k >= 0; k = back[k]) cells.push(k);
      frame.push(...cells);
      // (from the lines laid to the lobe's end, short of its tip)
      const branch = lineOf(ended(cells.reverse())).line;
      if (branch.length > 1) branches.push(branch);
    }

    // ---- its heart: of the line's broadest points, the one nearest the line's middle
    let heartAt = 0;
    let broad = 0;
    for (const d of depth) broad = Math.max(broad, d);
    for (let i = 0; i < line.length; i++) {
      if (depth[i] < broad * 0.85) continue;
      if (depth[heartAt] < broad * 0.85 || Math.abs(i - (line.length - 1) / 2) < Math.abs(heartAt - (line.length - 1) / 2)) heartAt = i;
    }
    const heart = line.length ? line[heartAt] : at(deep);
    // (how far its ground reaches from the heart: of an outline that is one piece, how far the outline does)
    let reachM = 0;
    if (ids.length === 1) {
      for (const p of outline) reachM = Math.max(reachM, mOf(p, heart));
      for (const j of joins) reachM = Math.max(reachM, mOf(j.from, heart) + j.rM);
    } else for (let k = 0; k < piece.length; k++) if (own(k)) reachM = Math.max(reachM, mOf(at(k), heart) + step / 2);
    const holds = (x: number, y: number): boolean => {
      if (!within(x, y)) return false;
      const i = Math.round(((x - x0) * s.mx) / step) + 1;
      const j = Math.round(((y - y0) * s.my) / step) + 1;
      if (i < 1 || j < 1 || i > nx - 2 || j > ny - 2) return false;
      const k = j * nx + i;
      if (piece[k]) return piece[k] === best;
      // (between the lattice's points: by the edge of its ground the point nearest a place may be off it)
      for (const n of NEAR) if (piece[k + n] === best) return true;
      return false;
    };
    const edge = (insetM: number): [number, number][] => {
      // (the ground so far in from its edge, and of it what is of one piece with the deepest point)
      const kept = new Uint8Array(nx * ny);
      if (!(far[deep] >= insetM)) return [];
      const todo = [deep];
      kept[deep] = 1;
      while (todo.length) {
        const c = todo.pop()!;
        for (const n of [c - 1, c + 1, c - nx, c + nx]) {
          if (kept[n] || !(far[n] >= insetM)) continue;
          kept[n] = 1;
          todo.push(n);
        }
      }
      // (round its outer edge, from its first point in the lattice's order: at each point the next is looked for from the
      // left of the way come, turning right, so the ground is kept on the right hand)
      const start = kept.indexOf(1);
      const ways = [1, nx + 1, nx, nx - 1, -1, -nx - 1, -nx, -nx + 1];
      const round: number[] = [start];
      let c = start;
      let way = 0;
      for (let n = 0; n < 4 * (nx + ny) + kept.length; n++) {
        let next = -1;
        for (let turn = 0; turn < 8 && next < 0; turn++) {
          const w = (way + 6 + turn) % 8;
          if (kept[c + ways[w]]) {
            next = c + ways[w];
            way = w;
          }
        }
        if (next < 0 || (next === start && round.length > 2)) break;
        round.push(next);
        c = next;
      }
      return round.map(at);
    };
    return { outline, spine: line.length > 1 ? line : [], branches, heart, heartAt: line.length > 1 ? heartAt : 0, halfM: line.length ? depth[heartAt] : most, lengthM, reachM, areaM2: bestSize * step * step, holds, edge };
  }
}

/** A drawn outline as one part of a settlement's built ground: the largest piece of its ground (see piecesOf). Null: it holds none. */
export function partOf(outline: [number, number][], s: Scale, dry?: (x: number, y: number) => boolean): Part | null {
  return piecesOf(outline, s, dry)[0] ?? null;
}

/**
 * How far across a settlement's built ground may be drawn at the most, metres, by what it is: a street village runs half a
 * kilometre to a kilometre along its street (the forest villages of the east, laid along a stream, ran two and three, but
 * that is a row of farms), a market town is a kilometre across with its suburbs, a city two or three, a great city as
 * Constantinople or Rome within its walls five and six. Ground drawn larger is no larger a place: it is only more ground
 * to fill, and a village drawn kilometres wide was laid out as thousands of houses, and took minutes. A great city may be
 * drawn as a capital of a world of its own, up to ten kilometres across and no more than DRAWN_AREA_M2 (asked for by the
 * owner: a great city of 7 to 8 km was refused); twice Constantinople within the Theodosian walls.
 */
export const DRAWN_ACROSS_M = { stead: 600, village: 800, town: 1200, city: 3000, metropolis: 10000 } as const;
export type DrawnSize = keyof typeof DRAWN_ACROSS_M;
/** How much built ground may be drawn at the most, m² (only a great city's is asked: the others are held by how far across they are). */
export const DRAWN_AREA_M2: Partial<Record<DrawnSize, number>> = { metropolis: 30e6 };

/** How much ground some outlines hold together, m² (where they overlap, it is counted twice). */
export function drawnAreaM2(outlines: [number, number][][], s: Scale): number {
  let sum = 0;
  for (const o of outlines) {
    let a = 0;
    for (let k = 0; k < o.length; k++) {
      const p = o[k];
      const q = o[(k + 1) % o.length];
      a += p[0] * q[1] - q[0] * p[1];
    }
    sum += (Math.abs(a) / 2) * s.mx * s.my;
  }
  return sum;
}

/** How far across some outlines are together, metres: the two points of them farthest apart. */
export function acrossM(outlines: [number, number][][], s: Scale): number {
  const pts = outlines.flat();
  let most = 0;
  for (let i = 0; i < pts.length; i++)
    for (let j = i + 1; j < pts.length; j++) most = Math.max(most, Math.hypot((pts[i][0] - pts[j][0]) * s.mx, (pts[i][1] - pts[j][1]) * s.my));
  return most;
}

/** The parts of a settlement's built ground, of its drawn outlines: the largest the first (it is the chief: the settlement's middle is in it). `joins`: rounds joined each to the outline that holds its band's end (see Join). */
export function partsOf(built: [number, number][][], s: Scale, dry?: (x: number, y: number) => boolean, joins: Join[] = []): Part[] {
  return built.flatMap((o) => piecesOf(o, s, dry, joins.filter((j) => pointInPolygon(...j.to, o)))).sort((a, b) => b.areaM2 - a.areaM2);
}

/**
 * Ground joined to an outline of built ground: a round about a point marked by hand off it (a
 * town's middle, its harbour), and a band as broad as the round from it to the outline, so that
 * what was marked stands on the town's ground and is reached from it. `to` lies within the outline.
 */
export interface Join {
  from: [number, number];
  to: [number, number];
  rM: number;
}
const inJoin = (j: Join, s: Scale, x: number, y: number): boolean => {
  const ux = (j.to[0] - j.from[0]) * s.mx;
  const uy = (j.to[1] - j.from[1]) * s.my;
  const px = (x - j.from[0]) * s.mx;
  const py = (y - j.from[1]) * s.my;
  const len2 = ux * ux + uy * uy;
  const f = len2 > 0 ? Math.max(0, Math.min(1, (px * ux + py * uy) / len2)) : 0;
  return Math.hypot(px - f * ux, py - f * uy) <= j.rM;
};

/** A town's middle or harbour marked off its built ground is joined to it when no farther from it than this, metres (and the town is not planned when farther: see DrawnGround.away). */
export const MARK_JOIN_M = 450;
/** How far about such a mark its ground reaches, and how broad the band to the built ground is, metres: a market square, the church and the town hall by it. */
const MARK_ROOM_M = 150;

/** A round that holds all of some outlines and points: its middle and how far it reaches, metres. */
export function roundOf(points: [number, number][], s: Scale): { x: number; y: number; rM: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of points) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  const x = (x0 + x1) / 2;
  const y = (y0 + y1) / 2;
  let rM = 0;
  for (const p of points) rM = Math.max(rM, Math.hypot((p[0] - x) * s.mx, (p[1] - y) * s.my));
  return { x, y, rM };
}

/** A line drawn by hand as an outline: its points thinned to one every so many metres, the stroke closed. Null: it holds no ground to speak of (less than `leastM` across). */
export function outlineOf(stroke: [number, number][], s: Scale, everyM: number, leastM = 30): [number, number][] | null {
  const out: [number, number][] = [];
  for (const p of stroke) {
    const last = out[out.length - 1];
    if (!last || Math.hypot((p[0] - last[0]) * s.mx, (p[1] - last[1]) * s.my) >= everyM) out.push(p);
  }
  // (the stroke's end come back to its start: not twice)
  if (out.length > 3 && Math.hypot((out[0][0] - out[out.length - 1][0]) * s.mx, (out[0][1] - out[out.length - 1][1]) * s.my) < everyM) out.pop();
  if (out.length < 3) return null;
  const { rM } = roundOf(out, s);
  let area = 0;
  for (let i = 0, j = out.length - 1; i < out.length; j = i++) area += (out[j][0] * out[i][1] - out[i][0] * out[j][1]) * s.mx * s.my;
  return rM * 2 >= leastM && Math.abs(area) / 2 >= (leastM * leastM) / 2 ? out : null;
}

/** A settlement's drawn ground as its planner is told of it (see VillageEnv.drawn, and `inPlace` there). */
export interface DrawnGround extends TownMarks {
  parts: Part[];
  fields: [number, number][][];
  /** Where it may be built: within the place and, where built ground was drawn, within it. */
  inPlace(x: number, y: number): boolean;
  /** Where a field of it may lie: within the place and, where fields were drawn, within them. */
  fieldsAt(x: number, y: number): boolean;
  /** The place's own ground, built ground or not: a citadel marked by hand stands where it was marked, on a height apart from the town as often as in it. */
  place(x: number, y: number): boolean;
  /** A town's part marked farther than MARK_JOIN_M off the built ground drawn: it cannot be joined to it, and the town is not planned. */
  away?: 'centre' | 'harbour';
}

/**
 * The ground drawn for a settlement made ready for its planner: the parts of its built ground
 * and where it may build and plough. `within`: whether a point lies in the place it is planned
 * for; `dry`: whether it is not water.
 */
export function drawnGround(t: Territory, s: Scale, within: (x: number, y: number) => boolean, dry?: (x: number, y: number) => boolean): DrawnGround {
  // (a town's middle or harbour marked off the built ground: joined to it by a band from the nearest of its ground)
  const onBuilt = (x: number, y: number) => within(x, y) && (!dry || dry(x, y)) && inOutlines(t.built, x, y);
  const joins: Join[] = [];
  let away: DrawnGround['away'];
  for (const kind of ['centre', 'harbour'] as const) {
    const mark = t[kind];
    if (!mark || !t.built.length || onBuilt(...mark)) continue;
    const to = nearestOf(mark, s, MARK_JOIN_M, onBuilt);
    if (to) joins.push({ from: mark, to, rM: MARK_ROOM_M });
    else away ??= kind;
  }
  const parts = partsOf(t.built, s, dry, joins);
  // (the part its middle is marked in is the chief, whatever its size: the town's middle is in it)
  const mid = t.centre && parts.findIndex((p) => p.holds(...t.centre!));
  if (mid && mid > 0) parts.unshift(...parts.splice(mid, 1));
  return {
    parts,
    ...(away ? { away } : {}),
    place: (x, y) => within(x, y) && (!dry || dry(x, y)),
    fields: t.fields,
    ...(t.centre ? { centre: t.centre } : {}),
    ...(t.citadel ? { citadel: t.citadel } : {}),
    ...(t.harbour ? { harbour: t.harbour } : {}),
    ...(t.wall && t.wall.length >= 3 ? { wall: t.wall } : {}),
    // (on a part's ground: a piece of an outline too small to be a part, an islet or a strip of the far bank, is not built on)
    inPlace: (x, y) => within(x, y) && (!parts.length || parts.some((p) => p.holds(x, y))),
    fieldsAt: (x, y) => within(x, y) && (!t.fields.length || inOutlines(t.fields, x, y)),
  };
}

/** The nearest point to `from` within `mostM` metres where `ok` holds, looked for in rings 10 m apart; null: none. */
function nearestOf(from: [number, number], s: Scale, mostM: number, ok: (x: number, y: number) => boolean): [number, number] | null {
  for (let r = 10; r <= mostM; r += 10) {
    const n = Math.ceil((2 * Math.PI * r) / 10);
    let best: [number, number] | null = null;
    for (let k = 0; k < n && !best; k++) {
      const a = (k / n) * 2 * Math.PI;
      const p: [number, number] = [from[0] + (Math.cos(a) * r) / s.mx, from[1] + (Math.sin(a) * r) / s.my];
      if (ok(...p)) best = p;
    }
    if (best) {
      // (some way into the ground, not on its very edge: the band's end lies well within the outline)
      const d = Math.hypot((best[0] - from[0]) * s.mx, (best[1] - from[1]) * s.my);
      const deeper: [number, number] = [from[0] + ((best[0] - from[0]) * (d + 20)) / d, from[1] + ((best[1] - from[1]) * (d + 20)) / d];
      return ok(...deeper) ? deeper : best;
    }
  }
  return null;
}
