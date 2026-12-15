import { uid } from '../../core/math';
import { say } from '../../i18n/drawn';
import type { Building } from '../../model/buildings';
import type { DrawnBiome, DrawnDoc, DrawnLabel, DrawnLine, DrawnPlace, Pt, Stamp } from '../../model/drawn/types';
import { useDrawn, type Pick } from '../../store/drawn';
import { makeName } from '../generation/placeNames';
import { session } from './session';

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

export function removePicked() {
  const { pick, apply } = useDrawn.getState();
  if (!pick) return;
  apply(say('Delete'), (d) => {
    const rows = { ...d[TABLE[pick.kind]] };
    delete rows[pick.id];
    return { ...d, [TABLE[pick.kind]]: rows };
  });
  useDrawn.setState({ pick: null });
}

const moved = (pts: Pt[], dx: number, dy: number): Pt[] => pts.map(([x, y]) => [x + dx, y + dy]);

/** A thing moved by so many metres. */
export function movedThing(d: DrawnDoc, p: Pick, dx: number, dy: number): DrawnDoc {
  if (p.kind === 'line') return withThing(d, 'line', { ...d.lines[p.id], pts: moved(d.lines[p.id].pts, dx, dy) });
  if (p.kind === 'stamp') return withThing(d, 'stamp', { ...d.stamps[p.id], x: d.stamps[p.id].x + dx, y: d.stamps[p.id].y + dy });
  if (p.kind === 'label') return withThing(d, 'label', { ...d.labels[p.id], x: d.labels[p.id].x + dx, y: d.labels[p.id].y + dy });
  const o = d.places[p.id];
  return withThing(d, 'place', {
    ...o,
    x: o.x + dx,
    y: o.y + dy,
    buildings: o.buildings.map((b): Building => ({ ...b, x: b.x + dx, y: b.y + dy })),
    plots: o.plots.map((q) => ({ ...q, x: q.x + dx, y: q.y + dy })),
    streets: o.streets.map((s) => ({ ...s, pts: moved(s.pts, dx, dy) })),
  });
}

export function duplicatePicked() {
  const { pick, doc, apply, mpp } = useDrawn.getState();
  if (!pick || !doc || pick.kind === 'place') return;
  const id = uid('c-');
  apply(say('Duplicate'), (d) => {
    const copy = { ...structuredClone(d[TABLE[pick.kind]][pick.id]), id } as never;
    return movedThing(withThing(d, pick.kind, copy), { kind: pick.kind, id }, 24 * mpp, 18 * mpp);
  });
  useDrawn.setState({ pick: { kind: pick.kind, id } });
}

/** Sets a settlement down in a frame and has it laid out. */
export async function addPlace(x: number, y: number, w: number, h: number) {
  const { hand, apply } = useDrawn.getState();
  const place: DrawnPlace = {
    id: uid('p-'),
    name: makeName(hand.place === 'castle' || hand.place === 'fort' ? 'castle' : 'town'),
    what: hand.place,
    size: hand.placeSize,
    culture: hand.culture,
    x,
    y,
    w,
    h,
    seed: Math.floor(Math.random() * 1e6),
    buildings: [],
    plots: [],
    streets: [],
  };
  apply(say('New place'), (d) => withThing(d, 'place', place));
  useDrawn.setState({ pick: { kind: 'place', id: place.id } });
  await layOut(place.id, {});
}

/** Lays a settlement out anew, with what is changed of it; `another`: another of the plans its ground allows. */
export async function layOut(id: string, patch: Partial<DrawnPlace>, another = false) {
  const s = useDrawn.getState();
  const had = s.doc?.places[id];
  if (!s.doc || !had) return;
  const next = { ...had, ...patch, seed: another ? had.seed + 1 : had.seed };
  s.set({ busy: say('Laying out {name}…', { name: next.name }) });
  const plan = await session.plan(s.doc, next);
  useDrawn.setState({ busy: null });
  const now = useDrawn.getState();
  // (it was moved or taken away meanwhile)
  const is = now.doc?.places[id];
  if (!is || is.x !== had.x || is.y !== had.y) return;
  if (!plan) now.notify(say('There is no dry ground for it here: draw some land first, or move it.'), 'error');
  const put = (d: DrawnDoc) => withThing(d, 'place', { ...d.places[id], ...patch, seed: next.seed, ...(plan ?? { buildings: [], plots: [], streets: [] }) });
  // (a new place and its plan are one step)
  if (!had.buildings.length && !Object.keys(patch).length && now.past[now.past.length - 1]?.doc.places[id] === undefined) useDrawn.setState((v) => ({ doc: v.doc && put(v.doc), saved: false }));
  else now.apply(another ? say('Another plan') : say('Laid out anew'), put);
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
