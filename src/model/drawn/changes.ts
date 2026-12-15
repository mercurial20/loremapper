import { lineBox } from './lines';
import { strokeBox } from './fields';
import type { Box, DrawnDoc, DrawnLine, DrawnPlace, Stamp } from './types';

/*
 * What differs between two states of a drawn map. A state is never changed, only replaced, and
 * shares with the one before it all that stayed as it was; so a difference is found by comparing
 * references, and costs nothing beside the map itself. It is told twice: as a patch, for the
 * workers that keep a copy of the map, and as the boxes where the picture is no longer true.
 */

type Rows<T> = { set: Record<string, T>; drop: string[] };

export interface DrawnPatch {
  /** The whole map, the first time. */
  whole?: DrawnDoc;
  /** Plain fields. */
  head?: Partial<DrawnDoc>;
  /** Strokes: how many of the first stay, and what comes after them. */
  ground?: { keep: number; tail: DrawnDoc['ground'] };
  cover?: { keep: number; tail: DrawnDoc['cover'] };
  stamps?: Rows<Stamp>;
  lines?: Rows<DrawnLine>;
  places?: Rows<DrawnPlace>;
}

export interface DrawnChange {
  patch: DrawnPatch;
  /** Where the picture changed, metres; `all`: everywhere. */
  boxes: Box[];
  all: boolean;
}

const stampBox = (s: Stamp): Box => ({ x0: s.x - s.size * 1.3, y0: s.y - s.size * 1.1, x1: s.x + s.size * 1.3, y1: s.y + s.size * 0.7 });
/** (houses stand up past a place's frame) */
const placeBox = (p: DrawnPlace): Box => ({ x0: p.x - 30, y0: p.y - 90, x1: p.x + p.w + 30, y1: p.y + p.h + 30 });

function tail<T extends object>(a: T[], b: T[], boxOf: (v: T) => Box, boxes: Box[]): { keep: number; tail: T[] } | undefined {
  if (a === b) return undefined;
  let keep = 0;
  while (keep < a.length && keep < b.length && a[keep] === b[keep]) keep++;
  // (what stands at the end of both is the same too when one was taken out of the middle: only what was is dirty)
  let end = 0;
  while (end < a.length - keep && end < b.length - keep && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  for (let i = keep; i < a.length - end; i++) boxes.push(boxOf(a[i]));
  for (let i = keep; i < b.length - end; i++) boxes.push(boxOf(b[i]));
  return { keep, tail: b.slice(keep) };
}

function rows<T>(a: Record<string, T>, b: Record<string, T>, boxOf: (v: T) => Box, boxes: Box[]): Rows<T> | undefined {
  if (a === b) return undefined;
  const out: Rows<T> = { set: {}, drop: [] };
  for (const id in b)
    if (a[id] !== b[id]) {
      out.set[id] = b[id];
      if (a[id]) boxes.push(boxOf(a[id]));
      boxes.push(boxOf(b[id]));
    }
  for (const id in a)
    if (!(id in b)) {
      out.drop.push(id);
      boxes.push(boxOf(a[id]));
    }
  return out;
}

export function changeOf(a: DrawnDoc, b: DrawnDoc): DrawnChange {
  const boxes: Box[] = [];
  const patch: DrawnPatch = {
    ground: tail(a.ground, b.ground, strokeBox, boxes),
    cover: tail(a.cover, b.cover, strokeBox, boxes),
    stamps: rows(a.stamps, b.stamps, stampBox, boxes),
    lines: rows(a.lines, b.lines, lineBox, boxes),
    places: rows(a.places, b.places, placeBox, boxes),
  };
  const v = a.view;
  const w = b.view;
  // (names are drawn over the picture, not in it)
  const all = a.biomes !== b.biomes || a.base !== b.base || a.w !== b.w || a.h !== b.h || v.style !== w.style || v.tilt !== w.tilt || v.trees !== w.trees || v.borders !== w.borders;
  if (all) patch.head = { biomes: b.biomes, base: b.base, w: b.w, h: b.h, view: b.view };
  return { patch, boxes, all };
}

const placed = <T>(a: Record<string, T>, r: Rows<T> | undefined): Record<string, T> => {
  if (!r) return a;
  const out = { ...a, ...r.set };
  for (const id of r.drop) delete out[id];
  return out;
};

export function applyPatch(doc: DrawnDoc | null, p: DrawnPatch): DrawnDoc {
  if (p.whole) return p.whole;
  if (!doc) throw new Error('a patch before the map');
  return {
    ...doc,
    ...p.head,
    ground: p.ground ? [...doc.ground.slice(0, p.ground.keep), ...p.ground.tail] : doc.ground,
    cover: p.cover ? [...doc.cover.slice(0, p.cover.keep), ...p.cover.tail] : doc.cover,
    stamps: placed(doc.stamps, p.stamps),
    lines: placed(doc.lines, p.lines),
    places: placed(doc.places, p.places),
  };
}
