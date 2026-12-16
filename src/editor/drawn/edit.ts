import { uid } from '../../core/math';
import { say } from '../../i18n/drawn';
import { movedPlace, withoutPlace } from '../../model/drawn/places';
import { seenDoc } from '../../model/drawn/seen';
import { boxOf, type DrawnBiome, type DrawnDoc, type DrawnLabel, type DrawnLine, type DrawnPlace, type Pt, type Stamp } from '../../model/drawn/types';
import { picksOf, useDrawn, type Pick } from '../../store/drawn';
import { countSecret } from './counted';

/** The steps a drawn map is changed by, beside the brushes' own. */

const TABLE = { stamp: 'stamps', line: 'lines', label: 'labels', place: 'places' } as const;
interface Things {
  stamp: Stamp;
  line: DrawnLine;
  label: DrawnLabel;
  place: DrawnPlace;
}

export const withThing = <K extends Pick['kind']>(d: DrawnDoc, kind: K, v: Things[K]): DrawnDoc => ({ ...d, [TABLE[kind]]: { ...d[TABLE[kind]], [v.id]: v } });

export function changeThing<K extends Pick['kind']>(kind: K, id: string, patch: Partial<Things[K]>, label = say('Change')) {
  useDrawn.getState().apply(label, (d) => {
    const v = d[TABLE[kind]][id] as Things[K] | undefined;
    return v ? withThing(d, kind, { ...v, ...patch }) : d;
  });
}

/** The same while a slider is dragged: shown at once, one step when let go (see `commit`). */
export function liveThing<K extends Pick['kind']>(kind: K, id: string, patch: Partial<Things[K]>) {
  useDrawn.getState().live((d) => {
    const v = d[TABLE[kind]][id] as Things[K] | undefined;
    return v ? withThing(d, kind, { ...v, ...patch }) : d;
  });
}

const TABLES = ['stamp', 'line', 'label', 'place'] as const;
const S = useDrawn.getState;

/** What is picked and may be changed: not what is locked. */
export const freePicks = (): Pick[] => {
  const { doc } = S();
  return picksOf(S()).filter((p) => !doc![TABLE[p.kind]][p.id].locked);
};

/** Picks these things, the first of them the chief one. */
export function pickAll(list: Pick[]) {
  S().set({ pick: list[0] ?? null, group: list.length > 1 ? { chief: list[0].id, more: list.slice(1) } : null, region: null });
}

/** Every picked thing changed the same way: one step. Those locked stay as they are, unless it is for `any`. */
export function changePicked(label: string, f: (v: Things[Pick['kind']]) => object, o: { key?: string; any?: boolean } = {}) {
  const list = o.any ? picksOf(S()) : freePicks();
  if (list.length) S().apply(label, (d) => changedAll(d, list, f), o.key);
}
/** Everything picked locked, hidden or kept from the players, or no longer. */
export function markPicked(label: string, key: 'locked' | 'hidden' | 'secret', on: boolean) {
  const { doc } = S();
  if (key === 'secret' && doc) countSecret(doc, picksOf(S()), on);
  changePicked(label, () => ({ [key]: on || undefined }), { any: true });
}

/** The same while a slider is dragged. */
export function changedAll(d: DrawnDoc, list: Pick[], f: (v: Things[Pick['kind']]) => object): DrawnDoc {
  const out = { ...d };
  for (const kind of TABLES) {
    const ids = list.filter((p) => p.kind === kind && d[TABLE[kind]][p.id]);
    if (!ids.length) continue;
    const rows = { ...d[TABLE[kind]] } as Record<string, Things[Pick['kind']]>;
    for (const { id } of ids) rows[id] = { ...rows[id], ...f(rows[id]) };
    Object.assign(out, { [TABLE[kind]]: rows });
  }
  return out;
}

export function removePicked() {
  const list = freePicks();
  if (!list.length) return picksOf(S()).length ? S().notify(say('It is locked: unlock it first.')) : undefined;
  S().apply(say('Delete'), (d) => {
    let out = d;
    for (const p of list) if (p.kind === 'place') out = withoutPlace(out, p.id);
    const ids = new Set(list.map((p) => p.id));
    const left = <T>(rows: Record<string, T>, kind: Pick['kind'], also?: (v: T) => boolean) => (list.some((p) => p.kind === kind) || also ? Object.fromEntries(Object.entries(rows).filter(([id, v]) => !ids.has(id) && !also?.(v))) : rows);
    // (a realm's name goes with the realm)
    const named = list.some((p) => p.kind === 'line' && Object.values(d.labels).some((l) => l.of === p.id));
    return { ...out, stamps: left(out.stamps, 'stamp'), lines: left(out.lines, 'line'), labels: left(out.labels, 'label', named ? (l) => !!l.of && ids.has(l.of) : undefined) };
  });
  S().set({ pick: null, group: null });
}

const moved = (pts: Pt[], dx: number, dy: number): Pt[] => pts.map(([x, y]) => [x + dx, y + dy]);

/** Things moved by so many metres; a place takes its streets with it, a realm its name. */
export function movedThings(d: DrawnDoc, list: Pick[], dx: number, dy: number): DrawnDoc {
  const ids = new Set(list.map((p) => p.id));
  const has = (kind: Pick['kind']) => list.some((p) => p.kind === kind);
  const each = <T extends { id: string }>(rows: Record<string, T>, goes: (v: T) => boolean, f: (v: T) => T) => {
    const out = { ...rows };
    for (const id in out) if (goes(out[id])) out[id] = f(out[id]);
    return out;
  };
  const go = <T extends { x: number; y: number }>(v: T): T => ({ ...v, x: v.x + dx, y: v.y + dy });
  return {
    ...d,
    stamps: has('stamp') ? each(d.stamps, (v) => ids.has(v.id), go) : d.stamps,
    places: has('place') ? each(d.places, (v) => ids.has(v.id), (v) => movedPlace(v, dx, dy)) : d.places,
    lines: has('line') || has('place') ? each(d.lines, (v) => ids.has(v.id) || (!!v.place && ids.has(v.place)), (v) => ({ ...v, pts: moved(v.pts, dx, dy) })) : d.lines,
    labels: has('label') || has('line') ? each(d.labels, (v) => ids.has(v.id) || (!!v.of && ids.has(v.of)), go) : d.labels,
  };
}

export function duplicatePicked() {
  const { doc, apply, mpp } = S();
  // (a settlement is not copied: what it was built of bears its id)
  const list = picksOf(S()).filter((p) => p.kind !== 'place');
  if (!list.length || !doc) return;
  const made = list.map((p): Pick => ({ kind: p.kind, id: uid('c-') }));
  apply(say('Duplicate'), (d) => {
    let out = d;
    list.forEach((p, i) => {
      out = withThing(out, p.kind, { ...structuredClone(d[TABLE[p.kind]][p.id]), id: made[i].id, locked: undefined, of: undefined } as never);
    });
    return movedThings(out, made, 24 * mpp, 18 * mpp);
  });
  pickAll(made);
}

/** The arrows move what is picked. False: nothing is. */
export function nudgePicked(dx: number, dy: number): boolean {
  const list = freePicks();
  if (!list.length) return picksOf(S()).length > 0;
  S().apply(say('Move'), (d) => movedThings(d, list, dx, dy), `nudge-${list[0].id}-${list.length}`);
  return true;
}

/** The drawings and names that are picked, turned. False: none is. */
export function turnPicked(by: number): boolean {
  const list = freePicks().filter((p) => p.kind === 'stamp' || p.kind === 'label');
  if (!list.length) return false;
  const round = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
  S().apply(say('Turn'), (d) => changedAll(d, list, (v) => ({ rot: round(((v as Stamp).rot ?? 0) + by) })), `turn-${list[0].id}-${list.length}`);
  return true;
}

/** Everything that is shown and not locked is picked. */
export function pickEverything() {
  const { doc } = S();
  if (!doc) return;
  const d = seenDoc(doc);
  const all = TABLES.flatMap((kind) => Object.values(d[TABLE[kind]]).filter((v) => !v.locked && !(kind === 'line' && (v as DrawnLine).place)).map((v): Pick => ({ kind, id: v.id })));
  S().setTool('select');
  pickAll(all);
}

// ------------------------------------------------------------------ realms

/** The ground a closed border holds, square metres. */
export const areaOf = (pts: Pt[]): number => Math.abs(pts.reduce((a, [x, y], i) => a + x * pts[(i + 1) % pts.length][1] - y * pts[(i + 1) % pts.length][0], 0)) / 2;

/** A realm renamed, with its name on the map; while it is typed, until `commit`. */
export function nameRealm(id: string, name: string) {
  S().live((d) => {
    const own = Object.values(d.labels).filter((l) => l.of === id);
    return { ...d, lines: { ...d.lines, [id]: { ...d.lines[id], name } }, labels: own.length && name ? { ...d.labels, ...Object.fromEntries(own.map((l) => [l.id, { ...l, text: name }])) } : d.labels };
  });
}

/** Writes a realm's name on the map, as large as it has room for; or takes it off. */
export function writeRealm(l: DrawnLine) {
  const { doc, apply } = S();
  const had = Object.values(doc!.labels).find((v) => v.of === l.id);
  if (had)
    return apply(say('Name'), (d) => {
      const labels = { ...d.labels };
      delete labels[had.id];
      return { ...d, labels };
    });
  const b = boxOf(l.pts);
  const text = l.name || say('New realm');
  const v: DrawnLabel = { id: uid('n-'), of: l.id, text, x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, look: 'land', size: Math.min((b.y1 - b.y0) / 5, ((b.x1 - b.x0) * 0.8) / Math.max(4, text.length)), rot: 0, arc: 0 };
  apply(say('Name'), (d) => withThing(l.name ? d : withThing(d, 'line', { ...d.lines[l.id], name: text }), 'label', v));
}

export function saveBiome(b: DrawnBiome) {
  useDrawn.getState().apply(say('Biome'), (d) => ({ ...d, biomes: { ...d.biomes, [b.id]: b } }));
}

/** Takes an own biome away, and what was painted with it. */
export function removeBiome(id: string) {
  useDrawn.getState().apply(say('Delete biome'), (d) => {
    const biomes = { ...d.biomes };
    delete biomes[id];
    return { ...d, biomes, cover: d.cover.filter((s) => s.biome !== id) };
  });
}
