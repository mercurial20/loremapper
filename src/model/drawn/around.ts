import { strokeBox } from './fields';
import { lineBox } from './lines';
import type { Box, BiomeStroke, DrawnDoc, DrawnLabel, DrawnLine, GroundStroke, Pt, Stamp } from './types';

/*
 * A planet's sheet has no west or east side: what is drawn over its edge goes on at the other one.
 * In the map a thing is kept once, where it was drawn, if need be a little past the edge; here,
 * for whoever paints the map, each such thing is given once more, a turn of the planet farther.
 */

/** How near the edge a thing is told at both, a share of the way round. */
const NEAR = 0.008;
/** The id of a thing told once more. */
const AGAIN = '~';
export const isAgain = (id: string) => id.endsWith(AGAIN);

/** A point's east as the sheet has it: 0 … w. */
export const onSheet = (d: Pick<DrawnDoc, 'kind' | 'w'>, x: number): number => (d.kind === 'planet' ? ((x % d.w) + d.w) % d.w : x);
/** Whether a map's sheet is shown going on round and round: a planet's, unless it is asked to be shown once (see DrawnView.repeat). */
export const goesRound = (d: Pick<DrawnDoc, 'kind' | 'view'>): boolean => d.kind === 'planet' && d.view.repeat !== false;
/** The same point of the planet, told where it is nearest to another. */
export const nearestTurn = (d: Pick<DrawnDoc, 'kind' | 'w'>, x: number, to: number): number => (d.kind === 'planet' ? x + d.w * Math.round((to - x) / d.w) : x);

const moved = (pts: Pt[], by: number): Pt[] => pts.map(([x, y]) => [x + by, y]);
const stampBox = (s: Stamp): Box => ({ x0: s.x - s.size, y0: s.y - s.size, x1: s.x + s.size, y1: s.y + s.size });

/** What was told once more, by the thing itself: so one that has not changed is the same, and nothing about it is painted anew. */
const known = new WeakMap<object, { w: number; again: object[] }>();
function again<T extends { id: string }>(v: T, w: number, box: (v: T) => Box, go: (v: T, by: number) => T): T[] {
  const had = known.get(v);
  if (had?.w === w) return had.again as T[];
  const b = box(v);
  const out: T[] = [];
  // (what only comes near the edge is told at the other side too: a shore there throws its ripples over it)
  if (b.x0 < w * NEAR) out.push({ ...go(v, w), id: v.id + AGAIN });
  if (b.x1 > w * (1 - NEAR)) out.push({ ...go(v, -w), id: v.id + AGAIN + AGAIN });
  known.set(v, { w, again: out });
  return out;
}

const listed = <T extends { id: string }>(all: T[], w: number, box: (v: T) => Box, go: (v: T, by: number) => T): T[] => {
  let more = false;
  const out: T[] = [];
  for (const v of all) {
    const a = again(v, w, box, go);
    more ||= a.length > 0;
    out.push(v, ...a);
  }
  return more ? out : all;
};
const tabled = <T extends { id: string }>(all: Record<string, T>, w: number, box: (v: T) => Box, go: (v: T, by: number) => T): Record<string, T> => {
  const more: T[] = [];
  for (const id in all) more.push(...again(all[id], w, box, go));
  return more.length ? { ...all, ...Object.fromEntries(more.map((v) => [v.id, v])) } : all;
};

const homes = new WeakMap<DrawnLabel, DrawnLabel>();
function homeward(l: DrawnLabel, x: number): DrawnLabel {
  let had = homes.get(l);
  if (!had) homes.set(l, (had = { ...l, x }));
  return had;
}

const made = new WeakMap<DrawnDoc, DrawnDoc>();
/** A planet's map with all that goes over its edge told at both sides; any other map as it is. */
export function aroundDoc(d: DrawnDoc): DrawnDoc {
  if (d.kind !== 'planet') return d;
  const had = made.get(d);
  if (had) return had;
  const stroke = <T extends GroundStroke | BiomeStroke>(v: T, by: number): T => ({ ...v, pts: moved(v.pts, by) });
  const ground = listed(d.ground, d.w, strokeBox, stroke);
  const cover = listed(d.cover, d.w, strokeBox, stroke);
  const lines = tabled<DrawnLine>(d.lines, d.w, lineBox, (v, by) => ({ ...v, pts: moved(v.pts, by), east: by }));
  const stamps = tabled<Stamp>(d.stamps, d.w, stampBox, (v, by) => ({ ...v, x: v.x + by }));
  // (a name that was moved past the edge is written where it has come to)
  let labels = d.labels;
  for (const l of Object.values(d.labels)) if (onSheet(d, l.x) !== l.x) labels = { ...labels, [l.id]: homeward(l, onSheet(d, l.x)) };
  const out = ground === d.ground && cover === d.cover && lines === d.lines && stamps === d.stamps && labels === d.labels ? d : { ...d, ground, cover, lines, stamps, labels };
  made.set(d, out);
  return out;
}
