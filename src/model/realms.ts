import { clamp, distToSegment, pointInPolygon } from '../core/math';
import type { Territory, Vec2 } from './types';

/**
 * What the pieces of one realm share. The rest is each piece's own: its outline, whether and how
 * large its name stands on the map, hidden, locked. (A realm kept from the players is kept from them
 * whole: `secret` is shared.)
 */
export const REALM_SHARED = ['name', 'type', 'color', 'fillOpacity', 'borderColor', 'borderStyle', 'borderWidth', 'description', 'secret'] as const;

type Territories = Record<string, Territory>;

/** The pieces of the realm a territory belongs to (itself alone when it has none). */
export function realmPieces(ts: Territories, t: Territory): Territory[] {
  return t.realm ? Object.values(ts).filter((x) => x.realm === t.realm) : [t];
}

/** The part of a change that every piece of a realm takes. */
export function sharedPart(patch: Partial<Territory>): Partial<Territory> {
  const out: Record<string, unknown> = {};
  for (const k of REALM_SHARED) if (k in patch) out[k] = patch[k];
  return out as Partial<Territory>;
}

/** A change to one territory; what realms share goes to the other pieces of its realm too. */
export function patchTerritory(ts: Territories, id: string, patch: Partial<Territory>): Territories {
  const cur = ts[id];
  if (!cur) return ts;
  const out = { ...ts, [id]: { ...cur, ...patch } };
  if (!cur.realm) return out;
  const shared = sharedPart(patch);
  if (!Object.keys(shared).length) return out;
  for (const t of Object.values(ts)) if (t.id !== id && t.realm === cur.realm) out[t.id] = { ...t, ...shared };
  return out;
}

/** A territory on its own: no realm, and its name simply shown or not. */
function alone(t: Territory): Territory {
  const out = { ...t };
  delete out.realm;
  if (out.autoName) out.showLabel = true;
  delete out.autoName;
  return out;
}

/** A realm left with a single piece is no realm. */
function tidy(ts: Territories): Territories {
  const count = new Map<string, number>();
  for (const t of Object.values(ts)) if (t.realm) count.set(t.realm, (count.get(t.realm) ?? 0) + 1);
  let out = ts;
  for (const t of Object.values(ts))
    if (t.realm && count.get(t.realm) === 1) {
      if (out === ts) out = { ...ts };
      out[t.id] = alone(t);
    }
  return out;
}

/**
 * Make `ids` pieces of the realm of `into`: they take its name, type, colours, border and notes,
 * and keep their own outline and name on the map. `newRealm` names a realm that did not exist.
 */
export function joinRealm(ts: Territories, ids: string[], into: string, newRealm: () => string): Territories {
  const host = ts[into];
  if (!host) return ts;
  const realm = host.realm ?? newRealm();
  const shared = sharedPart(host);
  const out = { ...ts, [into]: { ...host, realm } };
  // (a piece that joins names itself only where the realm's name does not reach: no second name beside the first)
  for (const id of ids) if (id !== into && ts[id]) out[id] = { ...ts[id], ...shared, realm, autoName: true };
  return tidy(out);
}

/** Take pieces out of their realms: each stands alone, looking as it did (one that named itself when needed now shows its name). */
export function leaveRealm(ts: Territories, ids: string[]): Territories {
  const out = { ...ts };
  for (const id of ids) {
    const t = ts[id];
    if (!t?.realm) continue;
    out[id] = alone(t);
  }
  return tidy(out);
}

/** Every realm once: lone territories, and for a realm of several pieces its first piece with their number. */
export function realmList(ts: Territories): { piece: Territory; pieces: number }[] {
  const out: { piece: Territory; pieces: number }[] = [];
  const at = new Map<string, number>();
  for (const t of Object.values(ts)) {
    const i = t.realm ? at.get(t.realm) : undefined;
    if (i !== undefined) out[i].pieces++;
    else {
      if (t.realm) at.set(t.realm, out.length);
      out.push({ piece: t, pieces: 1 });
    }
  }
  return out;
}

// ------------------------------------------------------------ names of far pieces

/** When a piece that names itself shows its name. */
export interface AutoNameRule {
  /** Pieces closer together than this share of the span of all territories are one group, and "far" is farther than it. */
  link: number;
  /** ...and never less than this share of the realm's size, the square root of its largest piece's area. */
  floor: number;
  /** Another realm closer than this share of the way to the realm's nearest name: named. */
  rival: number;
}

export const AUTO_NAME: AutoNameRule = { link: 0.025, floor: 0.08, rival: 0.75 };

type Box = [number, number, number, number];
const boxes = new WeakMap<Vec2[], Box>();
const areas = new WeakMap<Vec2[], number>();
const gaps = new WeakMap<Vec2[], WeakMap<Vec2[], number>>();

function box(p: Vec2[]): Box {
  let b = boxes.get(p);
  if (!b) {
    b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of p) {
      if (x < b[0]) b[0] = x;
      if (y < b[1]) b[1] = y;
      if (x > b[2]) b[2] = x;
      if (y > b[3]) b[3] = y;
    }
    boxes.set(p, b);
  }
  return b;
}

/** No two points of the outlines lie closer than this. */
function boxGap(a: Vec2[], b: Vec2[]): number {
  const p = box(a);
  const q = box(b);
  return Math.hypot(Math.max(0, p[0] - q[2], q[0] - p[2]), Math.max(0, p[1] - q[3], q[1] - p[3]));
}

/** Area inside an outline, by its corners. */
export function outlineArea(p: Vec2[]): number {
  let a = areas.get(p);
  if (a === undefined) {
    a = 0;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += p[j][0] * p[i][1] - p[i][0] * p[j][1];
    a = Math.abs(a) / 2;
    areas.set(p, a);
  }
  return a;
}

/** The narrowest gap between two outlines, 0 where one lies in the other. Kept per pair of outlines. */
export function outlineGap(a: Vec2[], b: Vec2[]): number {
  const known = gaps.get(a)?.get(b) ?? gaps.get(b)?.get(a);
  if (known !== undefined) return known;
  let best = Infinity;
  if (pointInPolygon(a[0][0], a[0][1], b) || pointInPolygon(b[0][0], b[0][1], a)) best = 0;
  else
    for (const [p, q] of [[a, b], [b, a]])
      for (const [x, y] of p)
        for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
          const d = distToSegment(x, y, q[j][0], q[j][1], q[i][0], q[i][1]);
          if (d < best) best = d;
        }
  let m = gaps.get(a);
  if (!m) gaps.set(a, (m = new WeakMap()));
  m.set(b, best);
  return best;
}

/** A fitting letter size for the name of a piece that names itself, beside the realm's main name. */
export function autoNameSize(points: Vec2[], mainSize: number): number {
  return clamp(0.9 * Math.sqrt(outlineArea(points)), 0.12 * mainSize, 0.6 * mainSize);
}

const named = new WeakMap<Territories, Set<string>>();

/**
 * The territories whose names stand on the map. A territory on its own, or a piece set by hand,
 * goes by `showLabel`. A piece that names itself is named where the reader could not tell whose
 * it is. Far from the realm's other names: such pieces go by groups, those lying close together
 * being one group with the name on its largest piece. Or with another realm clearly closer to it
 * than the realm's own names.
 */
export function namedPieces(ts: Territories, rule: AutoNameRule = AUTO_NAME): Set<string> {
  const memo = rule === AUTO_NAME ? named.get(ts) : undefined;
  if (memo) return memo;
  const out = new Set<string>();
  const seen = Object.values(ts).filter((t) => !t.hidden && t.points.length >= 3);
  const realms = new Map<string, Territory[]>();
  const all: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const t of seen) {
    const k = t.realm ?? t.id;
    const g = realms.get(k);
    if (g) g.push(t);
    else realms.set(k, [t]);
    const b = box(t.points);
    all[0] = Math.min(all[0], b[0]);
    all[1] = Math.min(all[1], b[1]);
    all[2] = Math.max(all[2], b[2]);
    all[3] = Math.max(all[3], b[3]);
  }
  const span = Math.hypot(all[2] - all[0], all[3] - all[1]);
  for (const [key, pieces] of realms) {
    const names = pieces.filter((p) => !p.autoName && p.showLabel);
    const autos = pieces.filter((p) => p.autoName).sort((a, b) => outlineArea(b.points) - outlineArea(a.points));
    // (with no name set by hand, the largest of them carries the realm's name)
    if (!names.length && autos.length) names.push(autos.shift()!);
    if (autos.length) {
      const far = Math.max(rule.link * span, rule.floor * Math.sqrt(Math.max(...pieces.map((p) => outlineArea(p.points)))));
      // groups: a piece joins the group of any larger piece within reach, and groups that meet become one
      const group = autos.map((_, i) => i);
      const head = (i: number): number => (group[i] === i ? i : (group[i] = head(group[i])));
      for (let i = 1; i < autos.length; i++)
        for (let j = 0; j < i; j++) {
          const a = head(i);
          const b = head(j);
          if (a === b || boxGap(autos[i].points, autos[j].points) >= far || outlineGap(autos[i].points, autos[j].points) >= far) continue;
          // (the larger piece, earlier in the list, leads)
          group[Math.max(a, b)] = Math.min(a, b);
        }
      const own = (p: Vec2[]) => {
        let d = Infinity;
        for (const a of names) if (boxGap(p, a.points) < d) d = Math.min(d, outlineGap(p, a.points));
        return d;
      };
      // a group far from every name of the realm: its largest piece is named
      for (let i = 0; i < autos.length; i++) if (head(i) === i && own(autos[i].points) > far) names.push(autos[i]);
      // a piece that another realm lies closer to than the realm's own names
      for (const t of autos) {
        if (names.includes(t)) continue;
        const p = t.points;
        const lim = own(p) * rule.rival;
        if (seen.some((f) => (f.realm ?? f.id) !== key && boxGap(p, f.points) < lim && outlineGap(p, f.points) < lim)) names.push(t);
      }
    }
    for (const a of names) out.add(a.id);
  }
  if (rule === AUTO_NAME) named.set(ts, out);
  return out;
}
