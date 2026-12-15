import { lineBox } from './lines';
import { strokeBox } from './fields';
import type { Building } from '../buildings';
import type { Plot } from '../plots';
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
  /** Settlements of which only some houses and plots changed. */
  built?: Record<string, { head: Omit<DrawnPlace, 'buildings' | 'plots'>; buildings: Few<Building>; plots: Few<Plot> }>;
}

/** Some rows of a list: those changed in their places, those gone, those new at its end. */
interface Few<T> {
  set: T[];
  drop: string[];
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

const turned = (v: { x: number; y: number; w: number; d: number }, side: number, up: number): Box => {
  const r = Math.hypot(v.w, v.d) / 2 + side;
  return { x0: v.x - r, y0: v.y - r - up, x1: v.x + r, y1: v.y + r };
};
/** (a house stands up, the tallest towers so far, and its shadow lies beside it) */
const houseBox = (b: Building) => turned(b, 12, Math.max(b.w, b.d) * 0.6 + b.storeys * 3 + 30);
const plotBox = (q: Plot) => turned(q, 3, 4);

const applied = <T extends { id: string }>(a: T[], f: Few<T>): T[] => {
  if (!f.set.length && !f.drop.length) return a;
  const set = new Map(f.set.map((v) => [v.id, v]));
  const drop = new Set(f.drop);
  const out: T[] = [];
  for (const v of a) {
    if (drop.has(v.id)) continue;
    out.push(set.get(v.id) ?? v);
    set.delete(v.id);
  }
  return [...out, ...set.values()];
};

/** What differs between two lists of a settlement, if few do and the rest stay in their order; null: tell the whole. */
function few<T extends { id: string }>(a: T[], b: T[], boxOf: (v: T) => Box, boxes: Box[]): Few<T> | null {
  if (a === b) return { set: [], drop: [] };
  const was = new Map(a.map((v) => [v.id, v]));
  const now = new Set(b.map((v) => v.id));
  const f: Few<T> = { set: b.filter((v) => was.get(v.id) !== v), drop: a.filter((v) => !now.has(v.id)).map((v) => v.id) };
  if (f.set.length + f.drop.length > 400) return null;
  const made = applied(a, f);
  if (made.length !== b.length || made.some((v, i) => v !== b[i])) return null;
  for (const v of f.set) {
    boxes.push(boxOf(v));
    const old = was.get(v.id);
    if (old) boxes.push(boxOf(old));
  }
  for (const id of f.drop) boxes.push(boxOf(was.get(id)!));
  return f;
}

/** A house set down in a great city is a house more, not the city anew. */
function builtOf(a: DrawnDoc['places'], b: DrawnDoc['places'], boxes: Box[]): NonNullable<DrawnPatch['built']> | undefined {
  if (a === b) return undefined;
  const out: NonNullable<DrawnPatch['built']> = {};
  for (const id in b) {
    const [p, q] = [a[id], b[id]];
    if (!p || p === q || p.buildings.length < 3) continue;
    const near: Box[] = [];
    const buildings = few(p.buildings, q.buildings, houseBox, near);
    const plots = buildings && few(p.plots, q.plots, plotBox, near);
    if (!buildings || !plots) continue;
    const { buildings: _b, plots: _p, ...head } = q;
    out[id] = { head, buildings, plots };
    boxes.push(...near);
  }
  return Object.keys(out).length ? out : undefined;
}

export function changeOf(a: DrawnDoc, b: DrawnDoc): DrawnChange {
  const boxes: Box[] = [];
  const built = builtOf(a.places, b.places, boxes);
  // (the rest of the settlements are told whole: as if those changed house by house had not)
  const rest = built ? { ...b.places, ...Object.fromEntries(Object.keys(built).map((id) => [id, a.places[id]])) } : b.places;
  const patch: DrawnPatch = {
    ground: tail(a.ground, b.ground, strokeBox, boxes),
    cover: tail(a.cover, b.cover, strokeBox, boxes),
    stamps: rows(a.stamps, b.stamps, stampBox, boxes),
    lines: rows(a.lines, b.lines, lineBox, boxes),
    places: rows(a.places, rest, placeBox, boxes),
    built,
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
  const places = placed(doc.places, p.places);
  const built = p.built && Object.fromEntries(Object.entries(p.built).map(([id, c]) => [id, { ...c.head, buildings: applied(places[id].buildings, c.buildings), plots: applied(places[id].plots, c.plots) }]));
  return {
    ...doc,
    ...p.head,
    ground: p.ground ? [...doc.ground.slice(0, p.ground.keep), ...p.ground.tail] : doc.ground,
    cover: p.cover ? [...doc.cover.slice(0, p.cover.keep), ...p.cover.tail] : doc.cover,
    stamps: placed(doc.stamps, p.stamps),
    lines: placed(doc.lines, p.lines),
    places: built ? { ...places, ...built } : places,
  };
}
