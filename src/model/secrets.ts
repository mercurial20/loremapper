import { pointInPolygon } from '../core/math';
import { outlineCurve, sampleSpline } from './curves';
import type { MapDocument, PathFeature, Territory, Vec2 } from './types';

/*
 * What the map keeps from the players. A thing marked secret (a realm, a border, a road, a river,
 * a symbol, a name) stays on the master's map as it is, and is left out of a picture of the map
 * made for the players: that picture is drawn from `playersDoc`, in which a secret thing is a
 * hidden one. Nothing of the kept document changes by it, so a secret river still runs in its
 * valley and a secret border still parts its realms (hiding either would change the land).
 */

/** The kinds of things that can be hidden or kept secret, and where the document keeps each. */
export const THING_KINDS = ['territory', 'path', 'object', 'label'] as const;
export type ThingKind = (typeof THING_KINDS)[number];
export interface Thing {
  kind: ThingKind;
  id: string;
}

const KEY = { territory: 'territories', path: 'paths', object: 'objects', label: 'labels' } as const;
type Marked = { id: string; hidden: boolean; secret?: boolean };
const all = (doc: MapDocument, kind: ThingKind): Marked[] => Object.values(doc[KEY[kind]]);

/** The things hidden from the map, and those kept from the players (a thing can be both). */
export function setAside(doc: MapDocument): { hidden: Thing[]; secret: Thing[] } {
  const hidden: Thing[] = [];
  const secret: Thing[] = [];
  for (const kind of THING_KINDS)
    for (const x of all(doc, kind)) {
      if (x.hidden) hidden.push({ kind, id: x.id });
      if (x.secret) secret.push({ kind, id: x.id });
    }
  return { hidden, secret };
}

/** Whether the players' map would differ from the master's by a secret. */
export function hasSecrets(doc: MapDocument): boolean {
  return THING_KINDS.some((kind) => all(doc, kind).some((x) => x.secret && !x.hidden));
}

/** A collection with its secrets hidden; itself when it holds none (so what is drawn from it is not drawn again). */
function hideSecret<T extends Marked>(items: Record<string, T>): Record<string, T> {
  let out: Record<string, T> | null = null;
  for (const x of Object.values(items))
    if (x.secret && !x.hidden) {
      out ??= { ...items };
      out[x.id] = { ...x, hidden: true };
    }
  return out ?? items;
}

/**
 * The document as the players are to see it: every secret thing hidden, and of the borders that
 * are not secret themselves, the stretches that bound nothing but secret land left out as well
 * (a secret realm's own border would draw its shape on the map; the border it shares with a
 * realm the players know is that realm's too, and stays). `reach`: how far to either side of a
 * border the land is asked whose it is, in cells.
 */
export function playersDoc(doc: MapDocument, reach = 3): MapDocument {
  if (!hasSecrets(doc)) return doc;
  const territories = hideSecret(doc.territories);
  const paths = bordersForPlayers(hideSecret(doc.paths), doc.territories, reach);
  const objects = hideSecret(doc.objects);
  const labels = hideSecret(doc.labels);
  return { ...doc, territories, paths, objects, labels };
}

interface Land {
  id: string;
  poly: Vec2[];
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function landOf(t: Territory): Land {
  const poly = outlineCurve(t, 1, 4);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of poly) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return { id: t.id, poly, x0, y0, x1, y1 };
}

/** The first of the lands a point lies in (its id), or '' when it lies in none. */
function landAt(lands: Land[], x: number, y: number): string {
  for (const l of lands) if (x >= l.x0 && x <= l.x1 && y >= l.y0 && y <= l.y1 && pointInPolygon(x, y, l.poly)) return l.id;
  return '';
}

/** A stretch of a border shorter than this many of its sampled pieces is not cut out or left standing alone. */
const SHORT = 2;

function bordersForPlayers(paths: MapDocument['paths'], territories: MapDocument['territories'], reach: number): MapDocument['paths'] {
  const shown = Object.values(territories).filter((t) => !t.hidden && t.points.length >= 3);
  const secret = shown.filter((t) => t.secret).map(landOf);
  if (!secret.length) return paths;
  const known = shown.filter((t) => !t.secret).map(landOf);
  let out: MapDocument['paths'] | null = null;
  for (const p of Object.values(paths)) {
    if (p.kind !== 'border' || p.hidden || p.points.length < 2) continue;
    const pieces = cutForPlayers(p, secret, known, reach);
    if (!pieces) continue;
    out ??= { ...paths };
    delete out[p.id];
    for (const q of pieces) out[q.id] = q;
  }
  return out ?? paths;
}

/**
 * A border as the players see it: null when all of it stays; else what is left of it, the first
 * piece under its own id (hidden, when nothing is left). A stretch goes when secret land lies
 * to a side of it and the land the players know is the same on both sides (the same realm, or
 * none): it is then no border of anything they know.
 */
function cutForPlayers(p: PathFeature, secret: Land[], known: Land[], reach: number): PathFeature[] | null {
  const pts = sampleSpline(p.points, 1, false, 2);
  const n = pts.length - 1;
  if (n < 1) return null;
  const gone: boolean[] = [];
  for (let k = 0; k < n; k++) {
    const [ax, ay] = pts[k];
    const [bx, by] = pts[k + 1];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    const nx = (-(by - ay) / len) * reach;
    const ny = ((bx - ax) / len) * reach;
    const mx = (ax + bx) / 2;
    const my = (ay + by) / 2;
    const beside = landAt(secret, mx + nx, my + ny) !== '' || landAt(secret, mx - nx, my - ny) !== '';
    gone.push(beside && landAt(known, mx + nx, my + ny) === landAt(known, mx - nx, my - ny));
  }
  // (a stray piece or two among the others goes with them: no crumbs of a border, no nicks in one)
  for (let a = 0; a < n; ) {
    let b = a;
    while (b < n && gone[b] === gone[a]) b++;
    if (b - a < SHORT && a > 0 && b < n) for (let k = a; k < b; k++) gone[k] = !gone[k];
    a = b;
  }
  if (!gone.includes(true)) return null;
  const out: PathFeature[] = [];
  for (let a = 0; a < n; ) {
    let b = a;
    while (b < n && gone[b] === gone[a]) b++;
    if (!gone[a]) out.push(out.length ? { ...p, id: `${p.id}~${out.length}`, points: pts.slice(a, b + 1), name: '', showName: false } : { ...p, points: pts.slice(a, b + 1) });
    a = b;
  }
  return out.length ? out : [{ ...p, hidden: true }];
}
