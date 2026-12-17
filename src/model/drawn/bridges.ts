import { simplifyPath } from '../../core/math';
import { groundField, readField, type Lattice } from './fields';
import { spanWay, spansOf } from './lines';
import { boxOf, meets, type Box, type DrawnDoc, type DrawnLine, type Pt } from './types';

/*
 * Where a road goes over water it is a bridge, and the bridge is one thing from bank to bank,
 * straight where the road may wind: so it is told from the road and the water alone, always as
 * finely, whatever picture asks for it. Two pieces of the picture that each show a half of it
 * show halves of the same bridge.
 */

export interface Bridge {
  /** The middle of its deck, from bank to bank: two points, or more where the road bends on its way over. */
  deck: Pt[];
  /** Half the road's breadth, metres. */
  half: number;
  /** The stretch of the road it is in the stead of, shares of the whole way. */
  from: number;
  to: number;
}

/** Roads are asked about in stretches of this length, metres. */
const STRETCH_M = 300;
/** A bridge longer than so many stretches is told in parts. */
const MOST = 16;
/** It stands on its banks by so much at either end, metres, and as a share of the road's breadth. */
const ON_BANK = [1.2, 0.35];

interface Wet {
  from: number;
  to: number;
  a: Pt;
  b: Pt;
  pts: Pt[];
  deep: number;
  /** It goes on past the stretch's beginning, its end. */
  before: boolean;
  after: boolean;
}
interface Known {
  ground: DrawnDoc['ground'];
  lines: DrawnDoc['lines'];
  by: Map<string, Wet[]>;
}
const known = new WeakMap<DrawnLine, Known>();

/** The bridges of a road that may be seen in a window. */
export function bridgesOf(doc: DrawnDoc, l: DrawnLine, win: Box): Bridge[] {
  if (l.generated === 'journey' && !l.crossing) return [];
  let k = known.get(l);
  if (!k || k.ground !== doc.ground || k.lines !== doc.lines) known.set(l, (k = { ground: doc.ground, lines: doc.lines, by: new Map() }));
  const spans = spansOf(l);
  const pad = 20 + l.width * 4;
  const wide: Box = { x0: win.x0 - pad, y0: win.y0 - pad, x1: win.x1 + pad, y1: win.y1 + pad };
  const count = (i: number) => {
    const [a, b] = [l.pts[i], l.pts[(i + 1) % l.pts.length]];
    return Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / STRETCH_M));
  };
  const wets = (i: number, q: number): Wet[] => {
    const key = `${i}/${q}`;
    let w = k.by.get(key);
    if (!w) k.by.set(key, (w = wetOf(doc, l, i, q / count(i), (q + 1) / count(i))));
    return w;
  };
  const out = new Map<number, Bridge>();
  for (let i = 0; i < spans; i++) {
    const [a, b] = [l.pts[i], l.pts[(i + 1) % l.pts.length]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!meets(boxOf([a, b], len * 0.5 + l.width * 8), wide)) continue;
    const n = count(i);
    for (let q = 0; q < n; q++) {
      // (a curve keeps within a part of its span's length of the straight way)
      const at = (u: number): Pt => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
      if (!meets(boxOf([at(q / n), at((q + 1) / n)], len * 0.3 + l.width * 8), wide)) continue;
      for (const w of wets(i, q)) {
        const run = [w];
        let [bi, bq] = [i, q];
        while (run[0].before && run.length < MOST) {
          if (--bq < 0) {
            if (--bi < 0) break;
            bq = count(bi) - 1;
          }
          const p = wets(bi, bq).at(-1);
          if (!p?.after) break;
          run.unshift(p);
        }
        [bi, bq] = [i, q];
        while (run[run.length - 1].after && run.length < MOST) {
          if (++bq >= count(bi)) {
            if (++bi >= spans) break;
            bq = 0;
          }
          const p = wets(bi, bq)[0];
          if (!p?.before) break;
          run.push(p);
        }
        const first = run[0];
        if (out.has(first.from)) continue;
        // (a road that only dips its edge into the water goes through it)
        if (!l.crossing && Math.max(...run.map((r) => r.deep)) < Math.min(0.6, l.width * 0.2)) continue;
        const last = run[run.length - 1];
        // (it goes straight over, whatever bends the road would make there; only a causeway of a long way round follows it)
        const across = Math.hypot(last.b[0] - first.a[0], last.b[1] - first.a[1]);
        const deck = simplifyPath([first.a, ...run.flatMap((r) => r.pts), last.b], Math.max(l.width * 0.75, across * 0.25)) as Pt[];
        const more = ON_BANK[0] + ON_BANK[1] * l.width;
        out.set(first.from, { deck: longer(deck, more), half: l.width / 2, from: first.from, to: last.to });
      }
    }
  }
  return [...out.values()];
}

/** A line with both its ends drawn out straight. */
function longer(pts: Pt[], by: number): Pt[] {
  const on = ([ax, ay]: Pt, [bx, by_]: Pt): Pt => {
    const l = Math.hypot(ax - bx, ay - by_) || 1;
    return [ax + ((ax - bx) / l) * by, ay + ((ay - by_) / l) * by];
  };
  const n = pts.length;
  return [on(pts[0], pts[1]), ...pts.slice(1, -1), on(pts[n - 1], pts[n - 2])];
}

/** The stretches of a road that lie in the water, between two shares of one of its spans. */
function wetOf(doc: DrawnDoc, l: DrawnLine, i: number, from: number, to: number): Wet[] {
  const gap = l.crossing && Math.hypot(l.pts[0][0] - l.pts[1][0], l.pts[0][1] - l.pts[1][1]) < 24 ? 0.25 : Math.max(0.5, Math.min(4, l.width / 4));
  const run = spanWay(l, i, from, to, gap);
  const box = boxOf(run.pts, gap * 3);
  const step = Math.max(gap, Math.sqrt(((box.x1 - box.x0) * (box.y1 - box.y0)) / 40000));
  const g: Lattice = { x0: box.x0, y0: box.y0, step, nx: Math.ceil((box.x1 - box.x0) / step) + 2, ny: Math.ceil((box.y1 - box.y0) / step) + 2 };
  const f = groundField(doc, g, { reach: Math.max(step * 3, l.width), riverFrom: 0.5 });
  const deep = run.pts.map(([x, y]) => -readField(f, g, x, y));
  const out: Wet[] = [];
  const n = run.pts.length;
  for (let a = 0; a < n; a++) {
    if (deep[a] <= 0) continue;
    let b = a;
    while (b + 1 < n && deep[b + 1] > 0) b++;
    /** Where the shore is between a wet point and the dry one beside it. */
    const shore = (w: number, d: number): [Pt, number] => {
      const k = deep[w] / (deep[w] - deep[d]);
      const [p, q] = [run.pts[w], run.pts[d]];
      return [[p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k], run.t[w] + (run.t[d] - run.t[w]) * k];
    };
    const [pa, ta] = a > 0 ? shore(a, a - 1) : [run.pts[a], run.t[a]];
    const [pb, tb] = b < n - 1 ? shore(b, b + 1) : [run.pts[b], run.t[b]];
    out.push({ from: ta, to: tb, a: pa, b: pb, pts: run.pts.slice(a, b + 1), deep: Math.max(...deep.slice(a, b + 1)), before: a === 0, after: b === n - 1 });
    a = b;
  }
  return out;
}
